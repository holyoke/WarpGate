import { enableAutoUnmount, flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import TutorialMarkdownEditor from '../TutorialMarkdownEditor.vue'

const { uploadImage, showError } = vi.hoisted(() => ({ uploadImage: vi.fn(), showError: vi.fn() }))

vi.mock('@/api/admin', () => ({ adminAPI: { pages: { uploadImage } } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError }) }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => (params ? `${key}${JSON.stringify(params)}` : key) }),
}))
vi.mock('@/api/client', () => ({ buildApiUrl: (path: string) => `/api/v1${path}` }))

enableAutoUnmount(afterEach)

// Text positions in this document: "标题" at 1, "正文" at 5.
const CONTENT = '# 标题\n\n正文\n\n![原图](shot.png)\n\n| a | b |\n| --- | --- |\n| 1 | 2 |'
const imageFile = (type = 'image/png') => new File(['bytes'], 'shot.png', { type })
/** jsdom has no layout to click on, so the browser's click is dispatched on the element. */
const click = async (element: VueWrapper) => {
  element.element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flushPromises()
}

let wrapper: ReturnType<typeof mountEditor>
function mountEditor(modelValue = CONTENT) {
  wrapper = mount(TutorialMarkdownEditor, {
    attachTo: document.body,
    props: { slug: 'tutorial', modelValue, 'onUpdate:modelValue': (markdown: string) => wrapper.setProps({ modelValue: markdown }) },
  })
  return wrapper
}
const editor = (): Editor => (wrapper.get('.ProseMirror').element as HTMLElement & { editor: Editor }).editor
const button = (label: string) => wrapper.findAll('button').find((item) => item.text() === label)!
const emittedMarkdown = () => wrapper.emitted('update:modelValue')!.at(-1)![0] as string

/** The image and table actions appear after the user has clicked into the editor. */
async function enterEditor() {
  await wrapper.get('.ProseMirror').trigger('mousedown')
  await flushPromises()
}

async function selectImage(index = 0) {
  let position: number | undefined
  let current = -1
  editor().state.doc.descendants((node, pos) => {
    if (node.type.name === 'image' && ++current === index) position = pos
  })
  editor().commands.setNodeSelection(position!)
  await flushPromises()
}

async function paste(files: File[], text?: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      getData: () => '',
      files,
      items: [
        ...(text ? [{ kind: 'string', type: 'text/plain' }] : []),
        ...files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file })),
      ],
    },
  })
  wrapper.get('.ProseMirror').element.dispatchEvent(event)
  await flushPromises()
}

async function chooseImages(...files: File[]) {
  const input = wrapper.get('[data-testid="tutorial-image-input"]')
  Object.defineProperty(input.element, 'files', { value: files, configurable: true })
  await input.trigger('change')
  await flushPromises()
}

describe('visual tutorial editor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    uploadImage.mockResolvedValue({ filename: 'a1b2c3d4e5f60718.png' })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('renders the Markdown as an editable page with the user page stylesheet', async () => {
    wrapper = mountEditor()
    await flushPromises()

    const root = wrapper.get('.ProseMirror')
    expect(root.classes()).toContain('markdown-page-content')
    expect(root.attributes('contenteditable')).toBe('true')
    expect(root.get('h1').text()).toBe('标题')
    expect(root.get('img').attributes('src')).toBe('/api/v1/pages/tutorial/images/shot.png')
    expect(root.get('table').exists()).toBe(true)
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('emits Markdown with page images as file names when the content is edited', async () => {
    wrapper = mountEditor()
    await flushPromises()

    editor().commands.insertContentAt(1, { type: 'paragraph', content: [{ type: 'text', text: '新段落' }] })
    await flushPromises()

    expect(emittedMarkdown()).toContain('新段落')
    expect(emittedMarkdown()).toContain('![原图](shot.png)')
    expect(emittedMarkdown()).not.toContain('/api/v1/pages')
  })

  it('applies marks and blocks from the toolbar', async () => {
    wrapper = mountEditor()
    await flushPromises()
    editor().commands.setTextSelection({ from: 5, to: 7 })
    await flushPromises()

    await click(button('admin.tutorial.bold'))
    expect(editor().getHTML()).toContain('<strong>正文</strong>')
    expect(button('admin.tutorial.bold').attributes('aria-pressed')).toBe('true')

    await click(button('admin.tutorial.blockquote'))
    expect(editor().getHTML()).toContain('<blockquote>')
  })

  it('changes the block type from the select box', async () => {
    wrapper = mountEditor()
    await flushPromises()
    editor().commands.setTextSelection({ from: 5, to: 7 })
    await flushPromises()

    await wrapper.get('select').setValue('2')
    expect(editor().getHTML()).toContain('<h2>正文</h2>')
    expect(wrapper.get('select').element as HTMLSelectElement).toHaveProperty('value', '2')
  })

  it('inserts a table and offers row actions once the user is inside the editor', async () => {
    wrapper = mountEditor('# 标题')
    await flushPromises()
    expect(wrapper.text()).not.toContain('admin.tutorial.tableSelected')

    editor().commands.insertContentAt(3, { type: 'paragraph' })
    editor().commands.setTextSelection(4)
    await enterEditor()
    await click(button('admin.tutorial.table'))

    expect(wrapper.get('.ProseMirror table').findAll('tr')).toHaveLength(3)
    expect(wrapper.text()).toContain('admin.tutorial.tableSelected')

    await click(button('admin.tutorial.addRow'))
    expect(wrapper.get('.ProseMirror table').findAll('tr')).toHaveLength(4)
  })

  it('sets and removes a link through the link form', async () => {
    wrapper = mountEditor()
    await flushPromises()
    editor().commands.setTextSelection({ from: 5, to: 7 })
    await flushPromises()

    await click(button('admin.tutorial.link'))
    await wrapper.get('#tutorial-link-url').setValue('example.com/guide')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(editor().getHTML()).toContain('<a target="_blank" rel="noopener noreferrer nofollow" href="https://example.com/guide">正文</a>')

    await click(button('admin.tutorial.link'))
    await click(button('admin.tutorial.removeLink'))
    expect(editor().getHTML()).not.toContain('<a ')
  })

  it('replaces the selected image in place', async () => {
    wrapper = mountEditor()
    await flushPromises()
    await enterEditor()
    await selectImage()
    expect(wrapper.text()).toContain('admin.tutorial.imageSelected')

    await chooseImages(imageFile())
    expect(uploadImage).toHaveBeenCalledTimes(1)

    const images = wrapper.findAll('.ProseMirror img')
    expect(images).toHaveLength(1)
    expect(images[0].attributes('src')).toBe('/api/v1/pages/tutorial/images/a1b2c3d4e5f60718.png')
    expect(emittedMarkdown()).toContain('![shot](a1b2c3d4e5f60718.png)')
  })

  it('deletes the selected image', async () => {
    wrapper = mountEditor()
    await flushPromises()
    await enterEditor()
    await selectImage()

    await click(button('admin.tutorial.deleteImage'))
    expect(wrapper.findAll('.ProseMirror img')).toHaveLength(0)
    expect(emittedMarkdown()).not.toContain('shot.png')
  })

  it('inserts a chosen image at the caret when no image is selected', async () => {
    wrapper = mountEditor('# 标题')
    await flushPromises()
    editor().commands.focus('end')

    await chooseImages(imageFile('image/jpeg'))
    expect(wrapper.get('.ProseMirror img').attributes('src')).toBe('/api/v1/pages/tutorial/images/a1b2c3d4e5f60718.png')
  })

  it('uploads pasted images one after another and reports progress', async () => {
    wrapper = mountEditor('# 标题\n\n正文')
    await flushPromises()
    const pending: ((value: { filename: string }) => void)[] = []
    uploadImage.mockImplementation(() => new Promise((resolve) => { pending.push(resolve) }))
    editor().commands.setTextSelection(1)

    await paste([imageFile(), imageFile('image/jpeg')])
    expect(wrapper.emitted('uploading')!.at(-1)![0]).toBe(1)
    expect(uploadImage).toHaveBeenCalledTimes(1)

    pending[0]({ filename: '1111111111111111.png' })
    await flushPromises()
    expect(uploadImage).toHaveBeenCalledTimes(2)

    pending[1]({ filename: '2222222222222222.jpg' })
    await flushPromises()
    expect(wrapper.emitted('uploading')!.at(-1)![0]).toBe(0)

    const markdown = emittedMarkdown()
    expect(markdown.indexOf('1111111111111111.png')).toBeLessThan(markdown.indexOf('2222222222222222.jpg'))
  })

  it('leaves a text paste to the editor and ignores files that are not images', async () => {
    wrapper = mountEditor('# 标题')
    await flushPromises()

    await paste([], 'plain')
    expect(uploadImage).not.toHaveBeenCalled()

    await paste([new File(['x'], 'notes.txt', { type: 'text/plain' })])
    expect(uploadImage).not.toHaveBeenCalled()
  })

  it('reports a failed upload and leaves the content alone', async () => {
    wrapper = mountEditor()
    await flushPromises()
    uploadImage.mockRejectedValueOnce({ status: 413, message: 'Image too large' })

    await chooseImages(imageFile())

    expect(showError).toHaveBeenCalledWith('admin.tutorial.uploadFailed')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
    expect(wrapper.emitted('uploading')!.at(-1)![0]).toBe(0)
  })

  it('takes content replaced from outside as the new document', async () => {
    wrapper = mountEditor('# 旧内容')
    await flushPromises()

    await wrapper.setProps({ modelValue: '# 新内容' })
    await nextTick()
    await flushPromises()

    expect(editor().getHTML()).toContain('<h1>新内容</h1>')
  })
})
