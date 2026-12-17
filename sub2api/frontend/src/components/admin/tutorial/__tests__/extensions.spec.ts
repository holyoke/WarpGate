import { Editor } from '@tiptap/vue-3'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderPageMarkdown, resolvePageImages, toStoredMarkdown } from '@/utils/markdownPage'
import { createTutorialExtensions } from '../extensions'

const SLUG = 'tutorial'
const seed = readFileSync(resolve(__dirname, '../../../../../../backend/internal/handler/pageseed/tutorial.md'), 'utf8')

function makeEditor(content: string, contentType: 'html' | 'markdown' = 'markdown') {
  return new Editor({ extensions: createTutorialExtensions({ placeholder: () => '', uploadImages: () => {} }), content, contentType })
}

/** Loads Markdown into an editor and returns what would be stored after saving. */
function throughEditor(markdown: string): string {
  const editor = makeEditor(resolvePageImages(SLUG, markdown))
  const stored = toStoredMarkdown(SLUG, editor.getMarkdown())
  editor.destroy()
  return stored
}

describe('visual tutorial editor markdown round trip', () => {
  it('renders the default tutorial identically after a round trip', () => {
    const stored = throughEditor(seed)
    expect(renderPageMarkdown(SLUG, stored)).toBe(renderPageMarkdown(SLUG, seed))
    expect(throughEditor(stored)).toBe(stored)
  })

  it('keeps bold made in the editor around a bracketed word', () => {
    const editor = makeEditor('<p>在<strong>「创建账户」</strong>页面填写，点击<em>「登录」</em>。</p>', 'html')
    const stored = toStoredMarkdown(SLUG, editor.getMarkdown())
    editor.destroy()

    expect(renderPageMarkdown(SLUG, stored)).toContain('在<strong>「创建账户」</strong>页面填写，点击<em>「登录」</em>。')
    const reopened = makeEditor(resolvePageImages(SLUG, stored))
    expect(reopened.getHTML()).toContain('<strong>「创建账户」</strong>页面填写，点击<em>「登录」</em>')
    reopened.destroy()
  })

  it('stores uploaded images as file names and leaves other images alone', () => {
    const markdown = [
      '![shot](shot.png)',
      '',
      '![logo](https://example.com/logo.png "title")',
    ].join('\n')
    expect(throughEditor(markdown)).toBe(markdown)
  })

  it('keeps tables, code fences, lists, quotes and links with inline code', () => {
    const markdown = [
      '## 标题',
      '',
      '> 引用 [`code`](https://example.com)',
      '',
      '- 一项',
      '  - 嵌套',
      '1. 第一',
      '',
      '| 列 A | 列 B |',
      '| --- | --- |',
      '| **粗** | a\|b |',
      '',
      '```json',
      '{ "a": 1 }',
      '```',
    ].join('\n')
    const stored = throughEditor(markdown)
    expect(renderPageMarkdown(SLUG, stored)).toBe(renderPageMarkdown(SLUG, markdown))
  })

  it('writes the Markdown for an empty page', () => {
    expect(throughEditor('')).toBe('')
  })
})
