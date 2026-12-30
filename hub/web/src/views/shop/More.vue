<script setup lang="ts">
import { t } from '@/lib/i18n'
import { slug } from '@/lib/session'
import Icon from '@/ui/Icon.vue'
import Preferences from '@/ui/Preferences.vue'
import SettingsLinks from '@/ui/SettingsLinks.vue'
</script>

<template>
  <h1>{{ t('nav.more') }}</h1>
  <section class="card flush">
    <div class="rows">
      <RouterLink :to="`/r/${slug}/customers`"
        ><Icon name="users" /><span class="grow">{{ t('nav.customers') }}</span
        ><Icon name="chevron-right"
      /></RouterLink>
      <RouterLink :to="`/r/${slug}/coupons`"
        ><Icon name="ticket" /><span class="grow">{{ t('coupons.title') }}</span
        ><Icon name="chevron-right"
      /></RouterLink>
    </div>
  </section>
  <SettingsLinks />
  <Preferences />
</template>
