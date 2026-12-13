/**
 * Append-only JSONL journal at <root>/tmp/objdet-journal.jsonl. One entry per line; every append
 * is fsynced. A truncated last line (crash mid-write) is tolerated on read and healed on append.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { SPLITS, type JournalEntry, type Split } from '../../shared/domain'
import { isErrno } from './fsutil'

export const JOURNAL_RELATIVE = 'tmp/objdet-journal.jsonl'

const filePair = z.object({ from: z.string(), to: z.string() })
const entrySchema = z.object({
  id: z.string(),
  at: z.string(),
  kind: z.enum(['move', 'label', 'undo']),
  name: z.string(),
  from: z.enum(SPLITS as [Split, ...Split[]]).optional(),
  to: z.enum(SPLITS as [Split, ...Split[]]).optional(),
  files: z.array(filePair).optional(),
  labelPath: z.string().optional(),
  before: z.string().nullable().optional(),
  after: z.string().optional(),
  undoes: z.string().optional()
})

export function journalPath(root: string): string {
  return join(root, JOURNAL_RELATIVE)
}

/** Builds an entry with a fresh id and timestamp. */
export function newEntry(fields: Omit<JournalEntry, 'id' | 'at'>): JournalEntry {
  return { id: randomUUID(), at: new Date().toISOString(), ...fields }
}

/** Oldest first. Lines that are not valid entries (e.g. a truncated last line) are skipped. */
export async function readJournal(root: string): Promise<JournalEntry[]> {
  let text: string
  try {
    text = await readFile(journalPath(root), 'utf8')
  } catch (error) {
    if (isErrno(error, 'ENOENT')) return []
    throw error
  }
  const entries: JournalEntry[] = []
  for (const line of text.split('\n')) {
    const entry = parseLine(line)
    if (entry) entries.push(entry)
  }
  return entries
}

function parseLine(line: string): JournalEntry | null {
  if (line.trim() === '') return null
  try {
    const parsed = entrySchema.safeParse(JSON.parse(line))
    return parsed.success ? stripUndefined(parsed.data) : null
  } catch {
    return null
  }
}

function stripUndefined(entry: z.infer<typeof entrySchema>): JournalEntry {
  return Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined)) as unknown as JournalEntry
}

/** Appends one entry and fsyncs. Call it only after the file operation it describes succeeded. */
export async function appendJournal(root: string, entry: JournalEntry): Promise<void> {
  const path = journalPath(root)
  await mkdir(dirname(path), { recursive: true })
  const handle = await open(path, 'a+')
  try {
    const prefix = (await endsWithoutNewline(handle)) ? '\n' : ''
    await handle.appendFile(`${prefix}${JSON.stringify(entry)}\n`, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
}

async function endsWithoutNewline(handle: Awaited<ReturnType<typeof open>>): Promise<boolean> {
  const { size } = await handle.stat()
  if (size === 0) return false
  const buffer = Buffer.alloc(1)
  await handle.read(buffer, 0, 1, size - 1)
  return buffer[0] !== 0x0a
}

/** The latest move/label entry that no later 'undo' entry has reverted, or null. */
export function latestUndoable(entries: readonly JournalEntry[]): JournalEntry | null {
  const reverted = new Set(entries.flatMap((e) => (e.undoes ? [e.undoes] : [])))
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    if (entry.kind !== 'undo' && !reverted.has(entry.id)) return entry
  }
  return null
}
