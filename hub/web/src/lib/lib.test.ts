import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { problemsOf, stateOfRow, type FleetRow, type Summary } from '@/lib/fleet'
import { fill } from '@/lib/i18n'
import { matches, stateOf, type MenuProduct } from '@/lib/menu'
import { businessDay, csv, periodOf } from '@/lib/numbers'
import { untilTomorrow } from '@/lib/shop'
import en from '@/locales/en.json'
import fr from '@/locales/fr.json'
import nl from '@/locales/nl.json'
import zh from '@/locales/zh.json'

const src = join(import.meta.dirname, '..')

describe('texts', () => {
  const holes = (text: string): string[] => [...new Set(text.match(/\{\w+\}/gu))].toSorted()
  it.each(Object.entries({ nl, en, zh }))('%s has every text, with the same blanks', (_, other) => {
    const texts: Record<string, string> = other
    expect(Object.keys(texts).toSorted()).toEqual(Object.keys(fr).toSorted())
    for (const [key, text] of Object.entries(fr)) {
      expect(texts[key], key).toBeTruthy()
      expect(holes(texts[key] ?? ''), key).toEqual(holes(text))
    }
  })

  it('has a text for every key written in the sources', () => {
    const missing = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.(?:ts|vue)$/u.test(name) && !name.endsWith('.test.ts'))
      .flatMap((name) =>
        [...readFileSync(join(src, name), 'utf8').matchAll(/\bt\(\s*'(?<key>[\w.]+)'/gu)]
          .map((found) => found.groups?.key ?? '')
          .filter((key) => !(key in fr))
          .map((key) => `${name}: ${key}`),
      )
    expect(missing).toEqual([])
  })

  it('fills the blanks and picks the plural of the language', () => {
    const text = '{count} commande | {count} commandes'
    expect(fill(text, { count: 0 }, undefined, true)).toBe('0 commande')
    expect(fill(text, { count: 2 }, undefined, true)).toBe('2 commandes')
    expect(fill('{count} order | {count} orders', { count: 0 })).toBe('0 orders')
    expect(fill('{count} order | {count} orders', { count: 1 })).toBe('1 order')
    expect(fill('{who} and {missing}', { who: 'A' })).toBe('A and {missing}')
  })
})

describe('days', () => {
  it('counts the hours before 05:00 with the day before', () => {
    expect(businessDay(new Date('2026-12-31T03:59:00Z'))).toBe('2026-12-30')
    expect(businessDay(new Date('2026-12-31T04:00:00Z'))).toBe('2026-12-31')
  })
  it('gives the days of a period', () => {
    const on = '2027-01-01'
    expect(periodOf('yesterday', on)).toEqual({ from: '2026-12-31', to: '2026-12-31' })
    expect(periodOf('week', on)).toEqual({ from: '2026-12-25', to: '2026-12-31' })
    expect(periodOf('month4', on)).toEqual({ from: '2026-12-04', to: '2026-12-31' })
    expect(periodOf('month', on)).toEqual({ from: '2027-01-01', to: '2027-01-01' })
    expect(periodOf('lastMonth', on)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })
  it('ends "until tomorrow" at the next 05:00 in Brussels, in winter and in summer', () => {
    const until = (at: string): string => new Date(untilTomorrow(new Date(at))).toISOString()
    expect(until('2026-12-30T20:00:00Z')).toBe('2026-12-31T04:00:00.000Z')
    expect(until('2026-12-31T00:30:00Z')).toBe('2026-12-31T04:00:00.000Z')
    expect(until('2026-07-01T20:00:00Z')).toBe('2026-07-02T03:00:00.000Z')
  })
})

describe('csv', () => {
  it('writes what a Belgian spreadsheet reads', () => {
    expect(
      csv([
        ['Jour', 12.5, null],
        ['a;b', 'say "x"', -3],
      ]),
    ).toBe('\uFEFFJour;12,5;\r\n"a;b";"say ""x""";-3\r\n')
  })
  it('does not let a name run as a formula', () => {
    expect(csv([['=HYPERLINK("x")', '+32', '-5,00 €', '@a']])).toBe(
      `\uFEFF"'=HYPERLINK(""x"")";'+32;'-5,00 €;'@a\r\n`,
    )
  })
})

describe('menu', () => {
  const product = {
    code: 'P12',
    name: 'Bœuf épicé',
    translations: [
      { language: 'nl', name: 'Pittig rundvlees' },
      { language: 'zh', name: '辣牛肉' },
    ],
    isVisible: true,
    isAvailable: true,
  } as unknown as MenuProduct
  it.each(['', 'p1', 'epice', 'RUND', '牛肉'])('finds it with "%s"', (search) => {
    expect(matches(product, search)).toBe(true)
  })
  it('does not find it with the end of its code or another name', () => {
    expect(matches(product, '12')).toBe(false)
    expect(matches(product, 'poulet')).toBe(false)
  })
  it('says how it is sold', () => {
    expect(stateOf(product)).toBe('onSale')
    expect(stateOf({ ...product, isAvailable: false })).toBe('soldOut')
    expect(stateOf({ ...product, isVisible: false })).toBe('hidden')
  })
})

describe('fleet', () => {
  const now = Date.parse('2026-12-30T19:00:00Z')
  const row = (summary: Partial<Summary> | null): FleetRow =>
    ({
      slug: 'a',
      name: 'A',
      summary: summary && {
        down: false,
        ordering: true,
        open: true,
        waitingSince: null,
        ...summary,
      },
    }) as FleetRow
  it('names what needs an answer', () => {
    expect(problemsOf(row(null), now)).toEqual([])
    expect(problemsOf(row({}), now)).toEqual([])
    expect(problemsOf(row({ waitingSince: '2026-12-30T18:56:00Z' }), now)).toEqual([])
    expect(problemsOf(row({ waitingSince: '2026-12-30T18:55:00Z', ordering: false }), now)).toEqual(
      ['waiting', 'paused'],
    )
    // The last known figures of a restaurant that does not answer are not news.
    expect(problemsOf(row({ down: true, ordering: false }), now)).toEqual(['down'])
  })
  it('says the state in one word', () => {
    expect(stateOfRow(row(null))).toBe('unknown')
    expect(stateOfRow(row({ down: true }))).toBe('down')
    expect(stateOfRow(row({ ordering: false }))).toBe('paused')
    expect(stateOfRow(row({}))).toBe('open')
    expect(stateOfRow(row({ open: false }))).toBe('closed')
  })
})
