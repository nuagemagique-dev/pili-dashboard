<script setup lang="ts">
import { computed, ref } from 'vue'
import { parseCents } from '~/utils/money'
import { price, plain } from '@/lib/format'
import { t } from '@/lib/i18n'
import { changePrice, type MenuProduct } from '@/lib/menu'
import { readOnly } from '@/lib/session'

const props = defineProps<{ product: MenuProduct; reload: () => void }>()
const emit = defineEmits<{ done: [] }>()
const text = ref(plain(parseCents(props.product.price) ?? 0))
const next = computed(() => parseCents(text.value))
const busy = ref(false)
const save = async (): Promise<void> => {
  if (next.value === null) return
  busy.value = true
  if (await changePrice(props.product, (next.value / 100).toFixed(2), props.reload)) emit('done')
  busy.value = false
}
</script>

<template>
  <form class="stack" @submit.prevent="save">
    <label class="field amount"
      ><span>{{ t('menu.newPrice') }}</span>
      <input
        v-model="text"
        inputmode="decimal"
        autocomplete="off"
        autofocus
        @focus="($event.target as HTMLInputElement).select()"
    /></label>
    <p class="t14 mute">
      {{ t('menu.priceNow') }} <span class="num">{{ price(product.price) }}</span
      ><template v-if="product.takeawayPrice"> · {{ t('menu.takeawayToo') }}</template>
    </p>
    <button
      class="btn go"
      :disabled="
        busy || readOnly || next === null || next < 0 || next === parseCents(product.price)
      "
    >
      {{ t('save') }}
    </button>
  </form>
</template>
