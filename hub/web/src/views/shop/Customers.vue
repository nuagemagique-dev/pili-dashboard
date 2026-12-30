<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CustomerStats, OrderStatus } from '~/types'
import { toCents } from '~/utils/money'
import { ago, count, dayFull, moment, price } from '@/lib/format'
import { gql } from '@/lib/gql'
import { t } from '@/lib/i18n'
import { csv, saveFile } from '@/lib/numbers'
import { useQuery } from '@/lib/query'
import { now, readOnly, slug } from '@/lib/session'
import { attempt } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'

/** Who orders online: find somebody, see what they order. */
const FIELDS =
  'userId firstName lastName email phoneNumber totalOrders totalAmount averageOrderAmount firstOrderDate lastOrderDate'
const query = useQuery(
  () => `customers:${slug.value}`,
  async () =>
    (
      await gql<{ customerStats: { customers: CustomerStats[] } }>(
        /* GraphQL */ `query { customerStats { customers { ${FIELDS} } } }`,
      )
    ).customerStats.customers,
)
const search = ref('')
const by = ref<'last' | 'orders' | 'total'>('last')
const SORTS = {
  last: (c: CustomerStats) => new Date(c.lastOrderDate).getTime(),
  orders: (c: CustomerStats) => c.totalOrders,
  total: (c: CustomerStats) => toCents(c.totalAmount),
}
const nameOf = (c: CustomerStats): string => `${c.firstName} ${c.lastName}`.trim() || c.email
const flat = (text: string): string => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()
const digits = (text: string): string => text.replaceAll(/\D/gu, '')
const found = computed(() => {
  const wanted = flat(search.value.trim())
  const phone = digits(wanted).replace(/^0/u, '')
  const value = SORTS[by.value]
  return (query.data.value ?? [])
    .filter(
      (c) =>
        flat(`${nameOf(c)} ${c.email}`).includes(wanted) ||
        (phone.length > 2 && digits(c.phoneNumber ?? '').includes(phone)),
    )
    .sort((a, b) => value(b) - value(a))
})
const PAGE = 50
const shown = ref(PAGE)

interface Past {
  id: string
  createdAt: string
  status: OrderStatus
  totalPrice: string
}
const open = ref<CustomerStats | null>(null)
const opened = computed({
  get: () => open.value !== null,
  set: () => {
    open.value = null
  },
})
const orders = ref<Past[] | null>(null)
const show = async (c: CustomerStats): Promise<void> => {
  open.value = c
  orders.value = null
  await attempt(async () => {
    const answer = await gql<{ customerOrders: Past[] }>(
      /* GraphQL */ 'query ($id: ID!) { customerOrders(userId: $id, first: 20) { id createdAt status totalPrice } }',
      { id: c.userId },
    )
    if (open.value === c) orders.value = answer.customerOrders
  })
}
const save = (): void =>
  saveFile(
    `${slug.value}-clients.csv`,
    csv([
      [
        t('people.name'),
        t('signin.address'),
        t('customers.phone'),
        t('numbers.orders'),
        `${t('orders.total')} (€)`,
        t('customers.first'),
        t('customers.last'),
      ],
      ...found.value.map((c) => [
        nameOf(c),
        c.email,
        c.phoneNumber,
        c.totalOrders,
        toCents(c.totalAmount) / 100,
        c.firstOrderDate.slice(0, 10),
        c.lastOrderDate.slice(0, 10),
      ]),
    ]),
  )
</script>

<template>
  <div class="head">
    <h1>{{ t('nav.customers') }}</h1>
    <button class="btn" type="button" :disabled="!found.length || readOnly" @click="save">
      <Icon name="download" />{{ t('numbers.export') }}
    </button>
    <RouterLink class="btn" :to="`/r/${slug}/coupons`"
      ><Icon name="ticket" />{{ t('coupons.title') }}</RouterLink
    >
  </div>
  <label class="find"
    ><Icon name="search" /><input
      v-model="search"
      type="search"
      :placeholder="t('customers.search')"
      :aria-label="t('customers.search')"
  /></label>
  <label class="field"
    ><span>{{ t('customers.sort') }}</span>
    <select v-model="by">
      <option v-for="(_, key) in SORTS" :key="key" :value="key">
        {{ t(`customers.by.${key}`) }}
      </option>
    </select></label
  >
  <State :query="query" />
  <section v-if="query.data.value" class="card flush">
    <p class="t14 mute">{{ t('customers.count', { count: count(found.length) }, found.length) }}</p>
    <div class="rows">
      <button
        v-for="c in found.slice(0, shown)"
        :key="c.userId"
        class="row"
        type="button"
        @click="show(c)"
      >
        <span class="grow"
          ><b>{{ nameOf(c) }}</b><br /><span class="t14 mute"
            >{{ t('home.orders', { count: c.totalOrders }) }} ·
            {{ ago(c.lastOrderDate, now) }}</span
          ></span
        >
        <span class="num">{{ price(c.totalAmount) }}</span><Icon name="chevron-right" />
      </button>
    </div>
    <button v-if="found.length > shown" class="btn" type="button" @click="shown += PAGE">
      {{ t('more') }}
    </button>
  </section>

  <Sheet v-model="opened" :title="open ? nameOf(open) : ''">
    <template v-if="open">
      <p class="mute">
        {{ open.email
        }}<template v-if="open.phoneNumber"
          ><br /><span class="num">{{ open.phoneNumber }}</span></template
        ><br />{{ t('customers.since', { day: dayFull(open.firstOrderDate) }) }}
      </p>
      <a
        v-if="open.phoneNumber"
        class="btn"
        :href="`tel:${open.phoneNumber.replaceAll(/[^+\d]/gu, '')}`"
        ><Icon name="phone" />{{ t('orders.call') }}</a
      >
      <div class="sum">
        <div>
          <span>{{ t('numbers.orders') }}</span
          ><span class="num">{{ count(open.totalOrders) }}</span>
        </div>
        <div>
          <span>{{ t('orders.total') }}</span><span class="num">{{ price(open.totalAmount) }}</span>
        </div>
        <div>
          <span>{{ t('numbers.basketTitle') }}</span
          ><span class="num">{{ price(open.averageOrderAmount) }}</span>
        </div>
      </div>
      <div class="rows">
        <RouterLink v-for="o in orders ?? []" :key="o.id" :to="`/r/${slug}/orders/${o.id}`">
          <span class="grow"
            >{{ moment(o.createdAt) }}<br /><span class="t14 mute">{{
              t(`orders.status.${o.status.toLowerCase()}`)
            }}</span></span
          ><span class="num">{{ price(o.totalPrice) }}</span>
        </RouterLink>
      </div>
    </template>
  </Sheet>
</template>
