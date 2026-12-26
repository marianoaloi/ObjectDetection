import { useCallback, useEffect, useRef, useState, type RefCallback } from 'react'

export interface Size {
  width: number
  height: number
}

/** Measures an element (stays null where ResizeObserver does not exist, e.g. jsdom). */
export function useElementSize<T extends HTMLElement>(): { ref: RefCallback<T>; size: Size | null } {
  const [size, setSize] = useState<Size | null>(null)
  const observer = useRef<ResizeObserver | null>(null)
  const ref = useCallback<RefCallback<T>>((node) => {
    observer.current?.disconnect()
    observer.current = null
    if (node === null || typeof ResizeObserver === 'undefined') return
    const measure = (): void => setSize({ width: node.clientWidth, height: node.clientHeight })
    measure()
    observer.current = new ResizeObserver(measure)
    observer.current.observe(node)
  }, [])
  useEffect(() => () => observer.current?.disconnect(), [])
  return { ref, size }
}

/** Loads `url` into an HTMLImageElement; null loads nothing. */
export function useLoadedImage(url: string | null): { image: HTMLImageElement | null; error: boolean } {
  const [state, setState] = useState<{ url: string | null; image: HTMLImageElement | null; error: boolean }>({
    url: null,
    image: null,
    error: false
  })
  useEffect(() => {
    if (url === null) return undefined
    let cancelled = false
    const img = new Image()
    // Without this the image taints a canvas, and the crop preview could not read its pixels.
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (!cancelled) setState({ url, image: img, error: false })
    }
    img.onerror = () => {
      if (!cancelled) setState({ url, image: null, error: true })
    }
    img.src = url
    return () => {
      cancelled = true
    }
  }, [url])
  return state.url === url ? { image: state.image, error: state.error } : { image: null, error: false }
}

export function fitScale(source: Size, box: Size): number {
  if (source.width <= 0 || source.height <= 0) return 1
  return Math.min(box.width / source.width, box.height / source.height)
}
