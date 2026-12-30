<script setup lang="ts">
import type { Entry } from '@/lib/fleet'
import { moment } from '@/lib/format'
import { call } from '@/lib/http'
import { t } from '@/lib/i18n'
import { useQuery } from '@/lib/query'
import { me } from '@/lib/session'
import State from '@/ui/State.vue'

const journal = useQuery(
  () => 'journal',
  () => call<Entry[]>('GET', '/api/journal'),
)
const names = (slugs: string): string =>
  slugs
    .split(',')
    .map((slug) => me.value?.restaurants.find((r) => r.slug === slug)?.name ?? slug)
    .join(', ')
</script>

<template>
  <h1>{{ t('nav.journal') }}</h1>
  <p class="mute under-title">{{ t('journal.help') }}</p>
  <State :query="journal" />
  <section v-if="journal.data.value" class="card flush">
    <p v-if="!journal.data.value.length" class="mute">{{ t('journal.empty') }}</p>
    <div class="rows">
      <div v-for="e in journal.data.value" :key="e.id">
        <span class="grow"
          ><b>{{ t(`journal.${e.action}`) }}</b><span v-if="e.target"> · {{ e.target }}</span><br />
          <span class="t14 mute"
            >{{ e.who }}<template v-if="e.restaurant"> · {{ names(e.restaurant) }}</template></span
          ></span
        >
        <span class="t14 mute num right">{{ moment(e.at * 1000) }}</span>
      </div>
    </div>
  </section>
</template>
