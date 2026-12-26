import { describe, expect, it } from 'vitest'
import { actionForKey, isRepeatBlocked, collidingClassKeys, shouldIgnoreTarget } from './keys'

const k = (key: string, extra: object = {}) =>
  actionForKey({ key, ctrlKey: false, metaKey: false, altKey: false, ...extra })

describe('triage keys', () => {
  it('maps moves', () => {
    expect(k('f')).toEqual({ kind: 'move', to: 'train' })
    expect(k('ArrowLeft')).toEqual({ kind: 'move', to: 'train' })
    expect(k('Z')).toEqual({ kind: 'move', to: 'R' })
    expect(k('ArrowRight')).toEqual({ kind: 'move', to: 'R' })
    expect(k('d')).toEqual({ kind: 'move', to: 'test' })
    expect(k('v')).toEqual({ kind: 'move', to: 'validation' })
  })
  it('maps navigation, undo, edit, tags and panels', () => {
    expect(k(' ')).toEqual({ kind: 'next' })
    expect(k('ArrowDown')).toEqual({ kind: 'next' })
    expect(k('ArrowUp')).toEqual({ kind: 'prev' })
    expect(k('z', { ctrlKey: true })).toEqual({ kind: 'undo' })
    expect(k('Backspace')).toEqual({ kind: 'undo' })
    expect(k('Enter')).toBeNull()
    expect(k('e')).toEqual({ kind: 'edit' })
    expect(k('h')).toEqual({ kind: 'hideTags' })
    expect(k('3')).toEqual({ kind: 'panels', count: 3 })
  })
  it('ignores other keys and modified keys', () => {
    expect(k('s')).toBeNull()
    expect(k('a')).toBeNull()
    expect(k('f', { ctrlKey: true })).toBeNull()
    expect(k('d', { altKey: true })).toBeNull()
  })
  it('ignores typing targets, dialogs and button activation', () => {
    expect(shouldIgnoreTarget({ tagName: 'INPUT' }, 'a')).toBe(true)
    expect(shouldIgnoreTarget({ tagName: 'DIV', closest: () => ({}) }, 'a')).toBe(true)
    expect(shouldIgnoreTarget({ tagName: 'BUTTON', closest: () => null }, ' ')).toBe(true)
    expect(shouldIgnoreTarget({ tagName: 'BUTTON', closest: () => null }, 'a')).toBe(false)
    expect(shouldIgnoreTarget({ tagName: 'BODY', closest: () => null }, 'a')).toBe(false)
  })
  it('blocks auto-repeat for moves and undo only', () => {
    expect(isRepeatBlocked({ kind: 'move', to: 'train' })).toBe(true)
    expect(isRepeatBlocked({ kind: 'undo' })).toBe(true)
    expect(isRepeatBlocked({ kind: 'next' })).toBe(false)
  })
  it('flags a space class key', () => {
    expect(collidingClassKeys([{ key: ' ' }])).toHaveLength(1)
  })
  it('finds class keys colliding with triage keys', () => {
    const found = collidingClassKeys([{ key: 'D' }, { key: 'S' }, { key: 'E' }, {}])
    expect(found.map((c) => c.key)).toEqual(['D', 'E'])
  })
})
