<script setup lang="ts">
import { reactive, ref } from 'vue'
import type { ChoiceTranslation, ProductChoiceGroup } from '~/types'
import { parseCents } from '~/utils/money'
import { plain } from '@/lib/format'
import { gql } from '@/lib/gql'
import { LANGS, LANG_NAMES, t, type Lang } from '@/lib/i18n'
import { readOnly } from '@/lib/session'
import { attempt } from '@/lib/toast'
import Choice from '@/ui/Choice.vue'
import Icon from '@/ui/Icon.vue'

/** One question asked with a product ("Which rice?") and its answers. */
const props = defineProps<{ product: string; group: ProductChoiceGroup | null; order: number }>()
const emit = defineEmits<{ done: [] }>()

type Names = Record<Lang, string>
interface Answer {
  id: string | null
  names: Names
  more: string
  available: boolean
}
const namesOf = (texts: ChoiceTranslation[] = []): Names => {
  const of = (l: Lang): string => texts.find((x) => x.locale === l)?.name ?? ''
  return { fr: of('fr'), nl: of('nl'), en: of('en'), zh: of('zh') }
}
const spoken = ref<Lang>('fr')
const form = reactive({
  id: props.group?.id ?? null,
  names: namesOf(props.group?.translations),
  min: props.group?.minSelections ?? 1,
  max: props.group?.maxSelections ?? 1,
  answers: (props.group?.choices ?? []).map((c): Answer => ({
    id: c.id,
    names: namesOf(c.translations),
    more: plain(parseCents(c.priceModifier) ?? 0),
    available: c.isAvailable !== false,
  })),
})
const add = (): void => {
  form.answers.push({ id: null, names: namesOf(), more: plain(0), available: true })
}
if (props.group === null) {
  add()
  add()
}
const gone: string[] = []
const drop = (i: number): void => {
  const [answer] = form.answers.splice(i, 1)
  if (answer?.id) gone.push(answer.id)
}
const texts = (names: Names): ChoiceTranslation[] =>
  LANGS.flatMap((locale) => (names[locale].trim() ? [{ locale, name: names[locale].trim() }] : []))
const valid = (): boolean =>
  form.names.fr.trim() !== '' &&
  form.answers.length > 0 &&
  form.min >= 0 &&
  form.max >= Math.max(1, form.min) &&
  form.answers.every((a) => a.names.fr.trim() !== '' && parseCents(a.more) !== null)

const busy = ref(false)
/** Each part keeps the id it gets, so a second try after a failure goes on instead of doubling. */
const save = async (): Promise<void> => {
  busy.value = true
  const done = await attempt(async () => {
    const group = {
      minSelections: form.min,
      maxSelections: form.max,
      sortOrder: props.group?.sortOrder ?? props.order,
      translations: texts(form.names),
    }
    if (form.id === null) {
      const made = await gql<{ createProductChoiceGroup: { id: string } }>(
        /* GraphQL */ 'mutation ($input: CreateProductChoiceGroupInput!) { createProductChoiceGroup(input: $input) { id } }',
        { input: { ...group, productId: props.product } },
      )
      form.id = made.createProductChoiceGroup.id
    } else {
      await gql(
        /* GraphQL */ 'mutation ($id: ID!, $input: UpdateProductChoiceGroupInput!) { updateProductChoiceGroup(id: $id, input: $input) { id } }',
        { id: form.id, input: group },
      )
    }
    for (const [sortOrder, answer] of form.answers.entries()) {
      const input = {
        priceModifier: ((parseCents(answer.more) ?? 0) / 100).toFixed(2),
        sortOrder,
        translations: texts(answer.names),
      }
      if (answer.id === null) {
        const made = await gql<{ createProductChoice: { id: string } }>(
          /* GraphQL */ 'mutation ($input: CreateProductChoiceInput!) { createProductChoice(input: $input) { id } }',
          { input: { ...input, productId: props.product, choiceGroupId: form.id } },
        )
        answer.id = made.createProductChoice.id
      }
      await gql(
        /* GraphQL */ 'mutation ($id: ID!, $input: UpdateProductChoiceInput!) { updateProductChoice(id: $id, input: $input) { id } }',
        { id: answer.id, input: { ...input, isAvailable: answer.available } },
      )
    }
    while (gone.length) {
      await gql(/* GraphQL */ 'mutation ($id: ID!) { deleteProductChoice(id: $id) }', {
        id: gone[0],
      })
      gone.shift()
    }
  }, t('saved'))
  busy.value = false
  if (done) emit('done')
}
const sure = ref(false)
const remove = async (): Promise<void> => {
  if (!sure.value) {
    sure.value = true
    return
  }
  if (
    await attempt(
      () =>
        gql(/* GraphQL */ 'mutation ($id: ID!) { deleteProductChoiceGroup(id: $id) }', {
          id: form.id,
        }),
      t('menu.optionsRemoved'),
    )
  )
    emit('done')
}
</script>

<template>
  <form class="stack" @submit.prevent="save">
    <Choice
      v-model="spoken"
      :label="t('account.language')"
      :options="LANGS.map((l) => ({ value: l, text: LANG_NAMES[l] }))"
    />
    <label class="field"
      ><span>{{ t('menu.question') }}</span
      ><input
        v-model="form.names[spoken]"
        :lang="spoken"
        :placeholder="spoken === 'fr' ? '' : form.names.fr"
    /></label>
    <div class="pair">
      <label class="field"
        ><span>{{ t('menu.atLeast') }}</span
        ><input v-model.number="form.min" type="number" min="0" inputmode="numeric"
      /></label>
      <label class="field"
        ><span>{{ t('menu.atMost') }}</span
        ><input v-model.number="form.max" type="number" min="1" inputmode="numeric"
      /></label>
    </div>
    <fieldset class="bare stack">
      <legend class="strong">{{ t('menu.answers') }}</legend>
      <div v-for="(a, i) in form.answers" :key="i" class="answer">
        <input
          v-model="a.names[spoken]"
          :lang="spoken"
          :placeholder="spoken === 'fr' ? '' : a.names.fr"
          :aria-label="t('menu.answer', { n: i + 1 })"
        />
        <input
          v-model="a.more"
          class="num right"
          inputmode="decimal"
          :aria-label="t('menu.moreEuro')"
        />
        <button class="tbtn" type="button" :aria-label="t('remove')" @click="drop(i)">
          <Icon name="x" />
        </button>
        <label class="switch"
          ><span class="grow t14">{{ t('menu.onSale') }}</span
          ><input v-model="a.available" type="checkbox" role="switch" /><i aria-hidden="true"
        /></label>
      </div>
    </fieldset>
    <button class="btn" type="button" @click="add">
      <Icon name="plus" />{{ t('menu.addAnswer') }}
    </button>
    <button class="btn go" :disabled="busy || readOnly || !valid()">{{ t('save') }}</button>
    <button v-if="group" class="btn bad" type="button" :disabled="busy || readOnly" @click="remove">
      {{ t(sure ? 'menu.removeSure' : 'menu.removeOptions') }}
    </button>
  </form>
</template>
