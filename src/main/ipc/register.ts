import type { IpcMainInvokeEvent } from 'electron'
import { IPC_CHANNELS, type CreateDatabaseRequest, type FileFilter } from '../../shared/ipc'
import type { SessionState, Split } from '../../shared/domain'
import type { PathApprovals } from '../services/approvals'
import type { DatabaseCreator } from '../services/createDatabase'
import { loadSession, saveSession } from '../services/session'
import type { Workspace } from '../services/workspace'
import { handle, type IpcMainLike } from './handle'
import * as S from './schemas'

export interface IpcDeps {
  ipc: IpcMainLike
  isTrusted: (event: IpcMainInvokeEvent) => boolean
  workspace: Workspace
  creator: DatabaseCreator
  approvals: PathApprovals
  userDataDir: string
  pickFolder: (title: string) => Promise<string | null>
  pickFile: (title: string, filters: FileFilter[]) => Promise<string | null>
}

export function registerIpc(d: IpcDeps): void {
  const on = <T extends Parameters<typeof handle>[3]>(
    channel: string,
    schema: T,
    fn: (...args: never[]) => unknown
  ): void => handle(d.ipc, d.isTrusted, channel, schema, fn as never)
  const approve = async (picked: string | null): Promise<string | null> => {
    if (picked !== null) await d.approvals.approve(picked)
    return picked
  }
  on(IPC_CHANNELS.pickFolder, S.pickFolderSchema, async (title: string) => approve(await d.pickFolder(title)))
  on(IPC_CHANNELS.pickFile, S.pickFileSchema, async (title: string, filters: FileFilter[]) =>
    approve(await d.pickFile(title, filters))
  )
  on(IPC_CHANNELS.openDataset, S.openDatasetSchema, (req: Parameters<Workspace['openDataset']>[0]) => d.workspace.openDataset(req))
  on(IPC_CHANNELS.moveImage, S.moveSchema, (req: { name: string; to: string }) =>
    d.workspace.moveImage({ name: req.name, to: req.to as Split })
  )
  on(IPC_CHANNELS.saveLabel, S.saveLabelSchema, (req: Parameters<Workspace['saveLabel']>[0]) => d.workspace.saveLabel(req))
  on(IPC_CHANNELS.editImage, S.editImageSchema, (req: Parameters<Workspace['editImage']>[0]) => d.workspace.editImage(req))
  on(IPC_CHANNELS.undo, S.noArgsSchema, () => d.workspace.undo())
  on(IPC_CHANNELS.journal, S.noArgsSchema, () => d.workspace.journal())
  on(IPC_CHANNELS.readModelConfig, S.readModelConfigSchema, (configPath: string) => d.creator.readConfig(configPath))
  on(IPC_CHANNELS.createDatabase, S.createDatabaseSchema, (req: CreateDatabaseRequest) => d.creator.create(req))
  on(IPC_CHANNELS.cancelCreateDatabase, S.noArgsSchema, () => d.creator.cancel())
  on(IPC_CHANNELS.loadSession, S.noArgsSchema, () => loadSession(d.userDataDir))
  on(IPC_CHANNELS.saveSession, S.saveSessionSchema, (state: SessionState) => saveSession(d.userDataDir, state))
}
