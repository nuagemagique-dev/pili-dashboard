// The catalog sync screens (the catalog sync page, the VAT letters and the POS block of the product dialog, the POS
// link page and its webshop orders panel): every literal key their sources use and every key the logic picks has a message in each language.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { CATALOG_ENTITIES } from '../utils/catalogSync'
import { CHARGE_KEY_FIELDS } from '../utils/posLink'
import { vatOptions } from '../utils/vat'

const root = resolve(import.meta.dirname, '..')
const LOCALES = ['fr', 'en', 'nl', 'zh'] as const
const load = (name: string) =>
  JSON.parse(readFileSync(resolve(root, 'locales', `${name}.json`), 'utf8')) as object

const lookup = (messages: object, key: string): unknown =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        typeof node === 'object' && node !== null
          ? (node as Record<string, unknown>)[part]
          : undefined,
      messages,
    )

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((entry) => {
    const path = resolve(dir, entry)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })

const KEY =
  /\bt\(\s*'((?:catalogSync|posLink|products\.vat|products\.catalog|products\.choices|validation)[\w.]*)'/gu

const sourceKeys = (): string[] => {
  const files = [
    ...walk(resolve(root, 'components')),
    ...walk(resolve(root, 'pages')),
    ...walk(resolve(root, 'composables')),
    ...walk(resolve(root, 'utils')),
  ].filter((file) => file.endsWith('.vue') || file.endsWith('.ts'))
  const found = new Set<string>()
  for (const file of files) {
    for (const match of readFileSync(file, 'utf8').matchAll(KEY)) found.add(match[1]!)
  }
  return [...found]
}

describe.each(LOCALES)('catalog sync messages in %s', (name) => {
  const messages = load(name)
  const has = (key: string) => {
    const value = lookup(messages, key)
    expect(typeof value === 'string' && /\S/u.test(value), `${name}: ${key}`).toBe(true)
  }

  it('has every literal key the screens use', () => {
    const keys = sourceKeys()
    expect(keys.length).toBeGreaterThan(60)
    for (const key of keys) has(key)
  })

  it('has the keys the logic picks', () => {
    for (const entity of CATALOG_ENTITIES) has(`catalogSync.entities.${entity}`)
    for (const phase of ['beforeFirstSync', 'pending', 'inSync']) {
      has(`catalogSync.status.phase.${phase}`)
      has(`catalogSync.status.hint.${phase}`)
    }
    for (const side of ['dashboard', 'pos']) has(`catalogSync.pending.side.${side}`)
    for (const badge of ['charge', 'retired', 'vatReview', 'notOnPos']) {
      has(`products.catalog.badges.${badge}`)
    }
    for (const option of vatOptions()) has(option.key)
    for (const phase of ['off', 'attention', 'on']) has(`posLink.webshop.phase.${phase}`)
    for (const field of CHARGE_KEY_FIELDS) {
      has(`posLink.webshop.charges.${field}.label`)
      has(`posLink.webshop.charges.${field}.placeholder`)
    }
    for (const error of ['keyTooLong', 'keyInvalid', 'relayConflict', 'saveFailed']) {
      has(`posLink.webshop.errors.${error}`)
    }
    has('catalogSync.errors.generic')
    has('catalogSync.errors.refused')
  })

  it('says POS for the till', () => {
    for (const section of ['catalogSync', 'posLink', 'products.vat', 'products.catalog']) {
      const text = JSON.stringify(lookup(messages, section))
      expect(text, section).not.toMatch(/caisse|cash register|\btill\b|kassa|收银/iu)
    }
  })
})
