/** Renderer session persisted in <userData>/session.json (atomic write, zod-validated load). */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import type { SessionState } from '../../shared/domain'
import { atomicWriteFile } from './fsutil'

export const sessionSchema = z.object({
  root: z.string().nullable(),
  maloiPath: z.string().nullable(),
  configPath: z.string().nullable(),
  runId: z.number().int().nullable(),
  currentName: z.string().nullable(),
  filters: z.unknown().refine((v) => (JSON.stringify(v ?? null) ?? '').length <= 65536, 'filters too large'),
  panelCount: z.number().int().min(1).max(16)
})

export async function loadSession(userDataDir: string): Promise<SessionState | null> {
  try {
    const parsed = sessionSchema.safeParse(JSON.parse(await readFile(join(userDataDir, 'session.json'), 'utf8')))
    return parsed.success ? (parsed.data as SessionState) : null
  } catch {
    return null
  }
}

export async function saveSession(userDataDir: string, state: SessionState): Promise<void> {
  await atomicWriteFile(join(userDataDir, 'session.json'), JSON.stringify(state))
}
