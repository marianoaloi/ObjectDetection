/** ipcMain.handle with zod-validated arguments and sender check. */
import type { IpcMainInvokeEvent } from 'electron'
import type { z } from 'zod'

export interface IpcMainLike {
  handle(channel: string, listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void
}

export function describeIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.') || 'argument'}: ${i.message}`).join('; ')
}

export function handle<S extends z.ZodTuple>(
  ipc: IpcMainLike,
  isTrusted: (event: IpcMainInvokeEvent) => boolean,
  channel: string,
  schema: S,
  fn: (...args: z.output<S>) => unknown
): void {
  ipc.handle(channel, async (event, ...args) => {
    if (!isTrusted(event)) throw new Error(`Untrusted sender for ${channel}.`)
    const parsed = schema.safeParse(args)
    if (!parsed.success) throw new Error(`Invalid request for ${channel}: ${describeIssues(parsed.error)}`)
    return fn(...(parsed.data as z.output<S>))
  })
}
