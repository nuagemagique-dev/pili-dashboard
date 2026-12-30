<script setup lang="ts">
import { t } from '@/lib/i18n'
import Preferences from '@/ui/Preferences.vue'
</script>

<template>
  <h1>{{ t('nav.account') }}</h1>
  <Preferences />
</template>
