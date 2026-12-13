/** Triage key table (pure) and the window listener that dispatches it. */
import { useEffect } from 'react'

export type TriageAction =
  | { kind: 'move'; to: 'train' | 'R' | 'test' | 'validation' }
  | { kind: 'next' }
  | { kind: 'prev' }
  | { kind: 'undo' }
  | { kind: 'edit' }
  | { kind: 'hideTags' }
  | { kind: 'panels'; count: number }

export interface KeyLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
}

/** Every key the triage screen owns, upper-cased, for class-key collision checks. */
export const TRIAGE_KEYS: readonly string[] = [
  'A', 'F', 'D', 'V', 'H', 'E', 'ARROWLEFT', 'ARROWRIGHT', 'ARROWDOWN', 'ARROWUP',
  ' ', 'BACKSPACE', 'ENTER', '1', '2', '3', '4'
]

export function actionForKey(event: KeyLike): TriageAction | null {
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (event.altKey || event.metaKey) return null
  if (event.ctrlKey) return key === 'z' ? { kind: 'undo' } : null
  switch (key) {
    case 'a':
    case 'ArrowLeft':
      return { kind: 'move', to: 'train' }
    case 'f':
    case 'ArrowRight':
      return { kind: 'move', to: 'R' }
    case 'd':
      return { kind: 'move', to: 'test' }
    case 'v':
      return { kind: 'move', to: 'validation' }
    case ' ':
    case 'ArrowDown':
      return { kind: 'next' }
    case 'ArrowUp':
      return { kind: 'prev' }
    case 'Backspace':
      return { kind: 'undo' }
    case 'Enter':
    case 'e':
      return { kind: 'edit' }
    case 'h':
      return { kind: 'hideTags' }
    case '1':
    case '2':
    case '3':
    case '4':
      return { kind: 'panels', count: Number(key) }
    default:
      return null
  }
}

/** Class keys (upper-case) that are also triage keys: shown as a warning in the edit dialog. */
export function collidingClassKeys<T extends { key?: string }>(classes: readonly T[]): T[] {
  return classes.filter((c) => c.key !== undefined && TRIAGE_KEYS.includes(c.key.toUpperCase()))
}

interface TargetLike {
  tagName?: string
  isContentEditable?: boolean
  closest?: (selector: string) => unknown
}

/** True when the key belongs to the focused widget (typing, select, dialog, activating a button). */
export function shouldIgnoreTarget(target: TargetLike | null, key: string): boolean {
  if (target === null) return false
  const tag = (target.tagName ?? '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return true
  if (target.closest?.('[role="dialog"], [role="listbox"], [role="menu"], [role="combobox"]')) return true
  return (tag === 'BUTTON' || target.closest?.('[role="button"]') != null) && (key === ' ' || key === 'Enter')
}

/** Holding a key must not triage or undo a burst of images; navigation may repeat. */
export function isRepeatBlocked(action: TriageAction): boolean {
  return action.kind === 'move' || action.kind === 'undo'
}

export function useTriageKeys(enabled: boolean, run: (action: TriageAction) => void): void {
  useEffect(() => {
    if (!enabled) return undefined
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return
      if (shouldIgnoreTarget(event.target as TargetLike | null, event.key)) return
      const action = actionForKey(event)
      if (action === null) return
      if (event.repeat && isRepeatBlocked(action)) {
        event.preventDefault()
        return
      }
      event.preventDefault()
      run(action)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled, run])
}
