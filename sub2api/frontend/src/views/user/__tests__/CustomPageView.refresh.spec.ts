import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { reactive } from 'vue'
import CustomPageView from '../CustomPageView.vue'

const route = reactive({ params: { id: 'external' } })
vi.mock('vue-router', () => ({ useRoute: () => route }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }))
vi.mock('@/stores', () => ({ useAppStore: () => ({
  publicSettingsLoaded: true,
  cachedPublicSettings: { custom_menu_items: [
    { id: 'docs', url: 'md:guide' },
    { id: 'external', url: 'https://example.com/docs' }
  ] }
}) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ isAdmin: false, user: { id: 1 }, token: 'test' }) }))
vi.mock('@/stores/adminSettings', () => ({ useAdminSettingsStore: () => ({ customMenuItems: [] }) }))
vi.mock('@/api/client', () => ({ buildApiUrl: (path: string) => `/api/v1${path}` }))
vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))
enableAutoUnmount(afterEach)

const fetchPage = vi.fn()
const page = (markdown: string, etag: string) => ({
  ok: true, status: 200, headers: new Headers({ ETag: etag }), text: async () => markdown,
}) as Response
const notModified = () => ({ ok: false, status: 304, text: async () => '' }) as Response

const firstPage = () => page('# Guide\n\n```sh\ncurl\n```', '"v1"')
const secondPage = () => page('# Guide v2\n\n```sh\ncurl v2\n```', '"v2"')

function mountPage(props: Record<string, string> = {}) {
  return mount(CustomPageView, { props, global: { stubs: { Icon: true } } })
}

function requestHeaders(call: number) {
  const [, init] = fetchPage.mock.calls[call] as [string, RequestInit]
  return init.headers as Record<string, string>
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  fetchPage.mockReset()
  vi.stubGlobal('fetch', fetchPage)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
})

afterEach(() => {
  vi.useRealTimers()
  delete (document as { visibilityState?: string }).visibilityState
  vi.unstubAllGlobals()
})

describe('Markdown page live refresh', () => {
  it('polls every 10 seconds with If-None-Match set to the ETag of the last 200', async () => {
    fetchPage.mockResolvedValueOnce(firstPage()).mockResolvedValueOnce(notModified())
      .mockResolvedValueOnce(secondPage()).mockResolvedValue(notModified())
    const wrapper = mountPage({ presetSlug: 'tutorial' })
    await flushPromises()
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Guide')

    vi.advanceTimersByTime(9_999)
    expect(fetchPage).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    await flushPromises()
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(fetchPage.mock.calls[1][0]).toBe('/api/v1/pages/tutorial')
    expect(requestHeaders(1)).toEqual({ Authorization: 'Bearer test', 'If-None-Match': '"v1"' })

    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(requestHeaders(2)).toEqual({ Authorization: 'Bearer test', 'If-None-Match': '"v1"' })
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Guide v2')

    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(requestHeaders(3)).toEqual({ Authorization: 'Bearer test', 'If-None-Match': '"v2"' })
  })

  it('picks up the content once a missing page is published, and clears when it is emptied', async () => {
    fetchPage.mockResolvedValueOnce({ ok: false, status: 404 } as Response)
      .mockResolvedValueOnce(firstPage())
      .mockResolvedValueOnce(page('  ', '"v2"'))
    const wrapper = mountPage({ presetSlug: 'tutorial' })
    await flushPromises()
    expect(wrapper.get('p').text()).toBe('customPage.emptyContent')

    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(requestHeaders(1)).toEqual({ Authorization: 'Bearer test' })
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Guide')

    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(requestHeaders(2)).toEqual({ Authorization: 'Bearer test', 'If-None-Match': '"v1"' })
    expect(wrapper.find('.markdown-page-content').exists()).toBe(false)
    expect(wrapper.get('p').text()).toBe('customPage.emptyContent')
  })

  it('re-renders new content like the initial load, including the TOC and copy buttons', async () => {
    fetchPage.mockResolvedValueOnce(firstPage()).mockResolvedValueOnce(secondPage())
    const wrapper = mountPage({ presetSlug: 'tutorial' })
    await flushPromises()
    expect(wrapper.get('.toc-item').text()).toBe('Guide')
    expect(wrapper.get('.copy-btn').text()).toBe('customPage.copyCode')

    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Guide v2')
    expect(wrapper.get('.markdown-page-content code').text()).toBe('curl v2')
    expect(wrapper.get('.toc-item').text()).toBe('Guide v2')
    // v-html replaced the subtree, so the buttons must have been added again.
    expect(wrapper.get('.copy-btn').text()).toBe('customPage.copyCode')
  })

  it('leaves the DOM untouched and never shows the spinner on a 304', async () => {
    let respond!: (value: Response) => void
    fetchPage.mockResolvedValueOnce(firstPage())
      .mockReturnValueOnce(new Promise<Response>((resolve) => { respond = resolve }))
    const wrapper = mountPage({ presetSlug: 'tutorial' })
    await flushPromises()
    const heading = wrapper.get('.markdown-page-content h1').element
    const copyButton = wrapper.get('.copy-btn').element
    const tocItem = wrapper.get('.toc-item').element

    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(wrapper.find('.animate-spin').exists()).toBe(false)
    expect(wrapper.get('.markdown-page-content h1').element).toBe(heading)

    respond(notModified())
    await flushPromises()
    expect(wrapper.find('.animate-spin').exists()).toBe(false)
    expect(wrapper.get('.markdown-page-content h1').element).toBe(heading)
    expect(wrapper.get('.copy-btn').element).toBe(copyButton)
    expect(wrapper.get('.toc-item').element).toBe(tocItem)
  })

  it.each([
    ['network error', () => Promise.reject(new Error('offline'))],
    ['server error', async () => ({ ok: false, status: 502 }) as Response],
  ])('keeps the current content when a poll ends in a %s', async (_case, outcome) => {
    fetchPage.mockResolvedValueOnce(firstPage()).mockImplementationOnce(outcome)
    const wrapper = mountPage({ presetSlug: 'tutorial' })
    await flushPromises()
    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Guide')
    expect(wrapper.find('.animate-spin').exists()).toBe(false)
    expect(wrapper.find('.text-red-500').exists()).toBe(false)
  })

  it('refreshes as soon as the tab is visible again and stays quiet while it is hidden', async () => {
    fetchPage.mockResolvedValueOnce(firstPage()).mockResolvedValue(notModified())
    mountPage({ presetSlug: 'tutorial' })
    await flushPromises()

    setVisibility('hidden')
    vi.advanceTimersByTime(30_000)
    await flushPromises()
    expect(fetchPage).toHaveBeenCalledTimes(1)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(fetchPage).toHaveBeenCalledTimes(1)

    setVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(fetchPage).toHaveBeenCalledTimes(2)
    expect(requestHeaders(1)).toEqual({ Authorization: 'Bearer test', 'If-None-Match': '"v1"' })
  })

  it('stops polling and listening when the page is unmounted', async () => {
    fetchPage.mockResolvedValueOnce(firstPage())
    const wrapper = mountPage({ presetSlug: 'tutorial' })
    await flushPromises()

    wrapper.unmount()
    vi.advanceTimersByTime(60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(fetchPage).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('ignores a poll that lands after the page switched away from Markdown mode', async () => {
    route.params.id = 'docs'
    let respond!: (value: Response) => void
    fetchPage.mockResolvedValueOnce(firstPage())
      .mockReturnValueOnce(new Promise<Response>((resolve) => { respond = resolve }))
    const wrapper = mountPage()
    await flushPromises()
    vi.advanceTimersByTime(10_000)

    route.params.id = 'external'
    await flushPromises()
    expect(wrapper.get('iframe').attributes('src')).toContain('https://example.com/docs')

    respond(secondPage())
    await flushPromises()
    expect(wrapper.find('.markdown-page-content').exists()).toBe(false)
    expect(wrapper.get('iframe').attributes('src')).toContain('https://example.com/docs')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not poll outside Markdown mode', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('iframe').attributes('src')).toContain('https://example.com/docs')

    vi.advanceTimersByTime(60_000)
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(fetchPage).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('polls pages behind a custom menu item as well', async () => {
    route.params.id = 'docs'
    fetchPage.mockResolvedValueOnce(page('# Guide', '"v1"')).mockResolvedValue(notModified())
    const wrapper = mountPage()
    await flushPromises()
    expect(fetchPage.mock.calls[0][0]).toBe('/api/v1/pages/guide')

    vi.advanceTimersByTime(10_000)
    await flushPromises()
    expect(fetchPage.mock.calls[1][0]).toBe('/api/v1/pages/guide')
    expect(requestHeaders(1)).toEqual({ Authorization: 'Bearer test', 'If-None-Match': '"v1"' })
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Guide')
  })
})
