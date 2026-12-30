<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { t } from '@/lib/i18n'
import Icon from '@/ui/Icon.vue'

/** A window over the page: from the bottom on a phone, in the middle elsewhere. */
const props = defineProps<{ title: string }>()
const open = defineModel<boolean>({ required: true })
const dialog = ref<HTMLDialogElement>()

const follow = (): void => {
  if (open.value && !dialog.value?.open) dialog.value?.showModal()
  else if (!open.value) dialog.value?.close()
}
onMounted(follow)
watch(open, follow, { flush: 'post' })
</script>

<template>
  <dialog
    ref="dialog"
    class="sheet"
    :aria-label="props.title"
    @close="open = false"
    @click.self="open = false"
  >
    <div v-if="open" class="sheet-in">
      <header>
        <h2>{{ props.title }}</h2>
        <button class="tbtn" type="button" :aria-label="t('close')" @click="open = false">
          <Icon name="x" />
        </button>
      </header>
      <slot />
    </div>
  </dialog>
</template>
