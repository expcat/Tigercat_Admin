<script setup lang="ts">
import { computed, useSlots } from 'vue'
import { Tag } from '@expcat/tigercat-vue/Tag'
import { PageHeader as TigerPageHeader } from '@expcat/tigercat-vue/PageHeader'
import type { TagVariant } from '@expcat/tigercat-core'
import Icon from './Icon.vue'

interface PageHeaderTag {
  label: string
  variant: TagVariant
}

const props = defineProps<{
  title: string
  subtitle: string
  icon: string
  tags?: PageHeaderTag[]
}>()

const slots = useSlots()
const rootClass = computed(() => {
  const base = 'min-w-0 [&_.tiger-page-header-title-row]:flex-col [&_.tiger-page-header-title-row]:items-start'
  if (!slots.extra) return base
  // Below sm the action row is its own line; sm+ keeps it beside the title.
  return `${base} [&_.tiger-page-header-heading]:flex-wrap [&_.tiger-page-header-actions]:w-full [&_.tiger-page-header-actions]:basis-full sm:[&_.tiger-page-header-actions]:w-auto sm:[&_.tiger-page-header-actions]:basis-auto`
})
</script>

<template>
  <TigerPageHeader :show-back="false" :sub-title="props.subtitle" :class-name="rootClass">
    <template #title>
      <span class="flex min-w-0 items-center gap-3">
        <span class="p2-icon-chip flex h-10 w-10 shrink-0 items-center justify-center">
          <Icon :name="props.icon" :size="24" />
        </span>
        <span class="min-w-0 text-xl font-semibold tracking-tight sm:text-2xl">{{ props.title }}</span>
      </span>
    </template>
    <template v-if="props.tags?.length || slots.extra" #actions>
      <div v-if="props.tags?.length" class="hidden sm:flex items-center gap-2">
        <Tag v-for="tag in props.tags" :key="tag.label" :variant="tag.variant" size="sm">
          {{ tag.label }}
        </Tag>
      </div>
      <div v-if="slots.extra" class="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
        <slot name="extra" />
      </div>
    </template>
  </TigerPageHeader>
</template>
