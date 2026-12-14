<template>
  <!-- Step 1: name the POS -->
  <form v-if="!created" class="flex flex-col gap-4" @submit.prevent="submit">
    <p class="text-sm text-muted leading-snug">{{ t('posLink.add.labelHint') }}</p>
    <div class="flex flex-col gap-2">
      <label for="pos-link-label" class="text-sm font-medium">{{ t('posLink.add.label') }}</label>
      <UInput
        id="pos-link-label"
        v-model="label"
        :maxlength="POS_LABEL_MAX_LENGTH"
        :placeholder="t('posLink.add.labelPlaceholder')"
        size="lg"
        autofocus
      />
    </div>
    <p v-if="error" class="text-sm text-error" role="alert">{{ t(error) }}</p>
    <UButton
      type="submit"
      size="lg"
      class="self-start"
      icon="i-lucide-key-round"
      :loading="creating"
      :disabled="!isValidPosLabel(label)"
      :label="t('posLink.add.create')"
    />
  </form>

  <!-- Step 2: the key, shown this once, and where the POS needs it -->
  <div v-else class="flex flex-col gap-4" aria-live="polite">
    <p class="text-sm leading-snug">
      <span class="font-bold">{{ t('posLink.add.onceTitle') }}</span>
      {{ t('posLink.add.onceHint') }}
    </p>

    <div class="flex flex-col gap-1">
      <span id="pos-link-token-label" class="text-xs text-muted">{{ t('posLink.add.token') }}</span>
      <div class="flex items-start gap-2">
        <code
          aria-labelledby="pos-link-token-label"
          class="flex-1 min-w-0 font-mono text-sm break-all select-all rounded-[10px] bg-default border border-default p-3"
          data-testid="pos-link-token"
          >{{ created.token }}</code
        >
        <UButton
          color="neutral"
          variant="outline"
          :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
          :label="copied ? t('posLink.add.copied') : t('posLink.add.copy')"
          data-testid="copy-token"
          @click="copy"
        />
      </div>
    </div>

    <div class="flex flex-col gap-2 text-sm">
      <p class="text-muted leading-snug">{{ t('posLink.add.where') }}</p>
      <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt class="font-mono text-muted">pili_api.url</dt>
        <dd class="font-mono break-all" data-testid="pos-link-api">{{ apiUrl }}</dd>
        <dt class="font-mono text-muted">export.url</dt>
        <dd class="font-mono break-all" data-testid="pos-link-export">{{ exportsUrl }}</dd>
      </dl>
    </div>

    <UButton class="self-start" :label="t('common.done')" @click="emit('close')" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { exportUrl, posLinkUrl, type CreatedPosLinkToken } from '~/utils/posLink'
import { POS_LABEL_MAX_LENGTH, isValidPosLabel } from '~/utils/posTerminals'

const {
  created,
  apiBaseUrl,
  creating = false,
  error = '',
} = defineProps<{
  created: CreatedPosLinkToken | null
  /** The dashboard's public API base URL (runtime config `api`) */
  apiBaseUrl: string
  creating?: boolean
  /** i18n key of the last create error */
  error?: string
}>()

const emit = defineEmits<{
  create: [label: string]
  close: []
}>()

const { t } = useI18n()
const label = ref('')
const copied = ref(false)

const apiUrl = computed(() => posLinkUrl(apiBaseUrl))
const exportsUrl = computed(() => exportUrl(apiBaseUrl))

// A new key starts uncopied.
watch(
  () => created?.token,
  () => {
    copied.value = false
  },
)

const submit = () => {
  if (isValidPosLabel(label.value)) emit('create', label.value)
}

const copy = async () => {
  if (!created) return
  try {
    await navigator.clipboard.writeText(created.token)
    copied.value = true
  } catch {
    // Clipboard blocked (permissions or insecure context): the key stays visible to copy by hand.
  }
}
</script>
