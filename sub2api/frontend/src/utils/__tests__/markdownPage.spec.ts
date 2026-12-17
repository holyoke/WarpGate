import { marked } from 'marked'
import { protectEmphasis, relativizePageImages, resolvePageImages } from '../markdownPage'

const render = (markdown: string) => marked.parse(protectEmphasis(markdown)) as string

describe('protectEmphasis', () => {
  it('leaves emphasis alone where Markdown already parses it', () => {
    const markdown = '**bold** 在**创建账户**页面 *it* ~~del~~ ***both***' + '\n\n' + '**注意：** 后面留空格'
    expect(protectEmphasis(markdown)).toBe(markdown)
  })

  it('handles a bold label that ends with a colon inside a sentence', () => {
    expect(render('**注意：**这里一定要点击')).toContain('<strong>注意：</strong>这里一定要点击')
  })

  it('writes emphasis as HTML when a bracketed word sits between Chinese characters', () => {
    expect(render('在**「创建账户」**页面填写，点击*「登录」*。~~「删除」~~')).toBe(
      '<p>在<strong>「创建账户」</strong>页面填写，点击<em>「登录」</em>。<del>「删除」</del></p>\n'
    )
  })

  it('keeps emphasis that the editor produces inside a rewritten pair', () => {
    expect(render('**「a *b* c」**')).toBe('<p><strong>「a <em>b</em> c」</strong></p>\n')
  })

  it('does not touch literal asterisks, code, links or fenced code', () => {
    const markdown = [
      String.raw`在\*\*「x」\*\*页面 ` + '`**code**` [a **b**](https://x/**y**) ![图 **1**](fig.png)',
      '',
      '```md',
      '**「not touched」**',
      '```',
    ].join('\n')
    expect(protectEmphasis(markdown)).toBe(markdown)
  })

  it('renders what it rewrote the same way as an editor that never left the visual mode', () => {
    const rendered = render('点击**「创建账户」**。')
    expect(rendered).toContain('<strong>「创建账户」</strong>')
    expect(rendered).not.toContain('**')
  })
})

describe('page image paths', () => {
  it('points relative images at the page endpoint and writes them back as file names', () => {
    const resolved = resolvePageImages('tutorial', '![a](fig-1.png) ![b](https://x/y.png) ![c](../up.png)')
    expect(resolved).toBe('![a](/api/v1/pages/tutorial/images/fig-1.png) ![b](https://x/y.png) ![c](../up.png)')
    expect(relativizePageImages('tutorial', resolved + ' ![d](/api/v1/pages/tutorial/images/x%20y.png "t") [e](/api/v1/pages/tutorial/images/z.png)')).toBe(
      '![a](fig-1.png) ![b](https://x/y.png) ![c](../up.png) ![d](x y.png "t") [e](/api/v1/pages/tutorial/images/z.png)'
    )
  })
})
