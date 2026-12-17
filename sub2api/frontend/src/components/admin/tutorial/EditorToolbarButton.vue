<template>
  <button
    type="button"
    class="rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40"
    :class="active
      ? 'bg-primary-50 text-primary-600 dark:bg-primary-900/20 dark:text-primary-400'
      : 'text-gray-600 hover:bg-gray-100 dark:text-dark-200 dark:hover:bg-dark-700'"
    :aria-pressed="active"
    :disabled="disabled"
    :title="label"
    @click="$emit('click')"
  >
    {{ label }}
  </button>
</template>

<script setup lang="ts">
defineProps<{ label: string; active?: boolean; disabled?: boolean }>()
defineEmits<{ (event: 'click'): void }>()
</script>
