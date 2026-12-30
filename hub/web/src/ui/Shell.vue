<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call } from '@/lib/http'
import { clock } from '@/lib/format'
import { t } from '@/lib/i18n'
import { connected } from '@/lib/live'
import { loadMe, me, readOnly, restaurant, slug } from '@/lib/session'
import { attempt } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'
import type { IconName } from '@/ui/icons'
import Logo from '@/ui/Logo.vue'
import Sheet from '@/ui/Sheet.vue'
import ShopStatus from '@/ui/ShopStatus.vue'
import { waiting } from '@/lib/alarm'

const route = useRoute()
const router = useRouter()
const choosing = ref(false)

type Link = { to: string; text: string; icon: IconName; names: string[]; end?: boolean }
const PILI: Link[] = [
  { to: '/pili', text: 'nav.restaurants', icon: 'store', names: ['pili'] },
  { to: '/pili/people', text: 'nav.people', icon: 'users', names: ['people'] },
  { to: '/pili/journal', text: 'nav.journal', icon: 'scroll-text', names: ['journal'] },
]
const shop = computed((): Link[] => {
  const at = `/r/${slug.value}`
  return [
    { to: at, text: 'nav.home', icon: 'house', names: ['home'] },
    { to: `${at}/orders`, text: 'nav.orders', icon: 'shopping-bag', names: ['orders', 'order'] },
    { to: `${at}/menu`, text: 'nav.menu', icon: 'utensils', names: ['menu', 'product'] },
    { to: `${at}/numbers`, text: 'nav.numbers', icon: 'chart-column', names: ['numbers'] },
    {
      to: `${at}/customers`,
      text: 'nav.customers',
      icon: 'users',
      names: ['customers', 'coupons'],
    },
    {
      to: `${at}/settings`,
      text: 'nav.settings',
      icon: 'settings',
      names: ['settings', 'hours', 'days', 'terminals'],
      end: true,
    },
  ]
})
const links = computed(() => (slug.value ? shop.value : me.value?.super ? PILI : []))
const tabs = computed((): Link[] => {
  if (!slug.value) return links.value
  const more = shop.value.slice(4).flatMap((link) => link.names)
  return [
    ...shop.value.slice(0, 4),
    { to: `/r/${slug.value}/more`, text: 'nav.more', icon: 'ellipsis', names: ['more', ...more] },
  ]
})
const here = (link: Link): 'page' | undefined =>
  link.names.includes(String(route.name)) ? 'page' : undefined

const title = computed(() => links.value.find((link) => here(link))?.text)
watchEffect(() => {
  const parts = [restaurant.value?.name ?? 'Pili', title.value ? t(title.value) : '']
  document.title = `${waiting.value ? `(${waiting.value}) ` : ''}${parts.filter(Boolean).join(' · ')}`
})

const edit = (): Promise<boolean> =>
  attempt(async () => {
    await call('PUT', `/api/edit/${slug.value}`)
    await loadMe()
  })
const leave = async (): Promise<void> => {
  await attempt(async () => {
    if (me.value?.edit) await call('DELETE', '/api/edit')
    await loadMe()
  })
  await router.push('/pili')
}
</script>

<template>
  <a class="skip" href="#page">{{ t('skip') }}</a>
  <div v-if="slug && me?.super" class="band">
    <span
      >{{ restaurant?.name }} ·
      {{
        readOnly ? t('band.readOnly') : t('band.editing', { time: clock(me.editUntil * 1000) })
      }}</span
    >
    <span class="b">
      <button v-if="readOnly" type="button" @click="edit">{{ t('edit') }}</button>
      <button type="button" @click="leave">{{ t('band.leave') }}</button>
    </span>
  </div>
  <div v-if="slug && !connected" class="band soft" role="status">{{ t('band.down') }}</div>
  <div class="app" :class="{ piled: slug && me?.super }">
    <nav class="side" :aria-label="t('nav.label')">
      <div>
        <Logo />
        <RouterLink
          v-for="link in links"
          :key="link.to"
          :to="link.to"
          :class="{ end: link.end }"
          :aria-current="here(link)"
        >
          <Icon :name="link.icon" />{{ t(link.text) }}
          <span v-if="link.names[0] === 'orders' && waiting" class="count-badge num">{{
            waiting
          }}</span>
        </RouterLink>
        <RouterLink
          v-if="!slug"
          to="/account"
          class="end"
          :aria-current="route.name === 'account' ? 'page' : undefined"
        >
          <Icon name="settings" />{{ t('nav.account') }}
        </RouterLink>
      </div>
    </nav>
    <div class="main">
      <div class="top">
        <button
          v-if="restaurant && (me?.restaurants.length ?? 0) > 1"
          class="who"
          type="button"
          aria-haspopup="dialog"
          @click="choosing = true"
        >
          <span>{{ restaurant.name }}</span><Icon name="chevron-down" />
        </button>
        <span v-else class="who"><span>{{ restaurant?.name ?? 'Pili' }}</span></span>
        <ShopStatus v-if="slug" :key="slug" />
        <RouterLink v-else class="pill" to="/account"
          ><Icon name="settings" />{{ t('nav.account') }}</RouterLink
        >
      </div>
      <div class="printhead"><b>{{ restaurant?.name }}</b><span>app.getpili.be</span></div>
      <main id="page" class="page"><slot /></main>
    </div>
  </div>
  <nav class="tabs" :aria-label="t('nav.label')">
    <RouterLink v-for="link in tabs" :key="link.to" :to="link.to" :aria-current="here(link)">
      <span
        ><Icon :name="link.icon" />
        <b v-if="link.names[0] === 'orders' && waiting" class="count-badge num">{{
          waiting
        }}</b></span
      >{{ t(link.text) }}
    </RouterLink>
  </nav>
  <Sheet v-model="choosing" :title="t('yourRestaurants')">
    <div class="rows">
      <RouterLink
        v-for="r in me?.restaurants"
        :key="r.slug"
        class="row"
        :to="`/r/${r.slug}`"
        @click="choosing = false"
      >
        <b class="grow">{{ r.name }}</b><Icon v-if="r.slug === slug" name="check" />
      </RouterLink>
    </div>
  </Sheet>
</template>
