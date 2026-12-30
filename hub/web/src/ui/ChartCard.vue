<script setup lang="ts">
import { ref } from 'vue'
import { t } from '@/lib/i18n'
import Icon from '@/ui/Icon.vue'

/** A chart and its twin in figures, one tap away. */
defineProps<{ title: string; note?: string; head: string[]; rows: string[][] }>()
const asTable = ref(false)
</script>

<template>
  <section class="card">
    <header>
      <h2>{{ title }}</h2>
      <button
        class="tbtn"
        type="button"
        :aria-pressed="asTable"
        :aria-label="t('asTable', { title })"
        :title="t('asTable', { title })"
        @click="asTable = !asTable"
      >
        <Icon name="table" />
      </button>
    </header>
    <p v-if="note" class="t14 mute under-title">{{ note }}</p>
    <div v-if="asTable" class="tablewrap" tabindex="0">
      <table>
        <thead>
          <tr>
            <th v-for="(h, i) in head" :key="h" :class="{ r: i }">{{ h }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row[0]">
            <td v-for="(cell, i) in row" :key="i" :class="{ 'r num': i }">{{ cell }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <slot v-else />
  </section>
</template>
