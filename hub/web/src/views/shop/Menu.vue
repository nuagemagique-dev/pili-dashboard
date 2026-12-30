<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { productThumbnailUrl } from '~/utils/productImage'
import { moment, price } from '@/lib/format'
import { t } from '@/lib/i18n'
import {
  chineseName,
  matches,
  putBack,
  stateOf,
  stopSelling,
  useMenu,
  type MenuProduct,
  type SaleState,
} from '@/lib/menu'
import { readOnly, restaurant, slug } from '@/lib/session'
import Categories from '@/ui/Categories.vue'
import Choice from '@/ui/Choice.vue'
import Icon from '@/ui/Icon.vue'
import PriceForm from '@/ui/PriceForm.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'

/** Everything sold, in the order of the menu: find a product, say it is sold out, change its price. */
const route = useRoute()
const menu = useMenu()
const search = ref('')
const only = ref<'all' | SaleState>(route.query.show === 'soldOut' ? 'soldOut' : 'all')
const products = computed(() => menu.data.value?.products ?? [])
const filters = computed(() => [
  { value: 'all' as const, text: t('menu.all'), count: products.value.length },
  ...(['soldOut', 'hidden'] as const).map((state) => ({
    value: state,
    text: t(`menu.${state}Many`),
    count: products.value.filter((p) => stateOf(p) === state).length,
  })),
])
const groups = computed(() =>
  (menu.data.value?.productCategories ?? [])
    .map((c) => ({
      ...c,
      products: products.value.filter(
        (p) =>
          p.category.id === c.id &&
          (only.value === 'all' || stateOf(p) === only.value) &&
          matches(p, search.value),
      ),
    }))
    .filter((c) => c.products.length),
)
const broken = ref(new Set<string>())
const photo = (p: MenuProduct): string | null =>
  p.imageUpdatedAt && !broken.value.has(p.id)
    ? productThumbnailUrl(restaurant.value?.images, p)
    : null
const noPhoto = (id: string): void => {
  broken.value = new Set(broken.value).add(id)
}

const stopping = ref<MenuProduct | null>(null)
const pricing = ref<MenuProduct | null>(null)
const stopOpen = computed({
  get: () => stopping.value !== null,
  set: () => {
    stopping.value = null
  },
})
const priceOpen = computed({
  get: () => pricing.value !== null,
  set: () => {
    pricing.value = null
  },
})
const sorting = ref(false)
const stop = async (until: 'tomorrow' | 'open'): Promise<void> => {
  if (stopping.value && (await stopSelling(stopping.value, until, menu.reload)))
    stopping.value = null
}
</script>

<template>
  <div class="head">
    <h1>{{ t('nav.menu') }}</h1>
    <button class="btn" type="button" @click="sorting = true">{{ t('menu.categories') }}</button>
    <RouterLink class="btn go" :to="`/r/${slug}/menu/new`"
      ><Icon name="plus" />{{ t('menu.add') }}</RouterLink
    >
  </div>
  <label class="find"
    ><Icon name="search" /><input
      v-model="search"
      type="search"
      :placeholder="t('menu.search')"
      :aria-label="t('menu.search')"
      :autofocus="route.query.do !== undefined"
  /></label>
  <Choice v-model="only" :label="t('menu.show')" :options="filters" />
  <p v-if="route.query.do && !search" class="mute">
    {{ t(route.query.do === 'price' ? 'menu.findPrice' : 'menu.findOut') }}
  </p>
  <State :query="menu" />
  <p v-if="menu.data.value && !groups.length" class="card mute">{{ t('nothingFound') }}</p>
  <section v-for="c in groups" :key="c.id" class="card flush">
    <header>
      <h2>{{ c.name }}</h2>
      <span v-if="!c.isVisible" class="chip"><Icon name="eye-off" />{{ t('menu.hidden') }}</span
      ><span class="num mute">{{ c.products.length }}</span>
    </header>
    <div>
      <div v-for="p in c.products" :key="p.id" class="prod-row">
        <img
          v-if="photo(p)"
          :src="photo(p) ?? ''"
          alt=""
          loading="lazy"
          width="48"
          height="48"
          @error="noPhoto(p.id)"
        />
        <span v-else class="noimg"><Icon name="image" /></span>
        <RouterLink :to="`/r/${slug}/menu/${p.id}`">
          <b><span v-if="p.code" class="num mute">{{ p.code }}&nbsp;</span>{{ p.name }}</b>
          <span v-if="chineseName(p)" class="zh mute t14"><br />{{ chineseName(p) }}</span>
          <span v-if="stateOf(p) === 'soldOut'" class="t14 mute"
            ><br /><span class="dot wait inline" />
            {{
              p.soldOutUntil
                ? t('menu.outUntil', { time: moment(p.soldOutUntil) })
                : t('menu.outOpen')
            }}</span
          >
          <span v-else-if="stateOf(p) === 'hidden'" class="t14 mute"
            ><br />{{ t('menu.hidden') }}</span
          >
        </RouterLink>
        <span class="num strong right">{{ price(p.price) }}</span>
        <span class="acts2">
          <button
            class="btn s"
            type="button"
            :disabled="readOnly"
            :aria-label="`${t('menu.price')}, ${p.name}`"
            @click="pricing = p"
          >
            {{ t('menu.price') }}
          </button>
          <button
            v-if="p.isAvailable"
            class="btn s"
            type="button"
            :disabled="readOnly"
            :aria-label="`${t('menu.out')}, ${p.name}`"
            @click="stopping = p"
          >
            {{ t('menu.out') }}
          </button>
          <button
            v-else
            class="btn s"
            type="button"
            :disabled="readOnly"
            :aria-label="`${t('menu.putBack')}, ${p.name}`"
            @click="putBack(p, menu.reload)"
          >
            {{ t('menu.putBack') }}
          </button>
        </span>
      </div>
    </div>
  </section>

  <Sheet v-model="stopOpen" :title="t('menu.stopTitle', { name: stopping?.name })">
    <button class="btn go big-target" type="button" @click="stop('tomorrow')">
      {{ t('menu.untilTomorrow') }}
    </button>
    <button class="btn big-target" type="button" @click="stop('open')">
      {{ t('menu.untilBack') }}
    </button>
    <p class="t14 mute">{{ t('menu.stopHelp') }}</p>
  </Sheet>
  <Sheet v-model="priceOpen" :title="pricing?.name ?? ''"
    ><PriceForm v-if="pricing" :product="pricing" :reload="menu.reload" @done="pricing = null"
  /></Sheet>
  <Sheet v-model="sorting" :title="t('menu.categories')"
    ><Categories :categories="menu.data.value?.productCategories ?? []" @changed="menu.reload"
  /></Sheet>
</template>
