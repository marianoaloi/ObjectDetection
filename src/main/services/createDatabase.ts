/**
 * "Create database": compare_labels.py inside the app. Runs the ONNX model of a config.config over
 * every image of a dataset, compares the detections with the labels and appends the run to
 * compare_results.db. Nothing is written until every image was processed, so a cancelled or failed
 * run leaves the database as it was.
 */
import { dirname, join, resolve } from 'node:path'
import { classNamesOf, parseClassConfigText, parseOnnxModel } from '../../shared/core/maloi'
import { matchBoxes } from '../../shared/core/match'
import { parseYoloLabel } from '../../shared/core/yolo'
import type { CreateDatabaseRequest, CreateDatabaseResult, CreateProgress, ModelConfig } from '../../shared/ipc'
import type { PathApprovals } from './approvals'
import { locateImages } from './dataset'
import { loadDetector, type Detector } from './detector'
import { isDirectory, isFile, readTextIfExists } from './fsutil'
import { labelPathFor } from './labels'
import { DB_FILE, checkFileWithExtension } from './pathChecks'
import { appendRun, checkResultsDb, type ComparedImage } from './resultsWriter'

const PROGRESS_INTERVAL_MS = 100

export interface DatabaseCreatorDeps {
  approvals: PathApprovals
  onProgress: (progress: CreateProgress) => void
  /** Runs the job while no other change to the dataset can happen (Workspace.exclusive). */
  exclusive: <T>(task: () => Promise<T>) => Promise<T>
  /** Tests inject a fake model. */
  loadDetector?: (modelPath: string) => Promise<Detector>
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export class DatabaseCreator {
  private running: AbortController | null = null

  constructor(private readonly deps: DatabaseCreatorDeps) {}

  /** Class names and model of a config.config the user picked; throws when it cannot be used. */
  async readConfig(configPath: string): Promise<ModelConfig> {
    this.approved(configPath, 'The config file')
    await checkFileWithExtension(configPath, '.config', 'The config file')
    const text = (await readTextIfExists(configPath)) ?? ''
    const classNames = classNamesOf(parseClassConfigText(text))
    if (classNames.length === 0) throw new Error('The config file has no "classes".')
    const model = parseOnnxModel(text)
    if (model === null) throw new Error('The config file has no "onnxModel" (the path of the .onnx file).')
    const modelPath = resolve(dirname(configPath), model)
    await checkFileWithExtension(modelPath, '.onnx', 'The ONNX model of the config file')
    return { classNames, modelPath }
  }

  cancel(): void {
    this.running?.abort()
  }

  /** The new run, or null when it was cancelled. */
  async create(req: CreateDatabaseRequest): Promise<CreateDatabaseResult | null> {
    if (this.running !== null) throw new Error('A database is already being created.')
    const controller = new AbortController()
    this.running = controller
    try {
      this.approved(req.root, 'The dataset folder')
      if (!(await isDirectory(join(req.root, 'images')))) {
        throw new Error(`No "images" folder in ${req.root}. Pick the folder that contains images and labels.`)
      }
      const config = await this.readConfig(req.configPath)
      return await this.deps.exclusive(() => this.run(req, config, controller.signal))
    } finally {
      this.running = null
    }
  }

  private approved(path: string, what: string): void {
    if (!this.deps.approvals.isApproved(path)) {
      throw new Error(`${what} was not chosen in a file picker, so it is not allowed: ${path}`)
    }
  }

  private async run(req: CreateDatabaseRequest, config: ModelConfig, signal: AbortSignal): Promise<CreateDatabaseResult | null> {
    const dbPath = join(req.root, DB_FILE)
    if (await isFile(dbPath)) checkResultsDb(dbPath)
    const startedAt = new Date()
    const warnings: string[] = []
    const located = await locateImages(req.root, warnings)
    const names = [...located.keys()].sort()
    if (names.length === 0) throw new Error(`No images found in ${join(req.root, 'images')}.`)
    this.deps.onProgress({ done: 0, total: names.length })

    const detector = await (this.deps.loadDetector ?? loadDetector)(config.modelPath)
    const images: ComparedImage[] = []
    const failures: string[] = []
    try {
      // The next image is decoded while the model works on the current one.
      const prepare = (i: number): ReturnType<Detector['prepare']> | null => {
        const at = i < names.length ? located.get(names[i]) : undefined
        if (at === undefined) return null
        const job = detector.prepare(at.imagePath)
        job.catch(() => undefined) // reported when awaited; a cancelled run never awaits it
        return job
      }
      let lastReport = 0
      let next = prepare(0)
      for (const [i, name] of names.entries()) {
        if (signal.aborted) return null
        const current = next
        next = prepare(i + 1)
        const split = located.get(name)?.split ?? 'pending'
        try {
          if (current === null) throw new Error('image not found')
          const found = await detector.detect(await current, req.conf)
          const text = await readTextIfExists(labelPathFor(req.root, split, name))
          const gt = text === null ? [] : parseYoloLabel(text).boxes
          const preds = found.map((d, n) => ({ id: `pred-${n}`, ...d }))
          images.push({ name, hasLabel: text !== null, rows: matchBoxes(gt, preds, req.iouThr) })
        } catch (error) {
          failures.push(`${name}: ${messageOf(error)}`)
        }
        if (images.length === 0 && failures.length >= 5) break // a model that cannot run fails on every image
        if (i + 1 === names.length || Date.now() - lastReport >= PROGRESS_INTERVAL_MS) {
          lastReport = Date.now()
          this.deps.onProgress({ done: i + 1, total: names.length })
        }
      }
      if (signal.aborted) return null
    } finally {
      await detector.dispose()
    }
    if (images.length === 0) throw new Error(`No image could be processed. ${failures[0] ?? ''}`)
    if (failures.length > 0) warnings.push(`${failures.length} image(s) could not be processed: e.g. ${failures[0]}`)
    const trained = detector.classCount()
    if (trained !== null && trained !== config.classNames.length) {
      warnings.push(`The model has ${trained} classes but the config file has ${config.classNames.length}: the names may not match.`)
    }
    const run = { startedAt, weights: config.modelPath, conf: req.conf, iouThr: req.iouThr }
    const runId = appendRun(dbPath, run, images, (id) => config.classNames[id] ?? String(id))
    return { runId, nImages: images.length, warnings }
  }
}
