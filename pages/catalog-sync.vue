<template>
  <div class="flex-1 flex flex-col">
    <PiliSubHeader v-if="isMobile" :title="t('catalogSync.title')" />

    <div
      class="flex flex-col gap-3 w-full"
      :class="isMobile ? 'px-4 pt-1 pb-5' : 'p-3 sm:p-4 md:p-6 max-w-3xl mx-auto'"
    >
      <h1 v-if="!isMobile" class="text-lg sm:text-2xl font-bold">{{ t('catalogSync.title') }}</h1>
      <p class="text-[13px] sm:text-sm text-muted leading-snug">
        {{ t('catalogSync.description') }}
      </p>

      <div v-if="!status && sync.loading.value" class="flex items-center gap-2 text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
        {{ t('catalogSync.loading') }}
      </div>
      <div v-else-if="!status" class="flex items-center gap-3 flex-wrap">
        <p role="alert" class="flex-1 text-sm text-error">{{ t('catalogSync.loadFailed') }}</p>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          :label="t('catalogSync.retry')"
          @click="sync.load"
        />
      </div>

      <template v-else>
        <!-- Where the sync stands -->
        <section
          class="p-4 rounded-[14px] bg-elevated border border-default flex flex-col gap-2.5"
          data-testid="catalog-sync-status"
        >
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-base font-bold">{{ t('catalogSync.status.title') }}</span>
            <PiliChip :tone="PHASE_TONES[phase]" size="sm">{{
              t(`catalogSync.status.phase.${phase}`)
            }}</PiliChip>
          </div>
          <p class="text-sm leading-snug">{{ t(`catalogSync.status.hint.${phase}`) }}</p>
          <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt class="text-muted">{{ t('catalogSync.status.baselineAt') }}</dt>
            <dd>
              {{
                status.baselineAt
                  ? formatInstant(status.baselineAt, locale)
                  : t('catalogSync.never')
              }}
            </dd>
            <dt class="text-muted">{{ t('catalogSync.status.lastPosChange') }}</dt>
            <dd>
              {{
                status.lastPosChangeAt
                  ? formatInstant(status.lastPosChangeAt, locale)
                  : t('catalogSync.never')
              }}
            </dd>
            <dt class="text-muted">{{ t('catalogSync.status.pending') }}</dt>
            <dd class="font-mono tabular-nums" data-testid="catalog-sync-pending-count">
              {{ status.pending }}
            </dd>
            <dt class="text-muted">{{ t('catalogSync.status.superseded') }}</dt>
            <dd class="font-mono tabular-nums">{{ status.supersededLast7Days }}</dd>
            <dt class="text-muted">{{ t('catalogSync.status.version') }}</dt>
            <dd class="font-mono tabular-nums">{{ status.changesVersion }}</dd>
          </dl>
        </section>

        <p v-if="sync.error.value" role="alert" class="text-sm text-error font-bold">
          {{ t(sync.error.value.key) }}
          <span v-if="sync.error.value.detail" class="block font-normal text-xs break-words">{{
            sync.error.value.detail
          }}</span>
        </p>

        <!-- VAT letters guessed by the migration -->
        <NuxtLink
          v-if="status.vatReviewProductIds.length > 0"
          :to="localePath('/products')"
          class="p-4 rounded-[14px] bg-elevated border border-warning flex items-start gap-3"
          data-testid="catalog-sync-vat-review"
        >
          <UIcon name="i-lucide-receipt-text" class="size-5 text-warning shrink-0 mt-0.5" />
          <span class="flex-1 min-w-0 flex flex-col gap-1">
            <span class="text-sm font-bold">{{
              t(
                'catalogSync.vatReview.title',
                { count: status.vatReviewProductIds.length },
                status.vatReviewProductIds.length,
              )
            }}</span>
            <span class="text-xs text-muted leading-snug">{{
              t('catalogSync.vatReview.hint')
            }}</span>
          </span>
          <UIcon name="i-lucide-chevron-right" class="size-5 text-muted shrink-0" />
        </NuxtLink>

        <!-- Waiting for a manual link -->
        <section class="flex flex-col gap-2" data-testid="catalog-sync-pending">
          <h2 class="font-mono text-xs font-bold tracking-[0.06em] uppercase text-muted">
            {{ t('catalogSync.pending.title', { count: pending.length }, pending.length) }}
          </h2>
          <p v-if="pending.length === 0" class="text-sm text-muted">
            {{ t('catalogSync.pending.empty') }}
          </p>
          <p v-else class="text-xs text-muted leading-snug">{{ t('catalogSync.pending.hint') }}</p>
          <ul
            v-if="pending.length"
            class="flex flex-col divide-y divide-default rounded-[14px] bg-elevated border border-default"
          >
            <li
              v-for="entry in pending"
              :key="entry.id"
              class="p-4 flex flex-col gap-2"
              :data-entry="entry.id"
            >
              <div class="flex items-center gap-2 flex-wrap">
                <PiliChip tone="outline" size="sm">{{
                  t(`catalogSync.entities.${entry.entity}`)
                }}</PiliChip>
                <span class="text-base font-bold min-w-0 truncate">{{ entry.name }}</span>
                <span class="text-xs text-muted">{{
                  t(`catalogSync.pending.side.${pendingSide(entry)}`)
                }}</span>
              </div>
              <span v-if="entry.posKey" class="font-mono text-xs text-muted break-all">{{
                entry.posKey
              }}</span>
              <span class="text-xs text-muted leading-snug">{{ entry.reason }}</span>

              <div v-if="entry.candidates.length" class="flex flex-col gap-1.5">
                <span class="text-xs font-bold">{{ t('catalogSync.pending.candidates') }}</span>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-for="(candidate, index) in entry.candidates"
                    :key="candidate.posKey ?? candidate.id ?? index"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-link"
                    :disabled="linkVariables(entry, candidate) === null || sync.busy.value !== null"
                    :data-candidate="index"
                    @click="ask(entry, candidate.name, linkVariables(entry, candidate))"
                  >
                    <span class="flex flex-col items-start text-left">
                      <span>{{ candidate.name }}</span>
                      <span
                        v-if="candidate.posKey"
                        class="font-mono text-[11px] text-muted break-all"
                        >{{ candidate.posKey }}</span
                      >
                    </span>
                  </UButton>
                </div>
              </div>
              <form
                v-else-if="pendingSide(entry) === 'dashboard'"
                class="flex items-end gap-2 flex-wrap"
                @submit.prevent="
                  ask(
                    entry,
                    typed[entry.id] ?? '',
                    manualLinkVariables(entry, typed[entry.id] ?? ''),
                  )
                "
              >
                <UFormField :label="t('catalogSync.pending.typeKey')" class="flex-1 min-w-48">
                  <UInput
                    v-model="typed[entry.id]"
                    class="w-full font-mono"
                    :placeholder="t('catalogSync.pending.typeKeyPlaceholder')"
                    :data-type-key="entry.id"
                  />
                </UFormField>
                <UButton
                  type="submit"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-link"
                  :label="t('catalogSync.pending.link')"
                  :disabled="
                    manualLinkVariables(entry, typed[entry.id] ?? '') === null ||
                    sync.busy.value !== null
                  "
                />
              </form>
              <p v-else class="text-xs text-muted">{{ t('catalogSync.pending.noCandidate') }}</p>
            </li>
          </ul>
        </section>

        <!-- The categories on the webshop -->
        <section class="flex flex-col gap-2" data-testid="catalog-sync-categories">
          <h2 class="font-mono text-xs font-bold tracking-[0.06em] uppercase text-muted">
            {{ t('catalogSync.categories.title') }}
          </h2>
          <p class="text-xs text-muted leading-snug">{{ t('catalogSync.categories.hint') }}</p>
          <ul
            class="flex flex-col divide-y divide-default rounded-[14px] bg-elevated border border-default"
          >
            <li
              v-for="category in categories"
              :key="category.id"
              class="px-4 py-3 flex items-center gap-3"
              :data-category="category.id"
            >
              <span class="flex-1 min-w-0 flex flex-col gap-0.5">
                <span class="text-sm font-bold truncate">{{ category.name }}</span>
                <span class="text-xs text-muted">
                  {{
                    category.isVisible
                      ? t('catalogSync.categories.visible')
                      : t('catalogSync.categories.hidden')
                  }}
                  <span v-if="category.posKey" class="font-mono"> · {{ category.posKey }}</span>
                </span>
              </span>
              <USwitch
                :model-value="category.isVisible"
                color="success"
                :loading="sync.busy.value === `visibility:${category.id}`"
                :disabled="sync.busy.value !== null"
                :aria-label="t('catalogSync.categories.toggle', { name: category.name })"
                @update:model-value="(value) => sync.setVisibility(category.id, value)"
              />
            </li>
          </ul>
        </section>
      </template>
    </div>

    <!-- Link confirmation -->
    <UModal
      :open="asking !== null"
      :title="t('catalogSync.confirm.title')"
      :description="
        asking
          ? t('catalogSync.confirm.message', { name: asking.entry.name, other: asking.other })
          : ''
      "
      :dismissible="sync.busy.value === null"
      :ui="{ footer: 'flex justify-end gap-2' }"
      @update:open="(open) => !open && (asking = null)"
    >
      <template #body>
        <p class="text-sm text-muted leading-snug">{{ t('catalogSync.confirm.rules') }}</p>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="ghost"
          :disabled="sync.busy.value !== null"
          :label="t('common.cancel')"
          @click="asking = null"
        />
        <UButton
          icon="i-lucide-link"
          :loading="sync.busy.value !== null"
          :label="t('catalogSync.confirm.button')"
          data-testid="catalog-sync-confirm"
          @click="confirmLink"
        />
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PiliChipTone } from '~/components/pili/PiliChip.vue'
import {
  type CatalogSyncPendingEntry,
  type CatalogSyncPhase,
  type LinkVariables,
  catalogSyncPhase,
  linkVariables,
  manualLinkVariables,
  pendingSide,
  sortCategories,
} from '~/utils/catalogSync'
import { formatInstant } from '~/utils/hubrise'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const authStore = useAuthStore()
const isMobile = useIsMobile()
const toast = useToast()

// The menu sync is an admin matter: anyone else goes back to the orders.
if (!authStore.user?.isAdmin) {
  await navigateTo(localePath('/orders'), { replace: true })
}

const sync = useCatalogSync()
const status = computed(() => sync.status.value)
const pending = computed(() => sync.pending.value)
const categories = computed(() => sortCategories(sync.categories.value))
const phase = computed(() =>
  status.value ? catalogSyncPhase(status.value) : ('beforeFirstSync' as CatalogSyncPhase),
)

const PHASE_TONES: Record<CatalogSyncPhase, PiliChipTone> = {
  beforeFirstSync: 'neutral',
  pending: 'warning',
  inSync: 'success',
}

/** The POS key typed by hand, per pending entry without a candidate. */
const typed = reactive<Record<number, string>>({})

const asking = ref<{
  entry: CatalogSyncPendingEntry
  other: string
  variables: LinkVariables
} | null>(null)

const ask = (entry: CatalogSyncPendingEntry, other: string, variables: LinkVariables | null) => {
  if (variables !== null) asking.value = { entry, other, variables }
}

const confirmLink = async () => {
  if (asking.value === null) return
  const { entry, variables } = asking.value
  const result = await sync.link(entry.id, variables)
  asking.value = null
  if (result !== null) {
    toast.add({
      title: t('catalogSync.linked', { pending: result.pending }, result.pending),
      color: 'success',
    })
  }
}
</script>
