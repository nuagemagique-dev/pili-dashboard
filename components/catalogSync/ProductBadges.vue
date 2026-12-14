<template>
  <PiliChip
    v-for="badge in badges"
    :key="badge"
    :tone="TONES[badge]"
    size="sm"
    :data-catalog-badge="badge"
    >{{ t(`products.catalog.badges.${badge}`) }}</PiliChip
  >
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { PiliChipTone } from '~/components/pili/PiliChip.vue'
import type { ProductCatalogFields } from '~/types'
import { type ProductBadge, productCatalogBadges } from '~/utils/catalogSync'

const { product } = defineProps<{ product: ProductCatalogFields }>()

const { t } = useI18n()

const TONES: Record<ProductBadge, PiliChipTone> = {
  charge: 'info',
  retired: 'neutral',
  vatReview: 'warning',
  notOnPos: 'outline',
}

const badges = computed(() => productCatalogBadges(product))
</script>
