import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MarkdownSourceEditor from '../MarkdownSourceEditor.vue'

const { uploadImage, showError } = vi.hoisted(() => ({ uploadImage: vi.fn(), showError: vi.fn() }))

vi.mock('@/api/admin', () => ({ adminAPI: { pages: { uploadImage } } }))
vi.mock('@/stores/app', () => ({ useAppStore: () => ({ showError }) }))
vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: (key: string) => key }),
}))

enableAutoUnmount(afterEach)

const CONTENT = '# Hello\n\n![shot](shot.png)'
const imageFile = (type = 'image/png') => new File(['bytes'], 'shot.png', { type })
// Real DataTransferItem for an image file, as the browser exposes it on paste.
const imageItem = (file: File) => ({ kind: 'file', type: file.type, getAsFile: () => file })

let wrapper: ReturnType<typeof mountEditor>
function mountEditor(modelValue = CONTENT) {
  wrapper = mount(MarkdownSourceEditor, {
    attachTo: document.body,
    props: { slug: 'tutorial', modelValue, 'onUpdate:modelValue': (markdown: string) => wrapper.setProps({ modelValue: markdown }) },
  })
  return wrapper
}
const textarea = () => wrapper.get('textarea').element as HTMLTextAreaElement

async function transfer(type: 'paste' | 'drop', data: Record<string, unknown>) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: data })
  textarea().dispatchEvent(event)
  await flushPromises()
  return event
}

describe('Markdown source editor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    uploadImage.mockResolvedValue({ filename: 'a1b2c3d4e5f60718.png' })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows the Markdown source and emits what is typed', async () => {
    mountEditor()
    expect(textarea().value).toBe(CONTENT)
    expect(wrapper.get('textarea').attributes('spellcheck')).toBe('false')

    await wrapper.get('textarea').setValue('# Edited')
    expect(wrapper.emitted('update:modelValue')!.at(-1)![0]).toBe('# Edited')
  })

  it('inserts two spaces at the caret on Tab without leaving the field', async () => {
    mountEditor()
    const el = textarea()
    await wrapper.get('textarea').setValue('- item')
    el.focus()
    el.setSelectionRange(2, 2)

    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    el.dispatchEvent(tab)
    await flushPromises()

    expect(tab.defaultPrevented).toBe(true)
    expect(el.value).toBe('-   item')
    expect(el.selectionStart).toBe(4)
    expect(document.activeElement).toBe(el)
  })

  it('keeps the keyboard meaning of Tab when text is selected or Shift is held', async () => {
    mountEditor()
    const el = textarea()
    await wrapper.get('textarea').setValue('abc')
    el.setSelectionRange(0, 2)
    const plain = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    el.dispatchEvent(plain)
    await flushPromises()
    expect(plain.defaultPrevented).toBe(false)

    el.setSelectionRange(3, 3)
    const shifted = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true })
    el.dispatchEvent(shifted)
    await flushPromises()
    expect(shifted.defaultPrevented).toBe(false)
    expect(el.value).toBe('abc')
  })

  it('uploads a pasted image and inserts its reference at the caret', async () => {
    mountEditor()
    const el = textarea()
    await wrapper.get('textarea').setValue('ab\ncd')
    el.setSelectionRange(1, 1)
    const file = imageFile()

    const paste = await transfer('paste', { items: [{ kind: 'string', type: 'text/plain' }, imageItem(file)] })

    expect(paste.defaultPrevented).toBe(true)
    expect(uploadImage).toHaveBeenCalledWith('tutorial', file)
    const reference = '![a1b2c3d4e5f60718](a1b2c3d4e5f60718.png)'
    expect(el.value).toBe(`a${reference}b\ncd`)
    expect(el.selectionStart).toBe(1 + reference.length)
    expect(wrapper.emitted('update:modelValue')!.at(-1)![0]).toBe(`a${reference}b\ncd`)
  })

  it('leaves a plain text paste to the browser', async () => {
    mountEditor()

    const paste = await transfer('paste', { items: [{ kind: 'string', type: 'text/plain' }] })

    expect(paste.defaultPrevented).toBe(false)
    expect(uploadImage).not.toHaveBeenCalled()
  })

  it('uploads every pasted image in order and reports progress', async () => {
    const pending: ((value: { filename: string }) => void)[] = []
    uploadImage.mockImplementation(() => new Promise((resolve) => { pending.push(resolve) }))
    mountEditor()
    const el = textarea()
    await wrapper.get('textarea').setValue('ab\ncd')
    el.setSelectionRange(1, 1)
    const first = imageFile()
    const second = imageFile('image/jpeg')

    await transfer('paste', { items: [{ kind: 'string', type: 'text/html' }, imageItem(first), imageItem(second)] })
    expect(uploadImage).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('uploading')!.at(-1)![0]).toBe(1)

    pending[0]({ filename: '1111111111111111.png' })
    await flushPromises()
    expect(uploadImage).toHaveBeenNthCalledWith(2, 'tutorial', second)

    pending[1]({ filename: '2222222222222222.png' })
    await flushPromises()
    expect(wrapper.emitted('uploading')!.at(-1)![0]).toBe(0)
    expect(el.value).toBe('a![1111111111111111](1111111111111111.png)![2222222222222222](2222222222222222.png)b\ncd')
  })

  it('inserts the image at the caret as it is now when typing moved it during the upload', async () => {
    let finishUpload!: (value: { filename: string }) => void
    uploadImage.mockReturnValueOnce(new Promise((resolve) => { finishUpload = resolve }))
    mountEditor()
    const el = textarea()
    el.focus()
    await wrapper.get('textarea').setValue('ab\ncd')
    el.setSelectionRange(1, 1)

    await transfer('paste', { items: [imageItem(imageFile())] })
    el.setSelectionRange(5, 5)
    finishUpload({ filename: 'a1b2c3d4e5f60718.png' })
    await flushPromises()

    expect(el.value).toBe('ab\ncd![a1b2c3d4e5f60718](a1b2c3d4e5f60718.png)')
  })

  it('reports a pasted image that cannot be uploaded instead of ignoring it', async () => {
    mountEditor()
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' })

    const paste = await transfer('paste', { items: [imageItem(svg)] })

    expect(paste.defaultPrevented).toBe(true)
    expect(uploadImage).not.toHaveBeenCalled()
    expect(showError).toHaveBeenCalledWith('admin.tutorial.uploadFailed')
    expect(wrapper.emitted('uploading')).toBeUndefined()
  })

  it('uploads a dropped image and rejects other dropped files', async () => {
    mountEditor()
    const el = textarea()
    el.setSelectionRange(0, 0)
    const file = imageFile('image/webp')

    const dragOver = await transfer('dragover', { types: ['Files'], files: [file] })
    const drop = await transfer('drop', { types: ['Files'], files: [file] })

    expect(dragOver.defaultPrevented).toBe(true)
    expect(drop.defaultPrevented).toBe(true)
    expect(uploadImage).toHaveBeenCalledWith('tutorial', file)
    expect(el.value.startsWith('![a1b2c3d4e5f60718](a1b2c3d4e5f60718.png)')).toBe(true)

    await transfer('drop', { types: ['Files'], files: [new File(['text'], 'notes.txt', { type: 'text/plain' })] })
    expect(uploadImage).toHaveBeenCalledTimes(1)
    expect(showError).toHaveBeenCalledWith('admin.tutorial.uploadFailed')
  })

  it('reports a failed image upload and leaves the content alone', async () => {
    uploadImage.mockRejectedValueOnce({ status: 413, message: 'Image too large' })
    mountEditor()
    const el = textarea()
    const before = el.value

    await transfer('paste', { items: [imageItem(imageFile())] })

    expect(el.value).toBe(before)
    expect(showError).toHaveBeenCalledWith('admin.tutorial.uploadFailed')
  })
})
