/*
 * The VAT of a product as the POS letters (pili-api docs/catalogsync/DESIGN.md section 2.2): one letter eaten in, one
 * taken away or delivered. Belgian rates, December 2026: prepared food B eaten in and C taken away; beverages A eaten
 * in, a soft drink taken away C and alcohol A. The rate of a product is the rate of its letters: nothing here knows a
 * date or a rule beyond the defaults of a new product.
 */

export const VAT_LETTERS = ['A', 'B', 'C', 'D', 'X'] as const

export type VatLetter = (typeof VAT_LETTERS)[number]

/** The rate of each letter in percent; X is out of the VAT scope (no rate). */
export const VAT_RATES: Record<VatLetter, number | null> = { A: 21, B: 12, C: 6, D: 0, X: null }

/** A new product is food: B eaten in, C taken away or delivered. */
export const DEFAULT_VAT = { vatEatIn: 'B', vatTakeaway: 'C' } as const satisfies {
  vatEatIn: VatLetter
  vatTakeaway: VatLetter
}

export const isVatLetter = (value: unknown): value is VatLetter =>
  typeof value === 'string' && (VAT_LETTERS as readonly string[]).includes(value)

/** The option of a letter in a select: the i18n key of its label and its rate for the label's `{rate}`. */
export interface VatOption {
  value: VatLetter
  key: string
  rate: number | null
}

export const vatOptions = (): VatOption[] =>
  VAT_LETTERS.map((value) => ({
    value,
    key: value === 'X' ? 'products.vat.letters.outOfScope' : 'products.vat.letters.rate',
    rate: VAT_RATES[value],
  }))

/**
 * The VAT the product form sends. A new product always sends both letters. An edited one sends them only when one
 * changed or when the owner confirmed letters the migration guessed: saving both letters is what clears the review, so
 * an unrelated edit never clears it by itself. Null sends nothing.
 */
export const vatInput = (
  stored: { vatEatIn?: string | null; vatTakeaway?: string | null } | null,
  form: { vatEatIn: string; vatTakeaway: string },
  confirmed: boolean,
): { vatEatIn: string; vatTakeaway: string } | null => {
  const letters = { vatEatIn: form.vatEatIn, vatTakeaway: form.vatTakeaway }
  if (stored === null) return letters
  const changed = stored.vatEatIn !== form.vatEatIn || stored.vatTakeaway !== form.vatTakeaway
  return changed || confirmed ? letters : null
}
