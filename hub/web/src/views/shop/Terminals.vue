<script setup lang="ts">
import { computed, onScopeDispose, ref } from 'vue'
import {
  POS_LABEL_MAX_LENGTH,
  apiHost,
  buildEnrollmentPayload,
  formatCountdown,
  isActiveDevice,
  isValidPosLabel,
  secondsUntil,
  sortDevices,
  type PosDevice,
  type PosEnrollment,
} from '~/utils/posTerminals'
import { ago, moment } from '@/lib/format'
import { gql } from '@/lib/gql'
import { t } from '@/lib/i18n'
import { useQuery } from '@/lib/query'
import { now, readOnly, restaurant, slug } from '@/lib/session'
import { attempt } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'
import Qr from '@/ui/Qr.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'

/** The handhelds that ring for the orders of this restaurant. */
const query = useQuery(
  () => `terminals:${slug.value}`,
  async () =>
    sortDevices(
      (
        await gql<{ posDevices: PosDevice[] }>(
          /* GraphQL */ 'query { posDevices { id label serialNumber registeredAt lastSeenAt revokedAt } }',
        )
      ).posDevices,
    ),
)
const adding = ref(false)
const label = ref('')
const made = ref<PosEnrollment | null>(null)
const second = ref(Date.now())
const ticking = setInterval(() => {
  second.value = Date.now()
}, 1000)
onScopeDispose(() => clearInterval(ticking))
const left = computed(() => (made.value ? secondsUntil(made.value.expiresAt, second.value) : 0))
const start = (): void => {
  label.value = ''
  made.value = null
  adding.value = true
}
const create = (): Promise<boolean> =>
  attempt(async () => {
    made.value = (
      await gql<{ createPosEnrollment: PosEnrollment }>(
        /* GraphQL */ 'mutation ($label: String!) { createPosEnrollment(label: $label) { code expiresAt } }',
        { label: label.value.trim() },
      )
    ).createPosEnrollment
  })
const close = (open: boolean): void => {
  adding.value = open
  if (!open) void query.reload()
}

const cutting = ref<PosDevice | null>(null)
const asking = computed({
  get: () => cutting.value !== null,
  set: () => {
    cutting.value = null
  },
})
const cut = async (): Promise<void> => {
  const id = cutting.value?.id
  if (
    await attempt(
      () => gql(/* GraphQL */ 'mutation ($id: ID!) { revokePosDevice(id: $id) { id } }', { id }),
      t('terminals.cut'),
    )
  ) {
    cutting.value = null
    await query.reload()
  }
}
</script>

<template>
  <RouterLink class="back" :to="`/r/${slug}/settings`"
    ><Icon name="chevron-left" />{{ t('nav.settings') }}</RouterLink
  >
  <div class="head">
    <h1>{{ t('terminals.title') }}</h1>
    <button class="btn go" type="button" :disabled="readOnly" @click="start">
      <Icon name="plus" />{{ t('coupons.addShort') }}
    </button>
  </div>
  <p class="mute">{{ t('terminals.help') }}</p>
  <State :query="query" />
  <section v-if="query.data.value" class="card flush">
    <p v-if="!query.data.value.length" class="mute">{{ t('terminals.empty') }}</p>
    <div class="rows">
      <div v-for="d in query.data.value" :key="d.id">
        <span class="grow"
          ><b>{{ d.label }}</b><br /><span class="t14 mute">{{
            d.revokedAt
              ? t('terminals.wasCut', { time: moment(d.revokedAt) })
              : d.lastSeenAt
                ? t('terminals.seen', { ago: ago(d.lastSeenAt, now) })
                : t('terminals.neverSeen')
          }}</span></span
        >
        <button
          v-if="isActiveDevice(d)"
          class="btn s"
          type="button"
          :disabled="readOnly"
          @click="cutting = d"
        >
          {{ t('terminals.cutShort') }}
        </button>
      </div>
    </div>
  </section>
  <Sheet :model-value="adding" :title="t('terminals.add')" @update:model-value="close">
    <form v-if="!made" class="stack" @submit.prevent="create">
      <label class="field"
        ><span>{{ t('terminals.name') }}</span
        ><input v-model="label" :maxlength="POS_LABEL_MAX_LENGTH" autofocus
      /></label>
      <button class="btn go" :disabled="readOnly || !isValidPosLabel(label)">
        {{ t('terminals.makeCode') }}
      </button>
    </form>
    <template v-else>
      <p>{{ t('terminals.scan') }}</p>
      <template v-if="left > 0">
        <Qr
          :text="buildEnrollmentPayload(restaurant?.api ?? '', made.code)"
          :label="t('totp.square')"
        />
        <p>
          <span class="mute">{{ t('terminals.server') }}</span> <span class="num">{{
            apiHost(restaurant?.api ?? '')
          }}</span><br /><span class="mute">{{ t('terminals.code') }}</span> <b class="num">{{
            made.code
          }}</b>
        </p>
        <p class="t14 mute">{{ t('terminals.expires', { time: formatCountdown(left) }) }}</p>
      </template>
      <button v-else class="btn go" type="button" @click="create">
        {{ t('terminals.newCode') }}
      </button>
    </template>
  </Sheet>
  <Sheet v-model="asking" :title="t('terminals.cutTitle', { name: cutting?.label })">
    <p>{{ t('terminals.cutAsk') }}</p>
    <button class="btn bad" type="button" @click="cut">{{ t('terminals.cutYes') }}</button>
    <button class="btn" type="button" @click="asking = false">{{ t('back') }}</button>
  </Sheet>
</template>
