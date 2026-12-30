<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { ProductChoiceGroup } from '~/types'
import { buildGraphqlUpload } from '~/utils/graphqlUpload'
import { parseCents } from '~/utils/money'
import { productThumbnailUrl } from '~/utils/productImage'
import { vatInput } from '~/utils/vat'
import { moment, plain, price } from '@/lib/format'
import { gql } from '@/lib/gql'
import { send } from '@/lib/http'
import { LANGS, LANG_NAMES, t, type Lang } from '@/lib/i18n'
import {
  VAT_KINDS,
  askProduct,
  putBack,
  stateOf,
  stopSelling,
  useMenu,
  vatKindOf,
  type FullProduct,
  type SaleState,
  type VatKind,
} from '@/lib/menu'
import { useQuery } from '@/lib/query'
import { readOnly, restaurant, slug } from '@/lib/session'
import { attempt } from '@/lib/toast'
import Choice from '@/ui/Choice.vue'
import Icon from '@/ui/Icon.vue'
import OptionGroup from '@/ui/OptionGroup.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'
import Switch from '@/ui/Switch.vue'

/** One product, whole. Its state and its options are saved at once, the rest with the button. */
const route = useRoute()
const router = useRouter()
const id = computed(() => String(route.params.id))
const isNew = computed(() => id.value === 'new')
const menu = useMenu()
const query = useQuery<FullProduct | false>(
  () => `product:${slug.value}:${id.value}`,
  async () => {
    if (isNew.value) return false
    const product = await askProduct(id.value)
    if (!touched.value) fill(product)
    return product
  },
  ['product'],
)
const product = computed(() => query.data.value || null)

const FLAGS = [
  'isFeatured',
  'isDiscountable',
  'isLunchOnly',
  'isVegetarian',
  'isHalal',
  'isSpicy',
] as const
const empty = (): Record<Lang, { name: string; description: string }> => ({
  fr: { name: '', description: '' },
  nl: { name: '', description: '' },
  en: { name: '', description: '' },
  zh: { name: '', description: '' },
})
const form = reactive({
  texts: empty(),
  price: '',
  takeaway: '',
  categoryId: '',
  code: '',
  pieces: '',
  vat: 'dish' as VatKind,
  checked: false,
  isFeatured: false,
  isDiscountable: true,
  isLunchOnly: false,
  isVegetarian: false,
  isHalal: false,
  isSpicy: false,
})
const touched = ref(false)
const spoken = ref<Lang>('fr')
function fill(p: FullProduct): void {
  form.texts = empty()
  for (const x of p.full) {
    if (x.language in form.texts)
      form.texts[x.language as Lang] = { name: x.name, description: x.description ?? '' }
  }
  Object.assign(form, {
    price: plain(parseCents(p.price) ?? 0),
    takeaway: p.takeawayPrice === null ? '' : plain(parseCents(p.takeawayPrice) ?? 0),
    categoryId: p.category.id,
    code: p.code ?? '',
    pieces: p.pieceCount === null ? '' : String(p.pieceCount),
    vat: vatKindOf(p.vatEatIn, p.vatTakeaway),
    checked: false,
    ...Object.fromEntries(FLAGS.map((flag) => [flag, p[flag]])),
  })
}
const kinds = computed(() =>
  [
    ...(Object.keys(VAT_KINDS) as VatKind[]),
    ...(form.vat === 'other' ? ['other' as const] : []),
  ].map((value) => ({ value, text: t(`menu.vat.${value}`) })),
)
const amount = (text: string): string | null => {
  const value = parseCents(text)
  return value === null || value < 0 ? null : (value / 100).toFixed(2)
}
const invalid = computed(
  () =>
    !form.texts.fr.name.trim() ||
    !form.categoryId ||
    amount(form.price) === null ||
    (form.takeaway.trim() !== '' && amount(form.takeaway) === null),
)

/* The photo: chosen, seen with or without its background, stored on save. */
const file = ref<File | null>(null)
const shown = ref('')
const cleaned = ref(false)
const cleaning = ref(false)
const show = (blob: Blob | null): void => {
  if (shown.value) URL.revokeObjectURL(shown.value)
  shown.value = blob ? URL.createObjectURL(blob) : ''
}
onBeforeUnmount(() => show(null))
const choose = (event: Event): void => {
  file.value = (event.target as HTMLInputElement).files?.[0] ?? null
  cleaned.value = false
  touched.value = true
  show(file.value)
}
const clean = async (): Promise<void> => {
  const image = file.value
  if (!image) return
  cleaning.value = true
  await attempt(async () => {
    const body = new FormData()
    body.append('image', image, image.name)
    show(
      await (await send(`/r/${slug.value}/api/v1/images/preview`, { method: 'POST', body })).blob(),
    )
    cleaned.value = true
  })
  cleaning.value = false
}

const busy = ref(false)
const save = async (): Promise<void> => {
  const p = product.value
  const kind = form.vat
  const letters =
    kind === 'other'
      ? { vatEatIn: p?.vatEatIn ?? 'B', vatTakeaway: p?.vatTakeaway ?? 'C' }
      : { vatEatIn: VAT_KINDS[kind][0], vatTakeaway: VAT_KINDS[kind][1] }
  const input: Record<string, unknown> = {
    code: form.code.trim() || null,
    price: amount(form.price),
    takeawayPrice: form.takeaway.trim() === '' ? '' : amount(form.takeaway),
    pieceCount: /^\d+$/u.test(form.pieces.trim()) ? Number(form.pieces) : null,
    // The site needs a name in three languages: a Dutch or English one left empty is the French one.
    translations: LANGS.flatMap((l) => {
      const own = form.texts[l].name.trim() || l === 'zh'
      const { name, description } = form.texts[own ? l : 'fr']
      return name.trim()
        ? [{ language: l, name: name.trim(), description: description.trim() }]
        : []
    }),
    ...Object.fromEntries(FLAGS.map((flag) => [flag, form[flag]])),
    ...vatInput(p, letters, form.checked),
  }
  const create = p === null
  const variables = create
    ? { input: { ...input, categoryId: form.categoryId, isAvailable: true, isVisible: true } }
    : { id: p.id, input: { ...input, categoryID: form.categoryId } }
  const mutation = create
    ? /* GraphQL */ 'mutation ($input: CreateProductInput!) { product: createProduct(input: $input) { id } }'
    : /* GraphQL */ 'mutation ($id: ID!, $input: UpdateProductInput!) { product: updateProduct(id: $id, input: $input) { id } }'
  busy.value = true
  let saved = ''
  const done = await attempt(async () => {
    const upload = file.value
      ? buildGraphqlUpload({
          query: mutation,
          variables: {
            ...variables,
            input: { ...variables.input, removeBackground: cleaned.value },
          },
          fileVariable: 'input.image',
          file: file.value,
        })
      : undefined
    saved = (await gql<{ product: { id: string } }>(mutation, variables, upload)).product.id
  }, t('saved'))
  busy.value = false
  if (!done) return
  touched.value = false
  file.value = null
  show(null)
  void menu.reload()
  if (create) await router.replace(`/r/${slug.value}/menu/${saved}`)
  else await query.reload()
}

const state = computed((): SaleState => (product.value ? stateOf(product.value) : 'onSale'))
const stopping = ref(false)
const reload = (): void => {
  void query.reload()
  void menu.reload()
}
const setState = async (next: SaleState): Promise<void> => {
  const p = product.value
  if (!p || next === state.value) return
  if (next === 'soldOut') {
    stopping.value = true
    return
  }
  if (next === 'onSale' && p.isVisible) return putBack(p, reload)
  const input = next === 'hidden' ? { isVisible: false } : { isVisible: true, isAvailable: true }
  if (
    await attempt(
      () =>
        gql(
          /* GraphQL */ 'mutation ($id: ID!, $input: UpdateProductInput!) { updateProduct(id: $id, input: $input) { id } }',
          { id: p.id, input },
        ),
      t('saved'),
    )
  )
    reload()
}
const stop = async (until: 'tomorrow' | 'open'): Promise<void> => {
  const p = product.value
  if (!p) return
  // A hidden product comes back in sight as sold out.
  if (
    !p.isVisible &&
    !(await attempt(() =>
      gql(
        /* GraphQL */ 'mutation ($id: ID!) { updateProduct(id: $id, input: { isVisible: true }) { id } }',
        {
          id: p.id,
        },
      ),
    ))
  )
    return
  if (await stopSelling(p, until, reload)) stopping.value = false
}

const group = ref<ProductChoiceGroup | 'new' | null>(null)
const grouping = computed({
  get: () => group.value !== null,
  set: () => {
    group.value = null
  },
})
</script>

<template>
  <RouterLink class="back" :to="`/r/${slug}/menu`"
    ><Icon name="chevron-left" />{{ t('nav.menu') }}</RouterLink
  >
  <State v-if="query.data.value === null" :query="query" />
  <template v-else>
    <h1>{{ isNew ? t('menu.newProduct') : product?.name }}</h1>
    <section v-if="product" class="card">
      <Choice
        :model-value="state"
        look="seg"
        :label="t('menu.state')"
        :options="[
          { value: 'onSale', text: t('menu.onSale') },
          { value: 'soldOut', text: t('menu.soldOut') },
          { value: 'hidden', text: t('menu.hidden') },
        ]"
        @update:model-value="setState"
      />
      <p v-if="state === 'soldOut'" class="t14 mute">
        {{
          product.soldOutUntil
            ? t('menu.backAt', { time: moment(product.soldOutUntil) })
            : t('menu.noEnd')
        }}
      </p>
      <p v-else-if="state === 'hidden'" class="t14 mute">{{ t('menu.hiddenHelp') }}</p>
    </section>
    <form class="two-col" @submit.prevent="save" @input="touched = true">
      <div class="col">
        <section class="card">
          <header><h2>{{ t('menu.namePrice') }}</h2></header>
          <Choice
            v-model="spoken"
            :label="t('account.language')"
            :options="LANGS.map((l) => ({ value: l, text: LANG_NAMES[l] }))"
          />
          <label class="field"
            ><span>{{ t('menu.name') }}</span
            ><input
              v-model="form.texts[spoken].name"
              :lang="spoken"
              :placeholder="spoken === 'fr' ? '' : form.texts.fr.name"
              maxlength="200"
            /><small v-if="spoken === 'fr'">{{ t('menu.nameHelp') }}</small></label
          >
          <label class="field"
            ><span>{{ t('menu.description') }}</span
            ><textarea
              v-model="form.texts[spoken].description"
              :lang="spoken"
              :placeholder="spoken === 'fr' ? '' : form.texts.fr.description"
            />
          </label>
          <div class="pair">
            <label class="field"
              ><span>{{ t('menu.priceEuro') }}</span
              ><input v-model="form.price" class="num" inputmode="decimal"
            /></label>
            <label class="field"
              ><span>{{ t('menu.takeawayPrice') }}</span
              ><input
                v-model="form.takeaway"
                class="num"
                inputmode="decimal"
                :placeholder="t('menu.same')"
            /></label>
          </div>
          <label class="field"
            ><span>{{ t('menu.category') }}</span>
            <select v-model="form.categoryId">
              <option v-for="c in menu.data.value?.productCategories" :key="c.id" :value="c.id">
                {{ c.name }}
              </option>
            </select></label
          >
          <div class="pair">
            <label class="field"
              ><span>{{ t('menu.code') }}</span><input v-model="form.code" autocomplete="off"
            /></label>
            <label class="field"
              ><span>{{ t('menu.pieces') }}</span><input v-model="form.pieces" inputmode="numeric"
            /></label>
          </div>
        </section>
        <section v-if="product" class="card">
          <header>
            <h2>{{ t('menu.options') }}</h2>
            <button class="btn s" type="button" :disabled="readOnly" @click="group = 'new'">
              <Icon name="plus" />{{ t('menu.addShort') }}
            </button>
          </header>
          <p v-if="!product.choiceGroups.length" class="mute">{{ t('menu.noOptions') }}</p>
          <div class="rows">
            <button
              v-for="g in product.choiceGroups"
              :key="g.id"
              class="row"
              type="button"
              @click="group = g"
            >
              <span class="grow"
                ><b>{{ g.name }}</b><br /><span class="t14 mute">{{
                  g.choices
                    .map(
                      (c) =>
                        c.name + (parseCents(c.priceModifier) ? ` +${price(c.priceModifier)}` : ''),
                    )
                    .join(', ')
                }}</span></span
              >
              <Icon name="chevron-right" />
            </button>
          </div>
        </section>
      </div>
      <div class="col">
        <section class="card">
          <header><h2>{{ t('menu.photo') }}</h2></header>
          <img
            v-if="shown || product?.imageUpdatedAt"
            class="photo"
            :src="shown || productThumbnailUrl(restaurant?.images, product) || ''"
            alt=""
          />
          <label class="btn"
            ><Icon name="image" />{{ t('menu.choosePhoto')
            }}<input
              class="sr"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              :disabled="readOnly"
              @change="choose"
          /></label>
          <button
            v-if="file && !cleaned"
            class="btn"
            type="button"
            :disabled="cleaning"
            @click="clean"
          >
            {{ t(cleaning ? 'menu.cleaning' : 'menu.clean') }}
          </button>
        </section>
        <section class="card">
          <header><h2>{{ t('menu.vat.title') }}</h2></header>
          <div class="field">
            <Choice
              v-model="form.vat"
              :label="t('menu.vat.title')"
              :options="kinds"
              @update:model-value="touched = true"
            />
          </div>
          <p class="t14 mute">{{ t(`menu.vat.${form.vat}Help`) }}</p>
          <Switch
            v-if="product?.vatReviewNeeded"
            v-model="form.checked"
            :label="t('menu.vat.checked')"
            :note="t('menu.vat.review')"
          />
        </section>
        <section class="card">
          <header><h2>{{ t('menu.marks') }}</h2></header>
          <Switch
            v-for="flag in FLAGS"
            :key="flag"
            v-model="form[flag]"
            :label="t(`menu.flag.${flag}`)"
          />
        </section>
      </div>
      <div class="sticky-act whole">
        <button class="btn go big-target" :disabled="busy || invalid || readOnly">
          {{ t('save') }}
        </button>
      </div>
    </form>
  </template>

  <Sheet v-model="stopping" :title="t('menu.stopTitle', { name: product?.name })">
    <button class="btn go big-target" type="button" @click="stop('tomorrow')">
      {{ t('menu.untilTomorrow') }}
    </button>
    <button class="btn big-target" type="button" @click="stop('open')">
      {{ t('menu.untilBack') }}
    </button>
  </Sheet>
  <Sheet v-model="grouping" :title="t('menu.options')">
    <OptionGroup
      v-if="product && group"
      :product="product.id"
      :group="group === 'new' ? null : group"
      :order="product.choiceGroups.length"
      @done="
        group = null;
        query.reload()
      "
    />
  </Sheet>
</template>
