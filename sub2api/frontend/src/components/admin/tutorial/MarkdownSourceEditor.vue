<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <label for="tutorial-editor" class="input-label">{{ t('admin.tutorial.editorLabel') }}</label>
    <textarea
      id="tutorial-editor"
      ref="editor"
      :value="modelValue"
      class="input mb-2 h-[60vh] resize-y font-mono text-sm leading-relaxed lg:h-auto lg:min-h-0 lg:flex-1 lg:resize-none"
      spellcheck="false"
      @input="onInput"
      @keydown.tab="onTab"
      @paste="onPaste"
      @dragover="onDragOver"
      @drop="onDrop"
    ></textarea>
    <p class="input-hint">{{ t('admin.tutorial.uploadHint') }}</p>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/stores/app'

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

type SelectionRange = { start: number; end: number }

const props = defineProps<{
  slug: string
  modelValue: string
}>()
const emit = defineEmits<{
  (event: 'update:modelValue', markdown: string): void
  (event: 'uploading', count: number): void
}>()

const { t } = useI18n()
const appStore = useAppStore()
const editor = ref<HTMLTextAreaElement | null>(null)
const uploading = ref(0)

function onInput(event: Event) {
  emit('update:modelValue', (event.target as HTMLTextAreaElement).value)
}

function currentSelection(): SelectionRange | null {
  const el = editor.value
  return el ? { start: el.selectionStart, end: el.selectionEnd } : null
}

function insertAtCursor(text: string, range: SelectionRange | null = currentSelection()) {
  const el = editor.value
  if (!el || !range) return
  const max = el.value.length
  const start = Math.min(range.start, max)
  const end = Math.min(range.end, max)
  el.focus()
  el.setSelectionRange(start, end)
  // insertText keeps the browser's undo history; assigning the value would clear it.
  if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, text)) return
  emit('update:modelValue', el.value.slice(0, start) + text + el.value.slice(end))
  void nextTick(() => el.setSelectionRange(start + text.length, start + text.length))
}

function onTab(event: KeyboardEvent) {
  const el = editor.value
  // With an active selection Tab keeps its keyboard-navigation meaning.
  if (event.shiftKey || !el || el.selectionStart !== el.selectionEnd) return
  event.preventDefault()
  insertAtCursor('  ')
}

function supportedImage(item: File | DataTransferItem): File | null {
  const file = 'kind' in item ? (item.kind === 'file' ? item.getAsFile() : null) : item
  return file && IMAGE_TYPES.has(file.type) && file.size <= MAX_IMAGE_BYTES ? file : null
}

function isImageItem(item: File | DataTransferItem): boolean {
  return item.type.startsWith('image/') && (!('kind' in item) || item.kind === 'file')
}

// Called synchronously from the event handler: the browser empties the transfer data once it returns.
function startUpload(items: (File | DataTransferItem)[], range: SelectionRange | null) {
  const images = items.flatMap((item) => supportedImage(item) ?? [])
  if (!images.length) {
    appStore.showError(t('admin.tutorial.uploadFailed'))
    return
  }
  void uploadAndInsertImages(images, range)
}

async function uploadAndInsertImages(images: File[], range: SelectionRange | null) {
  for (const image of images) {
    uploading.value++
    emit('uploading', uploading.value)
    try {
      const { filename } = await adminAPI.pages.uploadImage(props.slug, image)
      // Typing while the image uploads moves the caret, so insert where the caret is now.
      const point = document.activeElement === editor.value ? currentSelection() : range
      const reference = `![${filename.replace(/\.[^.]+$/, '')}](${filename})`
      insertAtCursor(reference, point)
      if (point) range = { start: point.start + reference.length, end: point.start + reference.length }
    } catch {
      appStore.showError(t('admin.tutorial.uploadFailed'))
    } finally {
      uploading.value--
      emit('uploading', uploading.value)
    }
  }
}

function onPaste(event: ClipboardEvent) {
  const items = Array.from(event.clipboardData?.items ?? [])
  if (!items.some(isImageItem)) return
  event.preventDefault()
  startUpload(items, currentSelection())
}

function onDragOver(event: DragEvent) {
  // Without this the browser opens the dropped file instead of letting the editor handle it.
  if (Array.from(event.dataTransfer?.types ?? []).includes('Files')) event.preventDefault()
}

function onDrop(event: DragEvent) {
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (!files.length) return
  event.preventDefault()
  startUpload(files, currentSelection())
}
</script>
