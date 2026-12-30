<script setup lang="ts">
import { computed, ref } from 'vue'
import { arrow, change, count, euros } from '@/lib/format'
import { t } from '@/lib/i18n'
import { askMenu, type Period, type SoldProduct } from '@/lib/numbers'
import { useExport } from '@/lib/export'
import { useQuery } from '@/lib/query'
import { slug } from '@/lib/session'
import Bar from '@/ui/Bar.vue'
import Choice from '@/ui/Choice.vue'
import State from '@/ui/State.vue'

const props = defineProps<{ period: Period }>()
const query = useQuery(
  () => `menunumbers:${slug.value}:${props.period.from}:${props.period.to}`,
  () => askMenu(props.period),
)
const m = computed(() => query.data.value)
const by = ref<'quantity' | 'salesCents'>('quantity')
const FIRST = 15
const all = ref(false)
const sorted = computed(() =>
  [...(m.value?.products ?? [])].sort((a, b) => b[by.value] - a[by.value]),
)
const most = computed(() => Math.max(1, sorted.value[0]?.[by.value] ?? 1))
const shown = computed(() => (all.value ? sorted.value : sorted.value.slice(0, FIRST)))
const moved = computed(() =>
  (m.value?.products ?? [])
    .filter((p) => p.evidence === 'CHANGED')
    .sort(
      (a, b) =>
        Math.abs(b.quantity - b.previousQuantity) - Math.abs(a.quantity - a.previousQuantity),
    )
    .slice(0, 8),
)
const was = (p: SoldProduct): string =>
  p.previousQuantity
    ? `${arrow(p.quantity, p.previousQuantity)} ${change(p.quantity, p.previousQuantity)}`
    : t('numbers.fresh')
useExport(
  'carte',
  () => props.period,
  () =>
    m.value && [
      [
        t('menu.code'),
        t('menu.name'),
        t('menu.category'),
        t('numbers.sold'),
        `${t('numbers.sales')} (€)`,
        t('numbers.before'),
      ],
      ...sorted.value.map((p) => [
        p.code,
        p.name,
        p.category,
        p.quantity,
        p.salesCents / 100,
        p.previousQuantity,
      ]),
    ],
)
</script>

<template>
  <State :query="query" />
  <template v-if="m">
    <p v-if="!m.products.length" class="card mute">{{ t('numbers.noSaleYet') }}</p>
    <div v-else class="two-col">
      <div class="col">
        <section class="card">
          <header><h2>{{ t('numbers.best') }}</h2></header>
          <Choice
            v-model="by"
            look="seg"
            :label="t('numbers.best')"
            :options="[
              { value: 'quantity', text: t('numbers.byNumber') },
              { value: 'salesCents', text: t('numbers.byMoney') },
            ]"
          />
          <div class="bars">
            <Bar
              v-for="p in shown"
              :key="p.productId"
              :name="p.name"
              :note="p.nameZh ?? undefined"
              :value="by === 'quantity' ? `${count(p.quantity)} ×` : euros(p.salesCents)"
              :extra="by === 'quantity' ? euros(p.salesCents) : `${count(p.quantity)} ×`"
              :share="(100 * p[by]) / most"
            />
          </div>
          <button v-if="sorted.length > FIRST" class="btn" type="button" @click="all = !all">
            {{ t(all ? 'less' : 'numbers.all', { count: sorted.length }) }}
          </button>
        </section>
      </div>
      <div class="col">
        <section class="card">
          <header><h2>{{ t('numbers.moved') }}</h2></header>
          <p class="t14 mute under-title">{{ t('numbers.movedHelp') }}</p>
          <p v-if="!moved.length" class="mute">{{ t('numbers.noMove') }}</p>
          <div class="rows">
            <div v-for="p in moved" :key="p.productId">
              <span class="grow"
                >{{ p.name }}<br /><span class="t14 mute num"
                  >{{ p.previousQuantity }} × → {{ p.quantity }} ×</span
                ></span
              ><b class="num">{{ was(p) }}</b>
            </div>
          </div>
        </section>
        <section class="card">
          <header>
            <h2>{{ t('numbers.unsold') }}</h2>
            <span class="num mute">{{ m.unsold.length }}</span>
          </header>
          <p v-if="!m.unsold.length" class="mute">{{ t('numbers.allSold') }}</p>
          <div class="rows scroll">
            <RouterLink
              v-for="p in m.unsold"
              :key="p.productId"
              :to="`/r/${slug}/menu/${p.productId}`"
              ><span class="grow"
                ><span v-if="p.code" class="num mute">{{ p.code }}&nbsp;</span>{{ p.name }}</span
              ></RouterLink
            >
          </div>
        </section>
        <section v-if="m.options.length" class="card">
          <header><h2>{{ t('numbers.options') }}</h2></header>
          <div class="rows">
            <div v-for="o in m.options.slice(0, 10)" :key="o.choiceId">
              <span class="grow"
                >{{ o.name }}<br /><span class="t14 mute">{{ o.product }}</span></span
              ><span class="num">{{ count(o.quantity) }} ×</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  </template>
</template>
