<script setup lang="ts">
import { t } from '@/lib/i18n'
import Preferences from '@/ui/Preferences.vue'
import SettingsLinks from '@/ui/SettingsLinks.vue'
</script>

<template>
  <h1>{{ t('nav.settings') }}</h1>
  <div class="two-col">
    <SettingsLinks />
    <div class="col"><Preferences /></div>
  </div>
</template>
