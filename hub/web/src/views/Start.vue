<script setup lang="ts">
import { t } from '@/lib/i18n'
import { me } from '@/lib/session'
import Icon from '@/ui/Icon.vue'
</script>

<template>
  <h1>{{ t('yourRestaurants') }}</h1>
  <section class="card flush">
    <p v-if="!me?.restaurants.length" class="mute">{{ t('noRestaurant') }}</p>
    <div class="rows">
      <RouterLink v-for="r in me?.restaurants" :key="r.slug" :to="`/r/${r.slug}`">
        <b class="grow">{{ r.name }}</b><Icon name="chevron-right" />
      </RouterLink>
    </div>
  </section>
</template>
