/**
 * Pure parsing of the class files (no fs: main reads the text and calls these).
 *
 * .maloi (distribute-1 format, see distribute-1/objectDetection/maloi.ts):
 *   { "classes": "peito,buceta,...", "group": [{ "name": "...", "expr": "6 || 7" }],
 *     "focus": [3, 2, 1], "unfocus": [6, 7], "onnx": "...", "reshape": 640 }
 *   Bad groups / focus ids are skipped with a warning, never thrown (like distribute-1).
 *
 * config.config (VideoEditor Recognition format):
 *   { "classes": [{ "class": "peito", "id": 0, "key": "S" }, ...], "onnxModel": "..." }
 */
import type { ClassGroup, ClassInfo } from '../domain'
import { formatClassExpr, legacyGroupToExpr, parseClassExpr, type ParseResult } from './classExpr'

export interface ParsedMaloi {
  classNames: string[]
  groups: ClassGroup[]
  focus: number[]
  unfocus: number[]
  onnx: string | null
  warnings: string[]
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function groupAst(entry: Record<string, unknown>, classCount: number): ParseResult {
  if (typeof entry.expr === 'string') return parseClassExpr(entry.expr, classCount)
  const join = typeof entry.join === 'string' ? entry.join.trim().toUpperCase() : ''
  const ids = entry.classes
  const valid =
    Array.isArray(ids) && ids.length > 0 && ids.every((id) => Number.isInteger(id) && Math.abs(id as number) < classCount)
  if (!valid || (join !== 'OR' && join !== 'AND')) {
    return { ok: false, error: 'needs an "expr" string (or legacy "classes" + "join")' }
  }
  return { ok: true, ast: legacyGroupToExpr((ids as number[]).map((id) => id || 0), join) }
}

function parseGroups(raw: unknown, classCount: number, warnings: string[]): ClassGroup[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    warnings.push('ignoring "group": expected an array')
    return []
  }
  const groups: ClassGroup[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const name = isRecord(entry) && typeof entry.name === 'string' ? entry.name.trim() : ''
    if (!isRecord(entry) || !name) {
      warnings.push('skipping group without a name')
    } else if (seen.has(name)) {
      warnings.push(`skipping duplicate group "${name}"`)
    } else {
      const parsed = groupAst(entry, classCount)
      if (!parsed.ok) warnings.push(`skipping group "${name}": ${parsed.error}`)
      else {
        seen.add(name)
        groups.push({ name, expr: formatClassExpr(parsed.ast), ast: parsed.ast })
      }
    }
  }
  return groups
}

function parseIds(field: string, raw: unknown, classCount: number, warnings: string[], exclude: readonly number[] = []): number[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) {
    warnings.push(`ignoring "${field}": expected an array of class ids`)
    return []
  }
  const ids: number[] = []
  for (const id of raw) {
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id >= classCount) {
      warnings.push(`skipping ${field} class id ${JSON.stringify(id)}: not a class position`)
    } else if (exclude.includes(id)) {
      warnings.push(`skipping ${field} class id ${id}: already in "focus"`)
    } else if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

/** Throws an Error with a clear message on invalid JSON or a non-object document. */
export function parseMaloiText(text: string): ParsedMaloi {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (error) {
    throw new Error(`Invalid JSON in .maloi file: ${(error as Error).message}`)
  }
  if (!isRecord(doc)) throw new Error('.maloi file must contain a JSON object')
  const classNames = (typeof doc.classes === 'string' ? doc.classes : '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
  const warnings: string[] = []
  const n = classNames.length
  const focus = parseIds('focus', doc.focus, n, warnings)
  const unfocus = parseIds('unfocus', doc.unfocus, n, warnings, focus)
  const groups = parseGroups(doc.group, n, warnings)
  const onnx = typeof doc.onnx === 'string' && doc.onnx.trim() !== '' ? doc.onnx : null
  return { classNames, groups, focus, unfocus, onnx, warnings }
}

/** Larger ids in a config.config are typing mistakes: they would make a huge list of unnamed classes. */
const MAX_CLASSES = 10_000

export interface ClassKeyEntry {
  id: number
  name: string
  key?: string
}

/** Throws on invalid JSON; malformed entries are skipped. Keys are upper-cased single characters. */
export function parseClassConfigText(text: string): ClassKeyEntry[] {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (error) {
    throw new Error(`Invalid JSON in config.config: ${(error as Error).message}`)
  }
  const list = isRecord(doc) && Array.isArray(doc.classes) ? doc.classes : []
  const out: ClassKeyEntry[] = []
  for (const e of list) {
    if (!isRecord(e) || typeof e.id !== 'number' || !Number.isInteger(e.id) || e.id < 0) continue
    if (typeof e.class !== 'string' || e.class.trim() === '') continue
    const key = typeof e.key === 'string' && e.key.trim().length === 1 ? e.key.trim().toUpperCase() : undefined
    out.push(key ? { id: e.id, name: e.class.trim(), key } : { id: e.id, name: e.class.trim() })
  }
  return out
}

/** Class names by id, gaps filled with "class <id>"; the first entry of a repeated id wins. */
export function classNamesOf(entries: readonly ClassKeyEntry[]): string[] {
  const byId = new Map<number, string>()
  for (const e of entries) if (e.id < MAX_CLASSES && !byId.has(e.id)) byId.set(e.id, e.name)
  return Array.from({ length: Math.max(-1, ...byId.keys()) + 1 }, (_, id) => byId.get(id) ?? `class ${id}`)
}

/** The "onnxModel" path of a config.config as written there, or null when it has none. */
export function parseOnnxModel(text: string): string | null {
  const doc: unknown = JSON.parse(text)
  const model = isRecord(doc) && typeof doc.onnxModel === 'string' ? doc.onnxModel.trim() : ''
  return model === '' ? null : model
}

/**
 * Builds the class list from names, adding each config key whose entry has the same id AND name.
 * Mismatches (id with another name, unknown id, duplicate key) are reported in `warnings` and
 * that key is dropped.
 */
export function mergeClassKeys(
  classNames: readonly string[],
  config: readonly ClassKeyEntry[]
): { classes: ClassInfo[]; warnings: string[] } {
  const classes: ClassInfo[] = classNames.map((name, id) => ({ id, name }))
  const warnings: string[] = []
  const keyOwner = new Map<string, number>()
  for (const e of config) {
    if (!e.key) continue
    const target = classes[e.id]
    if (!target) warnings.push(`config key "${e.key}": class id ${e.id} (${e.name}) is not in the class list`)
    else if (target.name !== e.name) {
      warnings.push(`config key "${e.key}": id ${e.id} is "${e.name}" in config.config but "${target.name}" in the class list`)
    } else if (keyOwner.has(e.key)) {
      warnings.push(`config key "${e.key}" is used by more than one class (ids ${keyOwner.get(e.key)} and ${e.id})`)
    } else if (target.key) {
      warnings.push(`class ${e.id} (${e.name}) has more than one key in config.config`)
    } else {
      target.key = e.key
      keyOwner.set(e.key, e.id)
    }
  }
  return { classes, warnings }
}
