/** Validation of the paths the renderer sends to openDataset (after the approval check). */
import { extname, isAbsolute } from 'node:path'
import { isDirectory, isFile } from './fsutil'

export const DB_FILE = 'compare_results.db'

function requireAbsolute(path: string, what: string): void {
  if (!isAbsolute(path)) throw new Error(`${what} must be an absolute path: ${path}`)
}

export async function checkRoot(root: string): Promise<void> {
  requireAbsolute(root, 'Dataset folder')
  if (!(await isDirectory(root))) throw new Error(`Dataset folder not found: ${root}`)
  if (!(await isFile(`${root}${root.endsWith('/') || root.endsWith('\\') ? '' : '/'}${DB_FILE}`))) {
    throw new Error(`${DB_FILE} not found in ${root}. Pick the folder that contains it.`)
  }
}

export async function checkFileWithExtension(path: string, ext: string, what: string): Promise<void> {
  requireAbsolute(path, what)
  if (extname(path).toLowerCase() !== ext) throw new Error(`${what} must be a ${ext} file: ${path}`)
  if (!(await isFile(path))) throw new Error(`${what} not found: ${path}`)
}
