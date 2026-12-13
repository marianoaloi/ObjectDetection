/**
 * Image URLs for the `odimg:` scheme, built by the renderer and parsed by main. Kept in one file so
 * both sides agree on the encoding.
 *
 *   odimg://img/<encodeURIComponent(absolutePath)>?v=<version>
 *
 * Parsing only recovers the path: main must still check it is an image file inside the open
 * dataset root before serving it.
 */
import { IMAGE_SCHEME } from './ipc'

export function toImageUrl(absolutePath: string, version = 0): string {
  return `${IMAGE_SCHEME}://img/${encodeURIComponent(absolutePath)}?v=${version}`
}

/** The absolute path inside an odimg URL, or null when the URL is not one of ours. */
export function fromImageUrl(url: string): string | null {
  if (!URL.canParse(url)) return null
  const parsed = new URL(url)
  if (parsed.protocol !== `${IMAGE_SCHEME}:` || parsed.hostname !== 'img') return null
  const encoded = parsed.pathname.replace(/^\//, '')
  if (encoded === '') return null
  try {
    return decodeURIComponent(encoded)
  } catch {
    return null
  }
}
