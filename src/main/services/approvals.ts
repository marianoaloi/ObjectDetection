/**
 * Paths the user approved through the native pickers (persisted in userData/approvals.json).
 * openDataset only accepts a root / .maloi / .config that main itself approved, so a compromised
 * renderer cannot point the app at an arbitrary folder.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import { atomicWriteFile } from './fsutil'

const MAX_APPROVALS = 200
const fileSchema = z.object({ paths: z.array(z.string()) })

function keyOf(path: string): string {
  const full = resolve(path)
  return process.platform === 'win32' ? full.toLowerCase() : full
}

export class PathApprovals {
  private constructor(
    private readonly file: string,
    private paths: string[]
  ) {}

  static async load(file: string): Promise<PathApprovals> {
    try {
      const parsed = fileSchema.safeParse(JSON.parse(await readFile(file, 'utf8')))
      return new PathApprovals(file, parsed.success ? parsed.data.paths : [])
    } catch {
      return new PathApprovals(file, [])
    }
  }

  isApproved(path: string): boolean {
    const key = keyOf(path)
    return this.paths.some((p) => keyOf(p) === key)
  }

  async approve(path: string): Promise<void> {
    if (this.isApproved(path)) return
    this.paths = [...this.paths, resolve(path)].slice(-MAX_APPROVALS)
    await atomicWriteFile(this.file, JSON.stringify({ paths: this.paths }, null, 2))
  }
}
