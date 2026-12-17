<template>
  <div class="tutorial-editor flex min-h-0 flex-1 flex-col">
    <div
      class="flex flex-wrap items-center gap-1 border-b border-gray-200 px-3 py-2 dark:border-dark-600"
      role="toolbar"
      :aria-label="t('admin.tutorial.editorLabel')"
    >
      <EditorToolbarButton
        :label="t('admin.tutorial.undo')"
        :disabled="!canUndo"
        @click="editor?.chain().focus().undo().run()"
      />
      <EditorToolbarButton
        :label="t('admin.tutorial.redo')"
        :disabled="!canRedo"
        @click="editor?.chain().focus().redo().run()"
      />
      <span class="mx-1 h-5 w-px bg-gray-200 dark:bg-dark-600" aria-hidden="true"></span>

      <select
        class="input h-8 w-auto py-1 text-xs"
        :value="blockType"
        :aria-label="t('admin.tutorial.blockType')"
        @change="onBlockTypeChange"
      >
        <option value="paragraph">{{ t('admin.tutorial.paragraph') }}</option>
        <option v-for="level in HEADING_LEVELS" :key="level" :value="String(level)">
          {{ t('admin.tutorial.heading', { level }) }}
        </option>
      </select>
      <EditorToolbarButton
        v-for="mark in MARKS"
        :key="mark.name"
        :label="t(mark.label)"
        :active="isActive(mark.name)"
        @click="editor?.chain().focus().toggleMark(mark.name).run()"
      />
      <EditorToolbarButton
        :label="t('admin.tutorial.link')"
        :active="isActive('link')"
        @click="startLink"
      />
      <span class="mx-1 h-5 w-px bg-gray-200 dark:bg-dark-600" aria-hidden="true"></span>

      <EditorToolbarButton
        v-for="block in BLOCKS"
        :key="block.name"
        :label="t(block.label)"
        :active="isActive(block.name)"
        @click="editor && block.toggle(editor.chain().focus()).run()"
      />
      <span class="mx-1 h-5 w-px bg-gray-200 dark:bg-dark-600" aria-hidden="true"></span>

      <EditorToolbarButton
        :label="t('admin.tutorial.table')"
        @click="editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()"
      />
      <EditorToolbarButton
        :label="t('admin.tutorial.image')"
        :active="isActive('image')"
        @click="pickImages"
      />
      <EditorToolbarButton
        :label="t('admin.tutorial.divider')"
        @click="editor?.chain().focus().setHorizontalRule().run()"
      />
    </div>

    <!-- What the selected object can do: an image can be replaced, a table edited row by row. -->
    <div
      v-if="entered && (isActive('image') || isActive('table'))"
      class="flex flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-1.5 text-xs text-gray-600 dark:border-dark-600 dark:text-dark-300"
    >
      <template v-if="isActive('image')">
        <span>{{ t('admin.tutorial.imageSelected') }}</span>
        <button type="button" class="btn btn-secondary btn-sm" @click="pickImages">
          {{ t('admin.tutorial.replaceImage') }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="editor?.chain().focus().deleteSelection().run()">
          {{ t('admin.tutorial.deleteImage') }}
        </button>
      </template>
      <template v-if="isActive('table')">
        <span>{{ t('admin.tutorial.tableSelected') }}</span>
        <button type="button" class="btn btn-secondary btn-sm" @click="editor?.chain().focus().addRowAfter().run()">
          {{ t('admin.tutorial.addRow') }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="editor?.chain().focus().deleteRow().run()">
          {{ t('admin.tutorial.deleteRow') }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="editor?.chain().focus().addColumnAfter().run()">
          {{ t('admin.tutorial.addColumn') }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="editor?.chain().focus().deleteColumn().run()">
          {{ t('admin.tutorial.deleteColumn') }}
        </button>
        <button type="button" class="btn btn-secondary btn-sm" @click="editor?.chain().focus().deleteTable().run()">
          {{ t('admin.tutorial.deleteTable') }}
        </button>
      </template>
    </div>

    <form
      v-if="linkEditing"
      class="flex flex-wrap items-center gap-2 border-b border-gray-200 px-3 py-2 dark:border-dark-600"
      @submit.prevent="applyLink"
      @keydown.esc="linkEditing = false"
    >
      <label for="tutorial-link-url" class="text-xs text-gray-600 dark:text-dark-300">
        {{ t('admin.tutorial.linkUrl') }}
      </label>
      <input
        id="tutorial-link-url"
        v-model="linkUrl"
        type="text"
        class="input h-8 min-w-48 flex-1 py-1 text-sm"
        :placeholder="t('admin.tutorial.linkPlaceholder')"
      />
      <button type="submit" class="btn btn-primary btn-sm">{{ t('common.apply') }}</button>
      <button
        v-if="isActive('link')"
        type="button"
        class="btn btn-secondary btn-sm"
        @click="unsetLink"
      >
        {{ t('admin.tutorial.removeLink') }}
      </button>
      <button type="button" class="btn btn-secondary btn-sm" @click="linkEditing = false">
        {{ t('common.cancel') }}
      </button>
    </form>

    <!-- The content is styled with the same stylesheet as the user page. -->
    <EditorContent
      :editor="editor"
      class="min-h-[60vh] flex-1 overflow-auto px-6 py-4 md:px-8 lg:min-h-0"
    />
    <input
      ref="fileInput"
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      multiple
      class="hidden"
      data-testid="tutorial-image-input"
      @change="onImagesChosen"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { NodeSelection } from '@tiptap/pm/state'
import { EditorContent, useEditor, type ChainedCommands } from '@tiptap/vue-3'
import { useI18n } from 'vue-i18n'
import { adminAPI } from '@/api/admin'
import { useAppStore } from '@/stores/app'
import { buildPageImageUrl, resolvePageImages, toStoredMarkdown } from '@/utils/markdownPage'
import { createTutorialExtensions } from './extensions'
import EditorToolbarButton from './EditorToolbarButton.vue'
import '@/styles/markdown-page.css'

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const HEADING_LEVELS = [1, 2, 3, 4] as const
const MARKS = [
  { name: 'bold', label: 'admin.tutorial.bold' },
  { name: 'italic', label: 'admin.tutorial.italic' },
  { name: 'strike', label: 'admin.tutorial.strike' },
  { name: 'code', label: 'admin.tutorial.inlineCode' },
] as const
const BLOCKS: Array<{ name: string; label: string; toggle: (chain: ChainedCommands) => ChainedCommands }> = [
  { name: 'bulletList', label: 'admin.tutorial.bulletList', toggle: (chain) => chain.toggleBulletList() },
  { name: 'orderedList', label: 'admin.tutorial.orderedList', toggle: (chain) => chain.toggleOrderedList() },
  { name: 'blockquote', label: 'admin.tutorial.blockquote', toggle: (chain) => chain.toggleBlockquote() },
  { name: 'codeBlock', label: 'admin.tutorial.codeBlock', toggle: (chain) => chain.toggleCodeBlock() },
]

const props = defineProps<{
  slug: string
  /** Markdown as stored on the server. */
  modelValue: string
}>()
const emit = defineEmits<{
  (event: 'update:modelValue', markdown: string): void
  (event: 'uploading', count: number): void
}>()

const { t } = useI18n()
const appStore = useAppStore()

const revision = ref(0)
const uploading = ref(0)
const linkEditing = ref(false)
const linkUrl = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
let lastEmitted = props.modelValue

const editor = useEditor({
  extensions: createTutorialExtensions({
    placeholder: () => t('admin.tutorial.editorPlaceholder'),
    uploadImages: insertImages,
  }),
  content: resolvePageImages(props.slug, props.modelValue),
  contentType: 'markdown',
  editorProps: {
    attributes: { class: 'markdown-page-content', spellcheck: 'false' },
    // Loading content also sets a selection, so "entered" is tied to real input instead.
    handleDOMEvents: {
      mousedown: () => { entered.value = true; return false },
      keydown: () => { entered.value = true; return false },
      paste: () => { entered.value = true; return false },
      drop: () => { entered.value = true; return false },
    },
  },
  onUpdate: ({ editor }) => {
    lastEmitted = toStoredMarkdown(props.slug, editor.getMarkdown())
    emit('update:modelValue', lastEmitted)
  },
  onTransaction: () => {
    revision.value++
  },
})

// The toolbar reads editor state, which Vue does not track, so it re-reads after every transaction.
const isActive = (name: string): boolean => {
  void revision.value
  return editor.value?.isActive(name) ?? false
}
// The table and image actions make sense only once the user has clicked into the content;
// focus alone is not reliable (the window may lose focus while the caret stays).
const entered = ref(false)
const canUndo = computed(() => {
  void revision.value
  return editor.value?.can().undo() ?? false
})
const canRedo = computed(() => {
  void revision.value
  return editor.value?.can().redo() ?? false
})
const blockType = computed(() => {
  void revision.value
  return String(HEADING_LEVELS.find((level) => editor.value?.isActive('heading', { level })) ?? 'paragraph')
})

function onBlockTypeChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  const chain = editor.value?.chain().focus()
  if (!chain) return
  const level = HEADING_LEVELS.find((candidate) => String(candidate) === value)
  if (value === 'paragraph') chain.setParagraph().run()
  else if (level) chain.setHeading({ level }).run()
}

watch(
  () => props.modelValue,
  (markdown) => {
    if (!editor.value || markdown === lastEmitted) return
    lastEmitted = markdown
    editor.value.commands.setContent(resolvePageImages(props.slug, markdown), {
      contentType: 'markdown',
      emitUpdate: false,
    })
  },
)

// ===== Links =====

function startLink() {
  linkUrl.value = String(editor.value?.getAttributes('link').href ?? '')
  linkEditing.value = true
  void nextTick(() => document.getElementById('tutorial-link-url')?.focus())
}

function applyLink() {
  const href = linkUrl.value.trim()
  const chain = editor.value?.chain().focus().extendMarkRange('link')
  if (!chain) return
  // The link extension drops addresses without a scheme, so assume the usual one.
  const target = /^[a-z][a-z0-9+.-]*:/i.test(href) || /^[#/]/.test(href) ? href : `https://${href}`
  if (href) chain.setLink({ href: target }).run()
  else chain.unsetLink().run()
  linkEditing.value = false
}

function unsetLink() {
  editor.value?.chain().focus().extendMarkRange('link').unsetLink().run()
  linkEditing.value = false
}

// ===== Images =====

function pickImages() {
  fileInput.value?.click()
}

function onImagesChosen(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files?.length) void insertImages(Array.from(input.files))
  input.value = ''
}

async function insertImages(files: File[], position?: number) {
  // A selected image is replaced in place; otherwise the new images are inserted.
  const replaced = editor.value?.isActive('image') ? getImageSelection() : undefined
  let previousSrc: string | undefined
  for (const file of files) {
    if (!IMAGE_TYPES.has(file.type) || file.size > MAX_IMAGE_BYTES) {
      appStore.showError(t('admin.tutorial.uploadFailed'))
      continue
    }
    uploading.value++
    emit('uploading', uploading.value)
    try {
      const { filename } = await adminAPI.pages.uploadImage(props.slug, file)
      const src = buildPageImageUrl(props.slug, filename)
      const image = { type: 'image', attrs: { src, alt: file.name.replace(/\.[^.]+$/, '') } }
      if (replaced) {
        // Keep the caption and position; only the picture changes.
        const attrs = { ...replaced.attrs, src, alt: image.attrs.alt }
        editor.value?.chain().insertContentAt({ from: replaced.from, to: replaced.to }, { type: 'image', attrs }).run()
      } else if (previousSrc === undefined) {
        // Files dropped together land one after another.
        if (position === undefined) editor.value?.chain().focus().setImage(image.attrs).run()
        else editor.value?.chain().insertContentAt(position, image).run()
      } else {
        const after = positionAfter(previousSrc)
        if (after !== undefined) editor.value?.chain().insertContentAt(after, image).run()
      }
      previousSrc = src
    } catch {
      appStore.showError(t('admin.tutorial.uploadFailed'))
    } finally {
      uploading.value--
      emit('uploading', uploading.value)
    }
  }
}

/** Position and attributes of the image node the user selected. */
function getImageSelection(): { from: number; to: number; attrs: Record<string, unknown> } | undefined {
  const selection = editor.value?.state.selection
  if (!(selection instanceof NodeSelection)) return undefined
  return { from: selection.from, to: selection.to, attrs: { ...selection.node.attrs } }
}

function positionAfter(src: string): number | undefined {
  let after: number | undefined
  editor.value?.state.doc.descendants((node, pos) => {
    if (after === undefined && node.type.name === 'image' && node.attrs.src === src) after = pos + node.nodeSize
  })
  return after
}
</script>

<style scoped>
/* The editor content reuses the user page styles; these only cover what editing needs on top. */
.tutorial-editor :deep(.ProseMirror) {
  @apply min-h-full outline-none;
}
.tutorial-editor :deep(li > p),
.tutorial-editor :deep(td > p),
.tutorial-editor :deep(th > p) {
  margin: 0;
}
.tutorial-editor :deep(p.is-editor-empty:first-child::before) {
  content: attr(data-placeholder);
  @apply float-left h-0 text-gray-400 dark:text-dark-500;
  pointer-events: none;
}
.tutorial-editor :deep(.ProseMirror-selectednode) {
  @apply rounded-lg outline-2 outline-offset-4 outline-primary-500;
  /* Tailwind's outline width and colour utilities leave the style unset. */
  outline-style: solid;
}
.tutorial-editor :deep(.tableWrapper) {
  @apply overflow-x-auto;
}
.tutorial-editor :deep(.selectedCell) {
  position: relative;
}
.tutorial-editor :deep(.selectedCell::after) {
  content: '';
  position: absolute;
  inset: 0;
  background: rgba(59, 130, 246, 0.15);
  pointer-events: none;
}
</style>
