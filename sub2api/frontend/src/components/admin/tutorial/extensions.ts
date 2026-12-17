/**
 * Editor setup for the visual tutorial editor.
 *
 * Content goes in and out as Markdown through @tiptap/markdown, which parses
 * with the same `marked` instance the user page renders with, so both sides
 * agree on what the Markdown means.
 */

import { Extension, type Extensions } from '@tiptap/vue-3'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { StarterKit } from '@tiptap/starter-kit'
import { Code } from '@tiptap/extension-code'
import { Image } from '@tiptap/extension-image'
import { Placeholder } from '@tiptap/extension-placeholder'
import { TableKit } from '@tiptap/extension-table'
import { Markdown } from '@tiptap/markdown'
import { marked } from 'marked'

export interface TutorialEditorOptions {
  placeholder: () => string
  /** Uploads image files pasted or dropped into the editor; `position` is where a file was dropped. */
  uploadImages: (files: File[], position?: number) => void
}

interface UploadOptions {
  uploadImages: TutorialEditorOptions['uploadImages']
}

const ImageUpload = Extension.create<UploadOptions>({
  name: 'tutorialImageUpload',

  addOptions: () => ({ uploadImages: () => {} }),

  addProseMirrorPlugins() {
    const { uploadImages } = this.options
    // Browsers drop image files on the floor inside an editor, so they are uploaded instead.
    return [
      new Plugin({
        key: new PluginKey('tutorialImageUpload'),
        props: {
          handlePaste(_view, event) {
            const files = imageFiles(event.clipboardData)
            if (!files) return false
            uploadImages(files)
            return true
          },
          handleDrop(view, event, _slice, moved) {
            const files = imageFiles(event.dataTransfer)
            if (!files || moved) return false
            uploadImages(files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
            return true
          },
        },
      }),
    ]
  },
})

function imageFiles(data: DataTransfer | null): File[] | null {
  const files = Array.from(data?.files ?? []).filter((file) => file.type.startsWith('image/'))
  return files.length ? files : null
}

export function createTutorialExtensions(options: TutorialEditorOptions): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      link: { openOnClick: false },
      // Markdown has no way to write underline.
      underline: false,
      code: false,
    }),
    // Inline code may sit inside links and emphasis: [`code`](url) is common in tutorials.
    Code.extend({ excludes: '' }),
    TableKit.configure({ table: { resizable: false } }),
    Image.configure({ inline: false, allowBase64: false }),
    Placeholder.configure({ placeholder: options.placeholder }),
    ImageUpload.configure({ uploadImages: options.uploadImages }),
    Markdown.configure({ marked }),
  ]
}
