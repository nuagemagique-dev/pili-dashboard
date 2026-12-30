<script setup lang="ts">
import { computed } from 'vue'
import { cents, count, plain } from '@/lib/format'
import { t } from '@/lib/i18n'
import { askAccounting, type Period } from '@/lib/numbers'
import { useExport } from '@/lib/export'
import { useQuery } from '@/lib/query'
import { slug } from '@/lib/session'
import State from '@/ui/State.vue'

const props = defineProps<{ period: Period }>()
const query = useQuery(
  () => `accounting:${slug.value}:${props.period.from}:${props.period.to}`,
  () => askAccounting(props.period),
)
const a = computed(() => query.data.value)
const sum = (field: 'taxableCents' | 'vatCents' | 'totalCents'): number =>
  (a.value?.vat ?? []).reduce((n, v) => n + v[field], 0)
const rate = (value: string): string => `${count(Number(value), 2)} %`
const payment = (key: string): string => t(`numbers.pay.${key === 'ONLINE' ? 'online' : 'cash'}`)
const lines = computed(() =>
  a.value
    ? ([
        ['numbers.pickupDiscount', a.value.pickupDiscountCents],
        ['numbers.couponDiscount', a.value.couponDiscountCents],
        ['orders.deliveryFeeLabel', a.value.deliveryFeeCents],
        ['orders.transactionFeeLabel', a.value.transactionFeeCents],
        ['numbers.refunded', a.value.refundedCents],
      ] as const)
    : [],
)
useExport(
  'comptable',
  () => props.period,
  () =>
    a.value && [
      [
        t('numbers.vatRate'),
        `${t('numbers.taxable')} (€)`,
        `${t('numbers.vat')} (€)`,
        `${t('orders.total')} (€)`,
      ],
      ...a.value.vat.map((v) => [
        rate(v.rate),
        v.taxableCents / 100,
        v.vatCents / 100,
        v.totalCents / 100,
      ]),
      [
        t('orders.total'),
        sum('taxableCents') / 100,
        sum('vatCents') / 100,
        sum('totalCents') / 100,
      ],
      [],
      ...a.value.payments.map((p) => [payment(p.key), p.salesCents / 100, p.orders]),
      ...lines.value.map(([key, value]) => [t(key), value / 100]),
      [],
      [t('coupons.code'), t('numbers.orders'), `${t('orders.discount')} (€)`, t('numbers.newOnes')],
      ...a.value.coupons.map((c) => [c.code, c.orders, c.discountCents / 100, c.newCustomers]),
    ],
)
</script>

<template>
  <State :query="query" />
  <template v-if="a">
    <p class="t14 mute">{{ t('numbers.accountingHelp') }}</p>
    <section class="card">
      <header><h2>{{ t('numbers.vatTitle') }}</h2></header>
      <div class="tablewrap" tabindex="0">
        <table>
          <thead>
            <tr>
              <th>{{ t('numbers.vatRate') }}</th>
              <th class="r">{{ t('numbers.taxable') }}</th>
              <th class="r">{{ t('numbers.vat') }}</th>
              <th class="r">{{ t('orders.total') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="v in a.vat" :key="v.rate">
              <td class="num">{{ rate(v.rate) }}</td>
              <td class="r num">{{ plain(v.taxableCents) }}</td>
              <td class="r num">{{ plain(v.vatCents) }}</td>
              <td class="r num">{{ plain(v.totalCents) }}</td>
            </tr>
            <tr class="strong">
              <td>{{ t('orders.total') }} €</td>
              <td class="r num">{{ plain(sum('taxableCents')) }}</td>
              <td class="r num">{{ plain(sum('vatCents')) }}</td>
              <td class="r num">{{ plain(sum('totalCents')) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <div class="two-col">
      <section class="card">
        <header><h2>{{ t('numbers.moneyIn') }}</h2></header>
        <div class="rows">
          <div v-for="p in a.payments" :key="p.key">
            <span class="grow"
              >{{ payment(p.key) }}<br /><span class="t14 mute">{{
                t('home.orders', { count: p.orders })
              }}</span></span
            ><span class="num">{{ cents(p.salesCents) }}</span>
          </div>
          <div v-for="[key, value] in lines" :key="key" class="mute">
            <span class="grow">{{ t(key) }}</span><span class="num">{{ cents(value) }}</span>
          </div>
        </div>
      </section>
      <section class="card">
        <header><h2>{{ t('coupons.title') }}</h2></header>
        <p v-if="!a.coupons.length" class="mute">{{ t('numbers.noCoupon') }}</p>
        <div class="rows">
          <div v-for="c in a.coupons" :key="c.code">
            <span class="grow"
              ><b class="num">{{ c.code }}</b><br /><span class="t14 mute"
                >{{ t('home.orders', { count: c.orders }) }} ·
                {{ t('numbers.newWord', { count: c.newCustomers }) }}</span
              ></span
            ><span class="num">−{{ cents(c.discountCents) }}</span>
          </div>
        </div>
      </section>
    </div>
  </template>
</template>
