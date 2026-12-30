<script setup lang="ts" generic="V extends string | number">
/** One of a few: a row of buttons, sliding when it is too long (`rail`) or filling the width (`seg`). */
const props = withDefaults(
  defineProps<{
    label: string
    options: readonly { value: V; text: string; count?: number | undefined }[]
    look?: 'rail' | 'seg'
  }>(),
  { look: 'rail' },
)
const chosen = defineModel<V>({ required: true })

const move = (event: KeyboardEvent): void => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (step === undefined) return
  event.preventDefault()
  const at = props.options.findIndex((option) => option.value === chosen.value)
  const next = props.options[(at + step + props.options.length) % props.options.length]
  if (next === undefined) return
  chosen.value = next.value
  const buttons = (event.currentTarget as HTMLElement).querySelectorAll('button')
  buttons[props.options.indexOf(next)]?.focus()
}
</script>

<template>
  <div :class="look" role="radiogroup" :aria-label="label" @keydown="move">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      role="radio"
      :aria-checked="option.value === chosen"
      :tabindex="option.value === chosen ? 0 : -1"
      @click="chosen = option.value"
    >
      {{ option.text }}<span v-if="option.count !== undefined" class="num">{{ option.count }}</span>
    </button>
  </div>
</template>
