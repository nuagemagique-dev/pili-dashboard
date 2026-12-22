<template>
  <div class="flex-1 flex flex-col">
    <PiliSubHeader v-if="isMobile" :title="t('posLink.title')" />

    <div
      class="flex flex-col gap-3 w-full"
      :class="isMobile ? 'px-4 pt-1 pb-5' : 'p-3 sm:p-4 md:p-6 max-w-3xl mx-auto'"
    >
      <div class="flex items-start gap-3 flex-wrap">
        <div class="flex-1 min-w-0 flex flex-col gap-1">
          <h1 v-if="!isMobile" class="text-lg sm:text-2xl font-bold">
            {{ t('posLink.title') }}
          </h1>
          <p class="text-[13px] sm:text-sm text-muted leading-snug">
            {{ t('posLink.description') }}
          </p>
        </div>
      </div>

      <div class="rounded-[14px] bg-elevated border border-default">
        <div v-if="webshopLoading" class="p-4 flex items-center gap-2 text-sm text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          {{ t('posLink.webshop.loading') }}
        </div>
        <div v-else-if="webshopLoadError" class="p-4 flex items-center gap-3 flex-wrap">
          <p class="flex-1 text-sm text-error">{{ t('posLink.webshop.loadFailed') }}</p>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-refresh-cw"
            :label="t('posLink.retry')"
            data-testid="pos-link-webshop-retry"
            @click="refreshWebshop"
          />
        </div>
        <PosLinkWebshopPanel
          v-else-if="webshop"
          :settings="webshop"
          :saving="webshopSaving"
          :error="webshopError"
          @save="saveWebshop"
        />
      </div>

      <div class="flex items-center gap-3 flex-wrap pt-2">
        <div class="flex-1 min-w-0 flex flex-col gap-1">
          <h2 class="text-base font-bold">{{ t('posLink.keysTitle') }}</h2>
          <p class="text-[13px] sm:text-sm text-muted leading-snug">
            {{ t('posLink.keysDescription') }}
          </p>
        </div>
        <UButton
          icon="i-lucide-plus"
          size="lg"
          color="neutral"
          variant="outline"
          :label="t('posLink.add.button')"
          data-testid="add-pos-link"
          @click="showAdd = true"
        />
      </div>
      <p v-if="revokeError" class="text-sm text-error" role="alert">{{ t(revokeError) }}</p>

      <div class="rounded-[14px] bg-elevated border border-default">
        <div v-if="loading" class="p-4 flex items-center gap-2 text-sm text-muted">
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          {{ t('posLink.loading') }}
        </div>
        <div v-else-if="loadError" class="p-4 flex items-center gap-3 flex-wrap">
          <p class="flex-1 text-sm text-error">{{ t('posLink.loadFailed') }}</p>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-refresh-cw"
            :label="t('posLink.retry')"
            @click="refresh"
          />
        </div>
        <p v-else-if="!tokens.length" class="p-4 text-sm text-muted leading-snug">
          {{ t('posLink.empty') }}
        </p>
        <ul v-else class="flex flex-col divide-y divide-default">
          <li
            v-for="token in tokens"
            :key="token.id"
            class="p-4 flex items-center gap-3 flex-wrap"
            :class="{ 'opacity-60': !isActiveToken(token) }"
            data-testid="pos-link-row"
          >
            <div class="flex-1 min-w-0 flex flex-col gap-1">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="text-base font-bold truncate">{{ token.label }}</span>
                <PiliChip v-if="isActiveToken(token)" tone="success" size="sm">{{
                  t('posLink.status.active')
                }}</PiliChip>
                <PiliChip v-else tone="neutral" size="sm">{{
                  t('posLink.status.revoked', {
                    date: formatDate(token.revokedAt ?? '', locale),
                  })
                }}</PiliChip>
              </div>
              <span class="text-xs text-muted">
                {{ t('posLink.created', { date: formatDate(token.createdAt, locale) }) }}
                ·
                {{
                  token.lastUsedAt
                    ? t('posLink.lastUsed', {
                        time: formatRelativeTime(token.lastUsedAt, now, locale),
                      })
                    : t('posLink.neverUsed')
                }}
              </span>
            </div>
            <UButton
              v-if="isActiveToken(token)"
              color="neutral"
              variant="outline"
              icon="i-lucide-ban"
              :label="t('posLink.revoke.button')"
              :loading="revokingId === token.id"
              @click="revokeTarget = token"
            />
          </li>
        </ul>
      </div>
    </div>

    <!-- Create a key: bottom sheet on phones, modal from md -->
    <PiliBottomSheet
      v-if="isMobile"
      v-model:open="showAdd"
      :title="t('posLink.add.title')"
      :dismissible="!created && !creating"
      full
    >
      <PosLinkCreatePanel
        :created="created"
        :api-base-url="apiBaseUrl"
        :creating="creating"
        :error="createError"
        @create="createToken"
        @close="showAdd = false"
      />
    </PiliBottomSheet>
    <UModal
      v-else
      v-model:open="showAdd"
      :title="t('posLink.add.title')"
      :dismissible="!created && !creating"
      :close="created ? false : { disabled: creating }"
      :ui="{ content: 'max-w-xl' }"
    >
      <template #body>
        <PosLinkCreatePanel
          :created="created"
          :api-base-url="apiBaseUrl"
          :creating="creating"
          :error="createError"
          @create="createToken"
          @close="showAdd = false"
        />
      </template>
    </UModal>

    <!-- Revoke confirmation -->
    <UModal
      :open="revokeTarget !== null"
      :title="t('posLink.revoke.title', { label: revokeTarget?.label ?? '' })"
      :description="t('posLink.revoke.message')"
      :dismissible="!revokingId"
      :ui="{ footer: 'flex justify-end gap-2' }"
      @update:open="(open) => !open && (revokeTarget = null)"
    >
      <template #footer>
        <UButton
          color="neutral"
          variant="solid"
          :disabled="Boolean(revokingId)"
          :label="t('common.cancel')"
          @click="revokeTarget = null"
        />
        <UButton
          color="error"
          :loading="Boolean(revokingId)"
          :label="t('posLink.revoke.confirm')"
          data-testid="confirm-revoke"
          @click="confirmRevoke"
        />
      </template>
    </UModal>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatDate } from '~/utils/utils'
import { formatRelativeTime } from '~/utils/posTerminals'
import { isActiveToken, type PosLinkToken } from '~/utils/posLink'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const authStore = useAuthStore()
const isMobile = useIsMobile()

// POS keys are an admin matter: anyone else goes back to the orders.
if (!authStore.user?.isAdmin) {
  await navigateTo(localePath('/orders'), { replace: true })
}

// The POS calls the same public API as this dashboard (a static SPA: `api` is the public base URL).
const apiBaseUrl = String(useRuntimeConfig().public.api ?? '')

const {
  tokens,
  loading,
  loadError,
  now,
  refresh,
  created,
  creating,
  createError,
  createToken,
  closeCreated,
  revokingId,
  revokeError,
  revoke,
} = usePosLinkTokens()

const {
  settings: webshop,
  loading: webshopLoading,
  loadError: webshopLoadError,
  refresh: refreshWebshop,
  saving: webshopSaving,
  saveError: webshopError,
  save: saveWebshop,
} = usePosLinkWebshop()

const showAdd = ref(false)
const revokeTarget = ref<PosLinkToken | null>(null)

// The dialog closed: forget the key's secret and reload the list.
watch(showAdd, (open) => {
  if (!open) void closeCreated()
})

const confirmRevoke = async () => {
  if (!revokeTarget.value) return
  await revoke(revokeTarget.value.id)
  revokeTarget.value = null
}
</script>
