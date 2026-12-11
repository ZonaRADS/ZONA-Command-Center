import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from '@/components/markdown/Markdown';

const render = (source: string) => renderToStaticMarkup(createElement(Markdown, { source }));

describe('safe markdown renderer', () => {
  it('renders basic formatting', () => {
    const html = render('# Title\n\n- **bold** and *it*\n- [x] done\n\n`code`');
    expect(html).toMatch(/<h[1-6]/); // headings are shifted down so the page keeps a single h1
    expect(html).toContain('<strong>bold</strong>');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('<code');
  });
  it('escapes raw HTML instead of injecting it', () => {
    const html = render('<img src=x onerror=alert(1)> <script>alert(1)</script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });
  it('only links http(s) and mailto URLs', () => {
    expect(render('[ok](https://example.com)')).toContain('href="https://example.com"');
    const js = render('[bad](javascript:alert(1))');
    expect(js).not.toContain('href="javascript');
    const data = render('[bad](data:text/html;base64,xxx)');
    expect(data).not.toContain('href="data:');
  });
  it('opens external links safely', () => {
    expect(render('[ok](https://example.com)')).toMatch(/rel="noopener noreferrer[^"]*"/);
  });
});
