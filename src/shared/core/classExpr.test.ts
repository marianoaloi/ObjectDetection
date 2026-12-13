import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { evalClassExpr, formatClassExpr, legacyGroupToExpr, parseClassExpr, type ClassExpr } from './classExpr'

function parse(text: string, count = 11): ClassExpr {
  const r = parseClassExpr(text, count)
  if (!r.ok) throw new Error(r.error)
  return r.ast
}
const has = (...ids: number[]): ReadonlySet<number> => new Set(ids)

describe('parseClassExpr / formatClassExpr', () => {
  it('round-trips canonical text', () => {
    for (const t of ['1', '!1', '1 || 2', '1 && 2', '(1 || 2) && !(3 || 4)', '!(1 && 2) || 3']) {
      expect(formatClassExpr(parse(t))).toBe(t)
    }
  })
  it('round-trips the ast', () => {
    const ast = parse('((1||2)&&3)||!4')
    expect(parse(formatClassExpr(ast))).toEqual(ast)
  })
  it('accepts word operators and flattens', () => {
    expect(formatClassExpr(parse('1 or 2 OR 3'))).toBe('1 || 2 || 3')
    expect(formatClassExpr(parse('not 1 and 2'))).toBe('!1 && 2')
  })
  it('reports errors', () => {
    expect(parseClassExpr('', 3)).toMatchObject({ ok: false })
    expect(parseClassExpr('1 &&', 3)).toMatchObject({ ok: false })
    expect(parseClassExpr('(1', 3)).toMatchObject({ ok: false })
    expect(parseClassExpr('1 2', 3)).toMatchObject({ ok: false })
    expect(parseClassExpr('1 $ 2', 3)).toMatchObject({ ok: false })
  })
  it('checks the class range', () => {
    expect(parseClassExpr('3', 3)).toMatchObject({ ok: false })
    expect(parseClassExpr('2', 3)).toMatchObject({ ok: true })
    expect(parseClassExpr('99', Infinity)).toMatchObject({ ok: true })
  })
  it('limits nesting depth', () => {
    expect(parseClassExpr('('.repeat(300) + '1' + ')'.repeat(300), 3)).toMatchObject({ ok: false })
  })
})

describe('evalClassExpr', () => {
  it('evaluates class, not, and, or', () => {
    expect(evalClassExpr(parse('1'), has(1))).toBe(true)
    expect(evalClassExpr(parse('1'), has())).toBe(false)
    expect(evalClassExpr(parse('!1'), has())).toBe(true)
    expect(evalClassExpr(parse('1 && 2'), has(1))).toBe(false)
    expect(evalClassExpr(parse('1 && 2'), has(1, 2))).toBe(true)
    expect(evalClassExpr(parse('1 || 2'), has(2))).toBe(true)
  })
  it('evaluates legacy groups', () => {
    expect(evalClassExpr(legacyGroupToExpr([1, -2], 'AND'), has(1))).toBe(true)
    expect(evalClassExpr(legacyGroupToExpr([1, -2], 'AND'), has(1, 2))).toBe(false)
  })
})

describe('body.maloi groups', () => {
  const groups: Array<[string, string, number[], boolean][]> = [
    ['maschio', '6 || 7 || 8 || 9', [], false],
    ['umano', '4 || 5', [5], true],
    ['Big Bear', '(6 || 7 || 8 || 9) && !(1 || 2 || 3)', [6], true]
  ].map(([n, e, ids, want]) => [[n as string, e as string, ids as number[], want as boolean]])
  it.each(groups.flat())('%s', (_name, expr, ids, want) => {
    expect(evalClassExpr(parse(expr), has(...ids))).toBe(want)
    expect(formatClassExpr(parse(expr))).toBe(expr)
  })
  it('Big Bear excludes images with classes 1..3', () => {
    const ast = parse('(6 || 7 || 8 || 9) && !(1 || 2 || 3)')
    expect(evalClassExpr(ast, has(6, 2))).toBe(false)
    expect(evalClassExpr(ast, has(9, 0))).toBe(true)
  })
  const file = 'C:/Users/maria/Downloads/j3/body.maloi'
  it.skipIf(!existsSync(file))('the real body.maloi groups parse', () => {
    const doc = JSON.parse(readFileSync(file, 'utf8')) as { group: Array<{ expr: string }> }
    for (const g of doc.group) expect(parseClassExpr(g.expr, 11).ok).toBe(true)
  })
})
