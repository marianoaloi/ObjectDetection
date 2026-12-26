import { protocol } from 'electron'
import { IMAGE_SCHEME } from '../../shared/ipc'
import { createImageHandler } from './imageHandler'

/** Must run before app 'ready'. */
export function registerImageScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, corsEnabled: true } }
  ])
}

/** Call after app 'ready'. */
export function registerImageProtocol(getRoot: () => string | null): void {
  protocol.handle(IMAGE_SCHEME, createImageHandler(getRoot))
}
