<template>
  <AppLayout>
    <div class="space-y-4">
      <div class="flex flex-wrap items-center gap-3">
        <span v-if="updatedAt" class="text-sm text-gray-500 dark:text-dark-400">
          {{ t('admin.tutorial.updatedAt', { time: formatDateTime(updatedAt) }) }}
        </span>
        <span v-if="uploading" class="text-sm text-gray-500 dark:text-dark-400">{{ t('admin.tutorial.uploading') }}</span>
        <span v-if="dirty" class="text-sm text-amber-600 dark:text-amber-400">{{ t('admin.tutorial.unsaved') }}</span>
        <div class="ml-auto flex items-center gap-2">
          <button
            v-if="dirty"
            type="button"
            class="btn btn-secondary"
            :disabled="saving"
            @click="discardChanges"
          >
            {{ t('admin.tutorial.discard') }}
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!dirty || saving || loadFailed"
            @click="save"
          >
            {{ saving ? t('admin.tutorial.saving') : t('admin.tutorial.save') }}
          </button>
        </div>
      </div>

      <div class="card flex flex-col p-4 lg:min-h-0 lg:h-[calc(100vh-11.625rem)] lg:min-h-[420px]">
        <div class="mb-3 flex flex-wrap items-center gap-3">
          <div class="flex rounded-lg bg-gray-100 p-1 dark:bg-dark-700" role="tablist">
            <button
              type="button"
              role="tab"
              class="rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
              :class="mode === 'visual'
                ? 'bg-white text-gray-900 shadow-sm dark:bg-dark-800 dark:text-white'
                : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white'"
              :aria-selected="mode === 'visual'"
              @click="mode = 'visual'"
            >
              {{ t('admin.tutorial.modeVisual') }}
            </button>
            <button
              type="button"
              role="tab"
              class="rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
              :class="mode === 'source'
                ? 'bg-white text-gray-900 shadow-sm dark:bg-dark-800 dark:text-white'
                : 'text-gray-600 hover:text-gray-900 dark:text-dark-300 dark:hover:text-white'"
              :aria-selected="mode === 'source'"
              @click="mode = 'source'"
            >
              {{ t('admin.tutorial.modeSource') }}
            </button>
          </div>
          <span class="text-xs text-gray-500 dark:text-dark-400">{{ t('admin.tutorial.visualHint') }}</span>
        </div>

        <TutorialMarkdownEditor
          v-if="mode === 'visual'"
          v-model="content"
          :slug="PAGE_SLUG"
          @uploading="uploading = $event"
        />
        <MarkdownSourceEditor
          v-else
          v-model="content"
          :slug="PAGE_SLUG"
          @uploading="uploading = $event"
        />
      </div>
    </div>

    <!-- Unsaved Changes Confirmation -->
    <ConfirmDialog
      :show="showLeaveDialog"
      :title="t('admin.tutorial.unsaved')"
      :message="t('admin.tutorial.leaveConfirm')"
      :confirm-text="t('admin.tutorial.discard')"
      :cancel-text="t('common.cancel')"
      danger
      @confirm="answerLeave(true)"
    @cancel="answerLeave(false)"
    />
  </AppLayout>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { onBeforeRouteLeave } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAppStore } from '@/stores/app'
import { adminAPI } from '@/api/admin'
import { formatDateTime } from '@/utils/format'
import { extractApiErrorMessage } from '@/utils/apiError'
import AppLayout from '@/components/layout/AppLayout.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import TutorialMarkdownEditor from '@/components/admin/tutorial/TutorialMarkdownEditor.vue'
import MarkdownSourceEditor from '@/components/admin/tutorial/MarkdownSourceEditor.vue'

const PAGE_SLUG = 'tutorial'

const { t } = useI18n()
const appStore = useAppStore()

type EditorMode = 'visual' | 'source'
const mode = ref<EditorMode>('visual')

const content = ref('')
const savedContent = ref('')
const updatedAt = ref('')
const saving = ref(false)
const loadFailed = ref(false)
const uploading = ref(0)

const dirty = computed(() => content.value !== savedContent.value)

// ===== Load / save =====

function isNotFound(error: unknown): boolean {
  return (error as { status?: number } | null)?.status === 404
}

async function loadPage() {
  try {
    const page = await adminAPI.pages.getContent(PAGE_SLUG)
    content.value = page.content_md
    savedContent.value = content.value
    updatedAt.value = page.updated_at || ''
  } catch (error) {
    if (isNotFound(error)) return
    // Saving from an editor that never loaded its content would overwrite the page blindly.
    loadFailed.value = true
    appStore.showError(t('admin.tutorial.loadFailed'))
  }
}

async function save() {
  if (!dirty.value || saving.value) return
  const submitted = content.value
  saving.value = true
  try {
    const page = await adminAPI.pages.updateContent(PAGE_SLUG, submitted)
    // Compare against what was sent, so typing during the request stays unsaved.
    savedContent.value = submitted
    updatedAt.value = page.updated_at || updatedAt.value
    appStore.showSuccess(t('admin.tutorial.saved'))
  } catch (error) {
    appStore.showError(extractApiErrorMessage(error, t('admin.tutorial.saveFailed')))
  } finally {
    saving.value = false
  }
}

function discardChanges() {
  content.value = savedContent.value
}

// ===== Unsaved changes guard =====

const showLeaveDialog = ref(false)
let resolveLeave: ((leave: boolean) => void) | null = null

onBeforeRouteLeave(() => {
  if (!dirty.value) return true
  showLeaveDialog.value = true
  return new Promise<boolean>((resolve) => { resolveLeave = resolve })
})

function answerLeave(leave: boolean) {
  showLeaveDialog.value = false
  resolveLeave?.(leave)
  resolveLeave = null
}

function onGlobalKeydown(event: KeyboardEvent) {
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
    event.preventDefault()
    void save()
  }
}

onMounted(() => {
  void loadPage()
  window.addEventListener('keydown', onGlobalKeydown)
})

onUnmounted(() => window.removeEventListener('keydown', onGlobalKeydown))
</script>
