/** Request handler for odimg: (no electron import, so it is testable). */
import { readFile, realpath, stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { fromImageUrl } from '../../shared/imageUrl'
import { gateImagePath } from './imageGate'

const MIME: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.bmp': 'image/bmp',
  '.webp': 'image/webp',
  '.tiff': 'image/tiff'
}

function reject(status: number, message: string): Response {
  return new Response(message, { status, headers: { 'X-Content-Type-Options': 'nosniff' } })
}

export function createImageHandler(getRoot: () => string | null): (request: Request) => Promise<Response> {
  return async (request) => {
    const root = getRoot()
    if (root === null) return reject(403, 'No dataset is open')
    const requested = fromImageUrl(request.url)
    if (!gateImagePath(requested, root).ok || requested === null) return reject(403, 'Forbidden')
    try {
      const [realFile, realRoot] = await Promise.all([realpath(requested), realpath(root)])
      const real = gateImagePath(realFile, realRoot)
      if (!real.ok) return reject(403, 'Forbidden')
      if (!(await stat(real.path)).isFile()) return reject(404, 'Not found')
      const body = await readFile(real.path)
      const type = MIME[extname(real.path).toLowerCase()] ?? 'application/octet-stream'
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': type,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'private, max-age=0, must-revalidate',
          // The crop preview reads the pixels, which a canvas only allows for CORS images. Only the app's own page can load odimg:.
          'Access-Control-Allow-Origin': '*'
        }
      })
    } catch {
      return reject(404, 'Not found')
    }
  }
}
