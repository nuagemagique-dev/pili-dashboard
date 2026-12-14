import { describe, expect, it } from 'vite-plus/test'
import { DEFAULT_VAT, VAT_RATES, isVatLetter, vatInput, vatOptions } from '~/utils/vat'

describe('VAT letters', () => {
  it('knows the five POS letters and their rates', () => {
    expect(VAT_RATES).toEqual({ A: 21, B: 12, C: 6, D: 0, X: null })
    expect(['A', 'B', 'C', 'D', 'X'].every(isVatLetter)).toBe(true)
    expect(isVatLetter('E')).toBe(false)
    expect(isVatLetter('')).toBe(false)
    expect(isVatLetter(undefined)).toBe(false)
  })

  it('starts a new product as food: B eaten in, C taken away', () => {
    expect(DEFAULT_VAT).toEqual({ vatEatIn: 'B', vatTakeaway: 'C' })
  })

  it('labels each letter with its rate, X as out of scope', () => {
    expect(vatOptions()).toEqual([
      { value: 'A', key: 'products.vat.letters.rate', rate: 21 },
      { value: 'B', key: 'products.vat.letters.rate', rate: 12 },
      { value: 'C', key: 'products.vat.letters.rate', rate: 6 },
      { value: 'D', key: 'products.vat.letters.rate', rate: 0 },
      { value: 'X', key: 'products.vat.letters.outOfScope', rate: null },
    ])
  })
})

describe('what the product form sends', () => {
  const form = { vatEatIn: 'A', vatTakeaway: 'C' }

  it('always sends both letters for a new product', () => {
    expect(vatInput(null, form, false)).toEqual(form)
  })

  it('sends both letters when one changed', () => {
    expect(vatInput({ vatEatIn: 'A', vatTakeaway: 'A' }, form, false)).toEqual(form)
    expect(vatInput({ vatEatIn: 'B', vatTakeaway: 'C' }, form, false)).toEqual(form)
  })

  it('sends nothing for unchanged letters, unless the owner confirmed them', () => {
    expect(vatInput({ vatEatIn: 'A', vatTakeaway: 'C' }, form, false)).toBeNull()
    expect(vatInput({ vatEatIn: 'A', vatTakeaway: 'C' }, form, true)).toEqual(form)
  })
})
