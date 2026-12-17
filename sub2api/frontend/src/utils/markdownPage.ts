/**
 * Shared Markdown page rendering for the user-facing page view (CustomPageView)
 * and the admin editor preview.
 */

import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { buildApiUrl } from '@/api/client'

export function isRelativeMarkdownAsset(src: string): boolean {
  const trimmed = src.trim()
  if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.startsWith('//') || trimmed.startsWith('/')) {
    return false
  }
  const [pathPart] = trimmed.split(/([?#].*)/, 2)
  return pathPart
    .split('/')
    .filter((part) => part && part !== '.')
    .every((part) => part !== '..' && !part.includes('\\'))
}

export function buildPageImageUrl(slug: string, src: string): string {
  const trimmed = src.trim()
  const [pathPart, suffix = ''] = trimmed.split(/([?#].*)/, 2)
  const encodedPath = pathPart
    .split('/')
    .filter((part) => part && part !== '.')
    .map((part) => encodeURIComponent(part))
    .join('/')
  return buildApiUrl(`/pages/${encodeURIComponent(slug)}/images/${encodedPath}${suffix}`)
}

const SANITIZE_OPTIONS = {
  ADD_TAGS: ['iframe'],
  ADD_ATTR: ['allowfullscreen', 'frameborder', 'src'],
}

/**
 * Points relative image paths at the page's image endpoint; absolute URLs and
 * paths that escape the page are left alone.
 */
export function resolvePageImages(slug: string, raw: string): string {
  return raw.replace(
    /!\[([^\]]*)\]\(([^)]+)\)/g,
    (match, alt, src) => isRelativeMarkdownAsset(src) ? `![${alt}](${buildPageImageUrl(slug, src)})` : match
  )
}

/**
 * Reverses resolvePageImages: images served from the page's own endpoint are
 * written back as plain file names, whatever editor produced the Markdown.
 */
export function relativizePageImages(slug: string, raw: string): string {
  const base = escapeRegExp(buildApiUrl(`/pages/${encodeURIComponent(slug)}/images/`))
  return raw.replace(
    new RegExp(`!\\[([^\\]]*)\\]\\(${base}([^)\\s]+)([^)]*)\\)`, 'g'),
    (_match, alt: string, src: string, title: string) => `![${alt}](${decodeURIComponent(src)}${title})`
  )
}

/**
 * Markdown as the editor emits it -> what is stored and what the user page
 * renders: page images become file names and emphasis survives rendering.
 */
export function toStoredMarkdown(slug: string, raw: string): string {
  return protectEmphasis(compactTables(relativizePageImages(slug, raw)))
}

/**
 * Table editors pad every cell to the widest one, which turns a one-word edit into a
 * diff of the whole table. The page renders both forms alike, so the padding is dropped.
 */
function compactTables(markdown: string): string {
  // Odd parts are fenced code blocks and are copied through untouched.
  return markdown.split(/(`{3,}[^]*?\n`{3,})/g).map((part, index) => index % 2 ? part : compactTableLines(part)).join('')
}

function compactTableLines(text: string): string {
  const isRow = (line: string) => /^\|.*\|\s*$/.test(line)
  const lines = text.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!isRow(line)) {
      out.push(line)
      continue
    }
    let end = i
    while (end + 1 < lines.length && isRow(lines[end + 1])) end++
    // A cell may contain a pipe written as "\|"; splitting on "|" would break it, so such tables are kept as they are.
    const block = lines.slice(i, end + 1)
    out.push(...block.some((row) => row.includes('\\|')) ? block : block.map(compactRow))
    i = end
  }
  return out.join('\n')
}

/** `| a  | b   |` -> `| a | b |`; separator rows are written the short way as well. */
function compactRow(line: string): string {
  const cells = line.trim().slice(1, -1).split('|').map((cell) => cell.trim())
  const separator = /^:?-+:?$/.test(cells[0]) && cells.every((cell) => /^:?-+:?$/.test(cell))
  return `| ${cells.map((cell) => separator ? '---' : cell).join(' | ')} |`
}

/** Markdown -> sanitized HTML. */
export function renderPageMarkdown(slug: string, raw: string): string {
  return DOMPurify.sanitize(marked.parse(resolvePageImages(slug, raw)) as string, SANITIZE_OPTIONS)
}

const EMPHASIS_TAGS: Record<string, [string, string]> = {
  '**': ['<strong>', '</strong>'],
  '*': ['<em>', '</em>'],
  '***': ['<strong><em>', '</em></strong>'],
  '~~': ['<del>', '</del>'],
}

interface Delimiter {
  text: string
  start: number
  end: number
}

const isUnicodeWhitespace = (char: string | undefined) => char !== undefined && /\s/u.test(char)
const isPunctuation = (char: string | undefined) =>
  char !== undefined && (/[\p{P}]/u.test(char) || /[!-/:-@[-`{-~]/.test(char))

function canOpenEmphasis(chunk: string, { start, end }: Delimiter): boolean {
  const after = chunk[end]
  return !isUnicodeWhitespace(after)
    && (!isPunctuation(after) || start === 0 || isUnicodeWhitespace(chunk[start - 1]) || isPunctuation(chunk[start - 1]))
}

function canCloseEmphasis(chunk: string, { start, end }: Delimiter): boolean {
  const before = chunk[start - 1]
  return !isUnicodeWhitespace(before)
    && (!isPunctuation(before) || end === chunk.length || isUnicodeWhitespace(chunk[end]) || isPunctuation(chunk[end]))
}

/**
 * Markdown only treats **, * and ~~ as emphasis when they sit next to whitespace,
 * punctuation or a line edge: 在**「x」**页面 keeps its asterisks. Bold written in
 * the editor around a bracketed button name is common, so pairs that would not
 * parse are rewritten as inline HTML, which every renderer understands.
 */
export function protectEmphasis(markdown: string): string {
  // Odd parts are fenced code blocks and are copied through untouched.
  return markdown.split(/(`{3,}[^]*?\n`{3,})/g).map((part, index) => index % 2 ? part : protectDelimiters(part)).join('')
}

function pendingLastIndex(pending: Delimiter[], text: string): number {
  for (let i = pending.length - 1; i >= 0; i--) {
    if (pending[i].text === text) return i
  }
  return -1
}

function protectDelimiters(chunk: string): string {
  const tags: Array<Delimiter & { tag: string }> = []
  const pending: Delimiter[] = []
  let i = 0
  while (i < chunk.length) {
    const char = chunk[i]
    if (char === '\\') {
      i += 2
      continue
    }
    if (char === '`' || (char === ']' && chunk[i + 1] === '(')) {
      // Code spans and link destinations are not emphasis territory.
      const end = char === '`' ? chunk.indexOf(char, i + 1) : chunk.indexOf(')', i)
      i = end < 0 ? chunk.length : end + 1
      continue
    }
    const text = /^\*{1,3}|^~~/.exec(chunk.slice(i, i + 3))?.[0]
    if (!text) {
      i++
      continue
    }
    const delimiter = { text, start: i, end: i + text.length }
    i = delimiter.end
    const openerIndex = pendingLastIndex(pending, text)
    if (openerIndex === -1) {
      pending.push(delimiter)
      continue
    }
    const [opener] = pending.splice(openerIndex, 1)
    if (canOpenEmphasis(chunk, opener) && canCloseEmphasis(chunk, delimiter)) continue
    const [opening, closing] = EMPHASIS_TAGS[text]
    tags.push({ ...opener, tag: opening }, { ...delimiter, tag: closing })
  }
  let result = chunk
  // Later delimiters are rewritten first so that earlier positions keep their offsets.
  for (const { start, end, tag } of tags.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, start) + tag + result.slice(end)
  }
  return result
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
