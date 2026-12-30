<script setup lang="ts">
import { computed } from 'vue'
import { hoursSummary, type OpeningHoursMap } from '~/utils/settings'
import { t } from '@/lib/i18n'
import { restaurant, slug } from '@/lib/session'
import { useConfig } from '@/lib/shop'
import Icon from '@/ui/Icon.vue'

/** The pages behind "Settings", each with what it says now. */
const config = useConfig()
const at = (path: string): string => `/r/${slug.value}/${path}`
const summary = (hours: OpeningHoursMap | null | undefined): string =>
  hours ? hoursSummary(hours, t) : ''
const links = computed(() => [
  {
    to: at('settings/hours'),
    icon: 'clock' as const,
    text: t('hours.title'),
    note: summary(config.data.value?.openingHours),
  },
  {
    to: at('settings/days'),
    icon: 'calendar-off' as const,
    text: t('days.title'),
    note: t('days.short'),
  },
  {
    to: at('settings/terminals'),
    icon: 'printer' as const,
    text: t('terminals.title'),
    note: t('terminals.short'),
  },
])
</script>

<template>
  <section class="card flush">
    <div class="rows">
      <RouterLink v-for="link in links" :key="link.to" :to="link.to">
        <Icon :name="link.icon" /><span class="grow"
          >{{ link.text }}<br /><span class="t14 mute">{{ link.note }}</span></span
        ><Icon name="chevron-right" />
      </RouterLink>
      <a v-if="restaurant?.shop" :href="restaurant.shop" target="_blank" rel="noreferrer">
        <Icon name="globe" /><span class="grow"
          >{{ t('shop.site') }}<br /><span class="t14 mute">{{
            restaurant.shop.replace('https://', '')
          }}</span></span
        ><Icon name="chevron-right" />
      </a>
    </div>
  </section>
</template>
