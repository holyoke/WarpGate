import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import type { Editor } from '@tiptap/vue-3'
import TutorialView from '../TutorialView.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'

const {
  getContent,
  updateContent,
  uploadImage,
  showSuccess,
  showError,
  routeLeaveGuard,
} = vi.hoisted(() => ({
  getContent: vi.fn(),
  updateContent: vi.fn(),
  uploadImage: vi.fn(),
  showSuccess: vi.fn(),
  showError: vi.fn(),
  routeLeaveGuard: vi.fn(),
}))

vi.mock('@/api/admin', () => ({
  adminAPI: { pages: { getContent, updateContent, uploadImage } },
}))
vi.mock('@/stores/app', () => ({
  useAppStore: () => ({ showSuccess, showError }),
}))
vi.mock('vue-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-router')>()),
  onBeforeRouteLeave: routeLeaveGuard,
}))
// Mirrors the real translator closely enough to show interpolated values.
const translate = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}${JSON.stringify(params)}` : key

vi.mock('vue-i18n', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue-i18n')>()),
  useI18n: () => ({ t: translate }),
}))
vi.mock('@/api/client', () => ({ buildApiUrl: (path: string) => `/api/v1${path}` }))
vi.mock('@/utils/format', () => ({ formatDateTime: (value: string) => `fmt:${value}` }))

enableAutoUnmount(afterEach)

const page = (contentMD: string, updatedAt = '2026-12-17T08:00:00Z') => ({
  slug: 'tutorial',
  content_md: contentMD,
  updated_at: updatedAt,
  version: 'abc123',
})

const SAMPLE = '# Hello\n\n![shot](shot.png)\n\n| a | b |\n| --- | --- |\n| 1 | 2 |'
const paragraph = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

function mountView() {
  return mount(TutorialView, {
    attachTo: document.body,
    global: { stubs: { AppLayout: { template: '<div><slot /></div>' }, Icon: true } },
  })
}

function button(wrapper: ReturnType<typeof mountView>, label: string) {
  return wrapper.findAll('button').find((item) => item.text() === label)!
}

function tab(wrapper: ReturnType<typeof mountView>, label: string) {
  return wrapper.findAll('[role="tab"]').find((item) => item.text() === label)!
}

/** The visual editor is a ProseMirror instance; tests drive it through its command surface. */
function visualEditor(wrapper: ReturnType<typeof mountView>): Editor {
  return (wrapper.get('.ProseMirror').element as HTMLElement & { editor: Editor }).editor
}

async function editVisually(wrapper: ReturnType<typeof mountView>, text: string) {
  visualEditor(wrapper).commands.insertContentAt(0, paragraph(text))
  await flushPromises()
}

async function switchToSource(wrapper: ReturnType<typeof mountView>) {
  await tab(wrapper, 'admin.tutorial.modeSource').trigger('click')
  await flushPromises()
  return wrapper.get('textarea').element as HTMLTextAreaElement
}

describe('admin tutorial page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getContent.mockResolvedValue(page(SAMPLE))
    updateContent.mockImplementation(async (_slug: string, contentMD: string) => page(contentMD, '2026-12-18T08:00:00Z'))
    uploadImage.mockResolvedValue({ filename: 'a1b2c3d4e5f60718.png' })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('opens in the visual editor with the page content rendered as the user page shows it', async () => {
    const wrapper = mountView()
    await flushPromises()

    expect(getContent).toHaveBeenCalledWith('tutorial')
    expect(tab(wrapper, 'admin.tutorial.modeVisual').attributes('aria-selected')).toBe('true')
    expect(wrapper.find('textarea').exists()).toBe(false)
    const html = visualEditor(wrapper).getHTML()
    expect(html).toContain('<h1>Hello</h1>')
    expect(html).toContain('<img src="/api/v1/pages/tutorial/images/shot.png"')
    expect(html).toContain('<table')
    expect(button(wrapper, 'admin.tutorial.save').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('admin.tutorial.updatedAt{"time":"fmt:2026-12-17T08:00:00Z"}')
  })

  it('starts from empty content when the page does not exist yet', async () => {
    getContent.mockRejectedValue({ status: 404, message: 'page not found' })
    const wrapper = mountView()
    await flushPromises()

    expect(visualEditor(wrapper).getHTML()).toBe('<p></p>')
    expect(showError).not.toHaveBeenCalled()
    expect(button(wrapper, 'admin.tutorial.save').attributes('disabled')).toBeDefined()
  })

  it('refuses to save when the content could not be loaded', async () => {
    getContent.mockRejectedValue({ status: 500, message: 'failed to read page' })
    const wrapper = mountView()
    await flushPromises()
    expect(showError).toHaveBeenCalledWith('admin.tutorial.loadFailed')

    await editVisually(wrapper, 'typed blind')
    expect(button(wrapper, 'admin.tutorial.save').attributes('disabled')).toBeDefined()
  })

  it('keeps save disabled until the content changes, then saves what was edited', async () => {
    const wrapper = mountView()
    await flushPromises()
    const save = button(wrapper, 'admin.tutorial.save')
    expect(save.attributes('disabled')).toBeDefined()
    expect(wrapper.text()).not.toContain('admin.tutorial.unsaved')

    await editVisually(wrapper, 'Edited')
    expect(save.attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('admin.tutorial.unsaved')
    expect(wrapper.text()).toContain('admin.tutorial.discard')

    await save.trigger('click')
    await flushPromises()
    expect(updateContent).toHaveBeenCalledTimes(1)
    const [, savedMarkdown] = updateContent.mock.calls[0]
    expect(savedMarkdown).toContain('Edited')
    expect(savedMarkdown).toContain('![shot](shot.png)')
    expect(showSuccess).toHaveBeenCalledWith('admin.tutorial.saved')
    expect(button(wrapper, 'admin.tutorial.save').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('admin.tutorial.updatedAt{"time":"fmt:2026-12-18T08:00:00Z"}')
  })

  it('saves with Ctrl+S from anywhere on the page and leaves other key combinations alone', async () => {
    const wrapper = mountView()
    await flushPromises()
    await editVisually(wrapper, 'Edited')

    const press = async (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true, ...init })
      window.dispatchEvent(event)
      await flushPromises()
      return event.defaultPrevented
    }

    expect(await press({})).toBe(false)
    expect(await press({ ctrlKey: true, shiftKey: true })).toBe(false)
    expect(updateContent).not.toHaveBeenCalled()

    expect(await press({ ctrlKey: true })).toBe(true)
    expect(updateContent).toHaveBeenCalledTimes(1)
  })

  it('shows a saving label and keeps edits made during the request unsaved', async () => {
    let finishSave!: (value: ReturnType<typeof page>) => void
    updateContent.mockReturnValueOnce(new Promise((resolve) => { finishSave = resolve }))
    const wrapper = mountView()
    await flushPromises()
    await editVisually(wrapper, 'First')

    await button(wrapper, 'admin.tutorial.save').trigger('click')
    await flushPromises()
    expect(button(wrapper, 'admin.tutorial.saving').attributes('disabled')).toBeDefined()

    await editVisually(wrapper, 'more')
    finishSave(page('# First'))
    await flushPromises()

    expect(updateContent).toHaveBeenCalledWith('tutorial', expect.stringContaining('First'))
    expect(wrapper.text()).toContain('admin.tutorial.unsaved')
    expect(button(wrapper, 'admin.tutorial.save').attributes('disabled')).toBeUndefined()
  })

  it('reverts the editor when the changes are discarded', async () => {
    const wrapper = mountView()
    await flushPromises()
    await editVisually(wrapper, 'Changed')

    await button(wrapper, 'admin.tutorial.discard').trigger('click')
    await flushPromises()

    expect(visualEditor(wrapper).getHTML()).not.toContain('Changed')
    expect(visualEditor(wrapper).getHTML()).toContain('<h1>Hello</h1>')
    expect(button(wrapper, 'admin.tutorial.save').attributes('disabled')).toBeDefined()
  })

  it.each([
    [{ status: 400, message: 'Page content too large' }, 'Page content too large'],
    [{}, 'admin.tutorial.saveFailed'],
  ])('reports a failed save with %j', async (error, message) => {
    updateContent.mockRejectedValueOnce(error)
    const wrapper = mountView()
    await flushPromises()
    await editVisually(wrapper, 'Edited')

    await button(wrapper, 'admin.tutorial.save').trigger('click')
    await flushPromises()
    expect(showError).toHaveBeenCalledWith(message)
    expect(wrapper.text()).toContain('admin.tutorial.unsaved')
  })

  it('asks before leaving with unsaved changes', async () => {
    const wrapper = mountView()
    await flushPromises()
    expect(routeLeaveGuard).toHaveBeenCalledTimes(1)
    const leaveGuard = routeLeaveGuard.mock.calls[0][0] as () => boolean | Promise<boolean>

    expect(leaveGuard()).toBe(true)
    const dialog = wrapper.findComponent(ConfirmDialog)
    expect(dialog.props('show')).toBe(false)

    await editVisually(wrapper, 'Unsaved')
    const pendingLeave = leaveGuard()
    await flushPromises()
    expect(dialog.props('show')).toBe(true)

    dialog.vm.$emit('cancel')
    await expect(pendingLeave).resolves.toBe(false)
    expect(dialog.props('show')).toBe(false)

    const confirmedLeave = leaveGuard()
    dialog.vm.$emit('confirm')
    await expect(confirmedLeave).resolves.toBe(true)
  })
})

describe('switching between the visual editor and the Markdown source', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getContent.mockResolvedValue(page(SAMPLE))
    updateContent.mockImplementation(async (_slug: string, contentMD: string) => page(contentMD, '2026-12-18T08:00:00Z'))
    uploadImage.mockResolvedValue({ filename: 'a1b2c3d4e5f60718.png' })
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('shows the Markdown source without reporting a change, and carries edits both ways', async () => {
    const wrapper = mountView()
    await flushPromises()

    const textarea = await switchToSource(wrapper)
    expect(textarea.value).toContain('# Hello')
    expect(textarea.value).toContain('![shot](shot.png)')
    expect(wrapper.text()).not.toContain('admin.tutorial.unsaved')

    await wrapper.get('textarea').setValue('# Changed in source\n\n![shot](shot.png)')
    expect(wrapper.text()).toContain('admin.tutorial.unsaved')
    await tab(wrapper, 'admin.tutorial.modeVisual').trigger('click')
    await nextTick()
    await flushPromises()

    expect(visualEditor(wrapper).getHTML()).toContain('<h1>Changed in source</h1>')
    await editVisually(wrapper, 'visual edit')
    const again = await switchToSource(wrapper)
    expect(again.value).toContain('visual edit')
    expect(again.value).toContain('# Changed in source')
  })

  it('saves what the Markdown source shows when saving from source mode', async () => {
    const wrapper = mountView()
    await flushPromises()
    await switchToSource(wrapper)

    await wrapper.get('textarea').setValue('# From source')
    await button(wrapper, 'admin.tutorial.save').trigger('click')
    await flushPromises()

    expect(updateContent).toHaveBeenCalledWith('tutorial', '# From source')
  })
})
