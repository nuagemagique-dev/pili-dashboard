import { ref, shallowRef } from 'vue'
import type { Translate } from '~/utils/translate'

export const LANGS = ['fr', 'nl', 'en', 'zh'] as const
export type Lang = (typeof LANGS)[number]
export const LANG_NAMES: Record<Lang, string> = {
  fr: 'Français',
  nl: 'Nederlands',
  en: 'English',
  zh: '中文',
}
const TAGS: Record<Lang, string> = { fr: 'fr-BE', nl: 'nl-BE', en: 'en-GB', zh: 'zh-CN' }

type Texts = Record<string, string>
const load: Record<Lang, () => Promise<{ default: Texts }>> = {
  fr: () => import('@/locales/fr.json'),
  nl: () => import('@/locales/nl.json'),
  en: () => import('@/locales/en.json'),
  zh: () => import('@/locales/zh.json'),
}

export const isLang = (value: unknown): value is Lang => LANGS.includes(value as Lang)

export const lang = ref<Lang>('fr')
const texts = shallowRef<Texts>({})

/** The language's tag for Intl. */
export const tag = (): string => TAGS[lang.value]

export const setLang = async (next: Lang): Promise<void> => {
  texts.value = (await load[next]()).default
  lang.value = next
  localStorage.setItem('lang', next)
  document.documentElement.lang = TAGS[next]
}

/** The language of the last visit on this device, else the browser's. */
export const firstLang = (): Lang =>
  [localStorage.getItem('lang'), ...navigator.languages.map((l) => l.slice(0, 2))].find(isLang) ??
  'fr'

/** Fills `{name}` and picks the form of "one | many": the first below 2 in French, for 1 elsewhere. */
export const fill = (
  text: string,
  named: Record<string, unknown> = {},
  count?: number,
  french = false,
): string => {
  const forms = text.split(' | ')
  const n = count ?? Number(named.count)
  const form = forms.length > 1 && !(french ? n < 2 : n === 1) ? forms[1] : forms[0]
  return (form ?? text).replaceAll(/\{(?<name>\w+)\}/gu, (all, name: string) => {
    const value = named[name]
    return typeof value === 'string' || typeof value === 'number' ? String(value) : all
  })
}

export const t: Translate = (key, named, plural) =>
  fill(texts.value[key] ?? key, named, plural, lang.value === 'fr')
