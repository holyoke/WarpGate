import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import TutorialView from '../TutorialView.vue'

const { appStore } = vi.hoisted(() => ({
  appStore: {
    publicSettingsLoaded: false,
    cachedPublicSettings: {} as { custom_menu_items?: unknown[] },
    fetchPublicSettings: vi.fn(),
  },
}))

vi.mock('@/components/layout/AppLayout.vue', () => ({ default: { template: '<div><slot /></div>' } }))
vi.mock('vue-router', () => ({ useRoute: () => ({ params: {} }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, locale: { value: 'en' } }) }))
vi.mock('@/stores', () => ({ useAppStore: () => appStore }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ isAdmin: false, user: { id: 7 }, token: 'test-token' }) }))
vi.mock('@/stores/adminSettings', () => ({ useAdminSettingsStore: () => ({ customMenuItems: [] }) }))
vi.mock('@/api/client', () => ({ buildApiUrl: (path: string) => `/api/v1${path}` }))

enableAutoUnmount(afterEach)

const fetchPage = vi.fn()
const page = (markdown: string) => ({ ok: true, status: 200, text: async () => markdown }) as Response

function mountTutorial() {
  return mount(TutorialView, { global: { stubs: { Icon: true } } })
}

beforeEach(() => {
  appStore.cachedPublicSettings = {}
  fetchPage.mockReset()
  vi.stubGlobal('fetch', fetchPage)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
})

afterEach(() => vi.unstubAllGlobals())

describe('tutorial page', () => {
  it.each([
    ['empty', []],
    ['absent', undefined],
  ])('renders the built-in page for slug "tutorial" while custom menu items are %s', async (_case, menuItems) => {
    appStore.cachedPublicSettings = { custom_menu_items: menuItems }
    fetchPage.mockResolvedValue(page('# Tutorial\n\n## Keys\n\n![shot](shot.png)\n\n```sh\ncurl\n```'))

    const wrapper = mountTutorial()
    await flushPromises()

    expect(fetchPage).toHaveBeenCalledWith('/api/v1/pages/tutorial', { headers: { Authorization: 'Bearer test-token' } })
    expect(wrapper.get('.markdown-page-content h1').text()).toBe('Tutorial')
    expect(wrapper.get('.markdown-page-content h2').text()).toBe('Keys')
    expect(wrapper.get('.markdown-page-content img').attributes('src')).toBe('/api/v1/pages/tutorial/images/shot.png')
    expect(wrapper.findAll('.toc-item').map((item) => item.text())).toEqual(['Tutorial', 'Keys'])
    expect(wrapper.get('.copy-btn').text()).toBe('customPage.copyCode')
    // Public settings only matter for the custom menu lookup, which the preset page skips.
    expect(appStore.fetchPublicSettings).not.toHaveBeenCalled()
  })

  it.each([
    ['missing', () => ({ ok: false, status: 404 }) as Response],
    ['blank', () => page('  \n\t')],
  ])('shows the muted empty state when the page is %s', async (_case, respond) => {
    fetchPage.mockResolvedValue(respond())

    const wrapper = mountTutorial()
    await flushPromises()

    expect(wrapper.get('p').text()).toBe('customPage.emptyContent')
    expect(wrapper.find('.text-red-500').exists()).toBe(false)
    expect(wrapper.find('.markdown-page-content').exists()).toBe(false)
    expect(wrapper.find('.toc-sidebar').exists()).toBe(false)
  })

  it('still reports other failures as an error', async () => {
    fetchPage.mockResolvedValue({ ok: false, status: 500 } as Response)

    const wrapper = mountTutorial()
    await flushPromises()

    expect(wrapper.get('.text-red-500').text()).toBe('common.pageNotFound')
    expect(wrapper.text()).not.toContain('customPage.emptyContent')
  })
})
