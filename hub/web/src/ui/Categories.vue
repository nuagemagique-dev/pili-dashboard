<script setup lang="ts">
import { reactive, ref } from 'vue'
import { gql } from '@/lib/gql'
import { LANGS, LANG_NAMES, t, type Lang } from '@/lib/i18n'
import type { MenuCategory } from '@/lib/menu'
import { readOnly } from '@/lib/session'
import { attempt } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'
import Switch from '@/ui/Switch.vue'

/** The parts of the menu: their order, their names, and which ones customers see. */
const props = defineProps<{ categories: MenuCategory[] }>()
const emit = defineEmits<{ changed: [] }>()
const editing = ref<MenuCategory | 'new' | null>(null)
const names = reactive<Record<Lang, string>>({ fr: '', nl: '', en: '', zh: '' })
const visible = ref(true)

const edit = (category: MenuCategory | 'new'): void => {
  editing.value = category
  for (const l of LANGS) {
    names[l] =
      category === 'new' ? '' : (category.translations.find((x) => x.language === l)?.name ?? '')
  }
  visible.value = category === 'new' || category.isVisible
}
const save = async (): Promise<void> => {
  const category = editing.value
  const translations = LANGS.flatMap((l) =>
    names[l].trim() ? [{ language: l, name: names[l].trim() }] : [],
  )
  const done = await attempt(async () => {
    if (category === 'new') {
      await gql(
        /* GraphQL */ 'mutation ($t: [TranslationInput!]!, $v: Boolean!) { createProductCategory(translations: $t, isVisible: $v) { id } }',
        { t: translations, v: visible.value },
      )
    } else if (category) {
      await gql(
        /* GraphQL */ 'mutation ($id: ID!, $t: [TranslationInput!]!) { updateProductCategory(id: $id, translations: $t) { id } }',
        { id: category.id, t: translations },
      )
      if (visible.value !== category.isVisible) {
        await gql(
          /* GraphQL */ 'mutation ($id: ID!, $v: Boolean!) { setProductCategoryVisibility(id: $id, isVisible: $v) { id } }',
          { id: category.id, v: visible.value },
        )
      }
    }
  }, t('saved'))
  if (!done) return
  editing.value = null
  emit('changed')
}
const move = async (at: number, by: number): Promise<void> => {
  const ids = props.categories.map((c) => c.id)
  const [id] = ids.splice(at, 1)
  if (id === undefined) return
  ids.splice(at + by, 0, id)
  if (
    await attempt(() =>
      gql(/* GraphQL */ 'mutation ($ids: [ID!]!) { orderProductCategories(ids: $ids) { id } }', {
        ids,
      }),
    )
  )
    emit('changed')
}
</script>

<template>
  <form v-if="editing" class="stack" @submit.prevent="save">
    <label v-for="l in LANGS" :key="l" class="field"
      ><span>{{ LANG_NAMES[l] }}</span><input v-model="names[l]" :lang="l" maxlength="120"
    /></label>
    <Switch v-model="visible" :label="t('menu.shownOnline')" />
    <button class="btn go" :disabled="readOnly || !names.fr.trim()">{{ t('save') }}</button>
    <button class="btn" type="button" @click="editing = null">{{ t('back') }}</button>
  </form>
  <template v-else>
    <div class="rows">
      <div v-for="(c, i) in categories" :key="c.id">
        <button class="grow btn quiet cat" type="button" @click="edit(c)">
          {{ c.name }}<Icon v-if="!c.isVisible" name="eye-off" />
        </button>
        <span class="moves">
          <button
            class="tbtn"
            type="button"
            :disabled="readOnly || i === 0"
            :aria-label="t('menu.moveUp', { name: c.name })"
            @click="move(i, -1)"
          >
            <Icon name="arrow-up" />
          </button>
          <button
            class="tbtn"
            type="button"
            :disabled="readOnly || i === categories.length - 1"
            :aria-label="t('menu.moveDown', { name: c.name })"
            @click="move(i, 1)"
          >
            <Icon name="arrow-down" />
          </button>
        </span>
      </div>
    </div>
    <button class="btn" type="button" :disabled="readOnly" @click="edit('new')">
      <Icon name="plus" />{{ t('menu.addCategory') }}
    </button>
  </template>
</template>
