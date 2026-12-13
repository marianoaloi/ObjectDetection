import { describe, expect, it } from 'vitest'
import { mergeClassKeys, parseClassConfigText, parseMaloiText } from './maloi'

const names = 'a,b,c,d'

describe('parseMaloiText', () => {
  it('throws on invalid JSON and on non-objects', () => {
    expect(() => parseMaloiText('{nope')).toThrow(/Invalid JSON/)
    expect(() => parseMaloiText('[1]')).toThrow(/JSON object/)
    expect(() => parseMaloiText('null')).toThrow(/JSON object/)
  })
  it('parses an empty object', () => {
    expect(parseMaloiText('{}')).toEqual({ classNames: [], groups: [], focus: [], unfocus: [], onnx: null, warnings: [] })
  })
  it('splits and trims class names, dropping empties', () => {
    expect(parseMaloiText('{"classes":" a , b,,c ,"}').classNames).toEqual(['a', 'b', 'c'])
    expect(parseMaloiText('{"classes":5}').classNames).toEqual([])
  })
  it('parses groups with canonical expr', () => {
    const r = parseMaloiText(JSON.stringify({ classes: names, group: [{ name: 'g', expr: '(0||1)&&!(2)' }] }))
    expect(r.groups).toHaveLength(1)
    expect(r.groups[0]).toMatchObject({ name: 'g', expr: '(0 || 1) && !2' })
    expect(r.warnings).toEqual([])
  })
  it('accepts the legacy classes+join group', () => {
    const r = parseMaloiText(JSON.stringify({ classes: names, group: [{ name: 'l', classes: [1, -2], join: 'and' }] }))
    expect(r.groups[0].expr).toBe('1 && !2')
  })
  it('skips bad groups with a warning', () => {
    const r = parseMaloiText(
      JSON.stringify({
        classes: names,
        group: [{ expr: '1' }, { name: 'x', expr: '9' }, { name: 'y' }, { name: 'ok', expr: '1' }, { name: 'ok', expr: '2' }, 7, { name: 'z', expr: '1 &&' }]
      })
    )
    expect(r.groups.map((x) => x.name)).toEqual(['ok'])
    expect(r.warnings).toHaveLength(6)
  })
  it('ignores a non-array group', () => {
    const r = parseMaloiText('{"classes":"a","group":{}}')
    expect(r.groups).toEqual([])
    expect(r.warnings).toHaveLength(1)
  })
  it('keeps valid focus ids in order without repeats and warns on others', () => {
    const r = parseMaloiText(JSON.stringify({ classes: names, focus: [3, 1, 3, 9, -1, 1.5, 'x'] }))
    expect(r.focus).toEqual([3, 1])
    expect(r.warnings).toHaveLength(4)
  })
  it('lets focus win over unfocus', () => {
    const r = parseMaloiText(JSON.stringify({ classes: names, focus: [1], unfocus: [1, 2] }))
    expect(r.unfocus).toEqual([2])
    expect(r.warnings.some((w) => w.includes('already in "focus"'))).toBe(true)
  })
  it('ignores non-array focus and reads onnx', () => {
    const r = parseMaloiText('{"classes":"a","focus":3,"unfocus":"x","onnx":"m.onnx"}')
    expect(r.focus).toEqual([])
    expect(r.unfocus).toEqual([])
    expect(r.onnx).toBe('m.onnx')
    expect(r.warnings).toHaveLength(2)
  })
})

describe('parseClassConfigText', () => {
  it('throws on invalid JSON and returns [] without classes', () => {
    expect(() => parseClassConfigText('x')).toThrow(/Invalid JSON/)
    expect(parseClassConfigText('{}')).toEqual([])
    expect(parseClassConfigText('[]')).toEqual([])
  })
  it('upper-cases single-character keys and skips malformed entries', () => {
    const text = JSON.stringify({
      classes: [{ class: 'a', id: 0, key: 's' }, { class: 'b', id: 1, key: 'ab' }, { class: 'c' }, { id: 3 }, { class: 'e', id: -1 }, null, { class: 'f', id: 5 }]
    })
    expect(parseClassConfigText(text)).toEqual([{ id: 0, name: 'a', key: 'S' }, { id: 1, name: 'b' }, { id: 5, name: 'f' }])
  })
})

describe('mergeClassKeys', () => {
  it('returns the plain class list without config', () => {
    expect(mergeClassKeys(['a', 'b'], [])).toEqual({ classes: [{ id: 0, name: 'a' }, { id: 1, name: 'b' }], warnings: [] })
  })
  it('adds keys for matching id and name', () => {
    const r = mergeClassKeys(['a', 'b'], [{ id: 1, name: 'b', key: 'Q' }])
    expect(r.classes).toEqual([{ id: 0, name: 'a' }, { id: 1, name: 'b', key: 'Q' }])
    expect(r.warnings).toEqual([])
  })
  it('drops a key on name mismatch or unknown id with a warning', () => {
    const r = mergeClassKeys(['a', 'b'], [{ id: 0, name: 'zzz', key: 'Q' }, { id: 7, name: 'b', key: 'W' }])
    expect(r.classes.every((c) => c.key === undefined)).toBe(true)
    expect(r.warnings).toHaveLength(2)
  })
  it('keeps the first of a duplicate key', () => {
    const r = mergeClassKeys(['a', 'b'], [{ id: 0, name: 'a', key: 'Q' }, { id: 1, name: 'b', key: 'Q' }])
    expect(r.classes[0].key).toBe('Q')
    expect(r.classes[1].key).toBeUndefined()
    expect(r.warnings).toHaveLength(1)
  })
  it('ignores entries without a key', () => {
    expect(mergeClassKeys(['a'], [{ id: 0, name: 'other' }]).warnings).toEqual([])
  })
})
