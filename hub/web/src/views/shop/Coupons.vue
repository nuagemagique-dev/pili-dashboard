<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { Coupon } from '~/types'
import {
  buildCouponInput,
  couponToForm,
  defaultCouponForm,
  discountLabel,
  statusMeta,
  validateCouponForm,
} from '~/utils/coupons'
import { gqlErrorCodes } from '~/utils/orders'
import { moment, price } from '@/lib/format'
import { gql } from '@/lib/gql'
import { t } from '@/lib/i18n'
import { useQuery } from '@/lib/query'
import { readOnly, slug } from '@/lib/session'
import { reason, say } from '@/lib/toast'
import Choice from '@/ui/Choice.vue'
import Icon from '@/ui/Icon.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'
import Switch from '@/ui/Switch.vue'

const query = useQuery(
  () => `coupons:${slug.value}`,
  async () =>
    (
      await gql<{ coupons: Coupon[] }>(
        /* GraphQL */ 'query { coupons { id code discountType discountValue minOrderAmount maxUses maxUsesPerUser usedCount isActive appOnly status validFrom validUntil createdAt } }',
      )
    ).coupons,
)
const ended = (c: Coupon): boolean => ['EXPIRED', 'EXHAUSTED', 'INACTIVE'].includes(c.status)
const which = ref<'live' | 'ended'>('live')
const search = ref('')
const shown = computed(() =>
  (query.data.value ?? []).filter(
    (c) =>
      ended(c) === (which.value === 'ended') &&
      c.code.toLowerCase().includes(search.value.trim().toLowerCase()),
  ),
)
const number = (kind: 'live' | 'ended'): number =>
  (query.data.value ?? []).filter((c) => ended(c) === (kind === 'ended')).length
const PAGE = 50
const limit = ref(PAGE)

const open = ref(false)
const current = ref<Coupon | null>(null)
const form = reactive(defaultCouponForm())
const problem = ref('')
const busy = ref(false)
const edit = (coupon: Coupon | null): void => {
  current.value = coupon
  problem.value = ''
  Object.assign(form, coupon ? couponToForm(coupon) : defaultCouponForm())
  open.value = true
}
const save = async (): Promise<void> => {
  // Number fields give numbers: the shared rules read texts.
  const texts = {
    ...form,
    ...Object.fromEntries(
      (['discountValue', 'minOrderAmount', 'maxUses', 'maxUsesPerUser'] as const).map((key) => [
        key,
        String(form[key] ?? '').replace(',', '.'),
      ]),
    ),
  }
  problem.value = validateCouponForm(texts, t, { editing: current.value !== null })
  if (problem.value) return
  busy.value = true
  try {
    const input = buildCouponInput(texts)
    if (current.value)
      await gql(
        /* GraphQL */ 'mutation ($id: ID!, $input: UpdateCouponInput!) { updateCoupon(id: $id, input: $input) { id } }',
        { id: current.value.id, input },
      )
    else
      await gql(
        /* GraphQL */ 'mutation ($input: CreateCouponInput!) { createCoupon(input: $input) { id } }',
        {
          input: { ...input, code: input.code || null },
        },
      )
    open.value = false
    say(t('saved'))
    await query.reload()
  } catch (error) {
    problem.value = gqlErrorCodes(error).includes('USER_ERROR')
      ? t('coupons.refused')
      : reason(error)
  } finally {
    busy.value = false
  }
}
const asking = ref(false)
const remove = async (): Promise<void> => {
  if (!current.value) return
  busy.value = true
  try {
    await gql(/* GraphQL */ 'mutation ($id: ID!) { deleteCoupon(id: $id) }', {
      id: current.value.id,
    })
    open.value = false
    say(t('coupons.deleted'))
    await query.reload()
  } catch (error) {
    problem.value = reason(error)
  } finally {
    asking.value = false
    busy.value = false
  }
}
</script>

<template>
  <RouterLink class="back" :to="`/r/${slug}/customers`"
    ><Icon name="chevron-left" />{{ t('nav.customers') }}</RouterLink
  >
  <div class="head">
    <h1>{{ t('coupons.title') }}</h1>
    <button class="btn go" type="button" :disabled="readOnly" @click="edit(null)">
      <Icon name="plus" />{{ t('coupons.addShort') }}
    </button>
  </div>
  <Choice
    v-model="which"
    look="seg"
    :label="t('coupons.title')"
    :options="[
      { value: 'live', text: t('coupons.live'), count: number('live') },
      { value: 'ended', text: t('coupons.ended'), count: number('ended') },
    ]"
  />
  <label class="find"
    ><Icon name="search" /><input
      v-model="search"
      type="search"
      :placeholder="t('coupons.find')"
      :aria-label="t('coupons.find')"
  /></label>
  <State :query="query" />
  <section v-if="query.data.value" class="card flush">
    <p v-if="!shown.length" class="mute">{{ t('nothingFound') }}</p>
    <div class="rows">
      <button
        v-for="c in shown.slice(0, limit)"
        :key="c.id"
        class="row"
        type="button"
        @click="edit(c)"
      >
        <span class="grow"
          ><b class="num">{{ c.code }}</b> · {{ discountLabel(c) }}<br />
          <span class="t14 mute"
            >{{ statusMeta(c.status, t).label }} ·
            {{ t('coupons.usedCount', { count: c.usedCount })
            }}<template v-if="c.maxUses"> / {{ c.maxUses }}</template
            ><template v-if="c.validUntil">
              · {{ t('coupons.until', { date: moment(c.validUntil) }) }}</template
            ><template v-if="c.minOrderAmount">
              · {{ t('coupons.from', { amount: price(c.minOrderAmount) }) }}</template
            ></span
          ></span
        >
        <Icon name="chevron-right" />
      </button>
    </div>
    <button v-if="shown.length > limit" class="btn" type="button" @click="limit += PAGE">
      {{ t('more') }}
    </button>
  </section>
  <Sheet v-model="open" :title="t(current ? 'coupons.editTitle' : 'coupons.createTitle')">
    <form class="stack" novalidate @submit.prevent="save">
      <Choice
        v-model="form.discountType"
        look="seg"
        :label="t('coupons.type')"
        :options="[
          { value: 'PERCENTAGE', text: t('coupons.percentage') },
          { value: 'FIXED', text: t('coupons.fixed') },
        ]"
      />
      <div class="pair">
        <label class="field"
          ><span>{{ form.discountType === 'FIXED' ? '€' : '%' }}</span
          ><input v-model="form.discountValue" class="num" inputmode="decimal"
        /></label>
        <label class="field"
          ><span>{{ t('coupons.minOrder') }}</span
          ><input v-model="form.minOrderAmount" class="num" inputmode="decimal" placeholder="€"
        /></label>
      </div>
      <label class="field"
        ><span>{{ t('coupons.code') }}</span
        ><input
          v-model="form.code"
          class="num"
          autocapitalize="characters"
          autocomplete="off"
        /><small v-if="!current">{{ t('coupons.codeAutomatic') }}</small></label
      >
      <div class="pair">
        <label class="field"
          ><span>{{ t('coupons.maxUses') }}</span
          ><input v-model="form.maxUses" inputmode="numeric" :placeholder="t('coupons.unlimited')"
        /></label>
        <label class="field"
          ><span>{{ t('coupons.perUser') }}</span
          ><input
            v-model="form.maxUsesPerUser"
            inputmode="numeric"
            :placeholder="t('coupons.unlimited')"
        /></label>
      </div>
      <label class="field"
        ><span>{{ t('coupons.validFrom') }}</span
        ><input v-model="form.validFrom" type="datetime-local"
      /></label>
      <label class="field"
        ><span>{{ t('coupons.validUntil') }}</span
        ><input v-model="form.validUntil" type="datetime-local"
      /></label>
      <Switch v-model="form.isActive" :label="t('coupons.active')" />
      <Switch
        v-model="form.appOnly"
        :label="t('coupons.appOnly')"
        :note="t('coupons.appOnlyHint')"
      />
      <p v-if="problem" class="err-text" role="alert">{{ problem }}</p>
      <button class="btn go" :disabled="busy || readOnly">{{ t('save') }}</button>
      <button
        v-if="current"
        class="btn"
        type="button"
        :disabled="busy || readOnly"
        @click="asking = true"
      >
        {{ t('coupons.delete') }}
      </button>
    </form>
  </Sheet>
  <Sheet v-model="asking" :title="t('coupons.deleteTitle', { code: current?.code ?? '' })">
    <p>{{ t('coupons.deleteAsk') }}</p>
    <button class="btn bad" type="button" :disabled="busy" @click="remove">
      {{ t('coupons.delete') }}
    </button>
    <button class="btn" type="button" @click="asking = false">{{ t('back') }}</button>
  </Sheet>
</template>
