import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import js from 'highlight.js/lib/languages/javascript';
import ts from 'highlight.js/lib/languages/typescript';
import python from 'highlight.js/lib/languages/python';
import shell from 'highlight.js/lib/languages/bash';
import htmlLang from 'highlight.js/lib/languages/xml';
import sql from 'highlight.js/lib/languages/sql';
import cs from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import json from 'highlight.js/lib/languages/json';
import diff from 'highlight.js/lib/languages/diff';
import ps from 'highlight.js/lib/languages/powershell';
import { localReference, webReference } from '../../references.mjs';
import { beautify } from '../format.js';
import { baseName } from './helpers.ts';
import { iconHtml } from './icons.tsx';

for (const [lang, syntax] of Object.entries({
  javascript: js,
  typescript: ts,
  python,
  bash: shell,
  xml: htmlLang,
  sql,
  csharp: cs,
  css,
  json,
  diff,
  powershell: ps,
})) {
  hljs.registerLanguage(lang, syntax);
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c] || c));
}

let refs: string[] = [];

const md = new Marked({
  breaks: true,
  gfm: true,
  renderer: {
    html({ text }: { text: string }) {
      return escapeHtml(text);
    },
    link({ href, tokens }: { href: string; tokens: any[] }) {
      const target = webReference(href);
      if (target) {
        return `<a href="${escapeHtml(target)}" title="${escapeHtml(target)}">${this.parser.parseInline(tokens)}</a>`;
      }
      if (localReference(href)) {
        const index = refs.push(href) - 1;
        return `<span class="local-marker" title="${index}">${this.parser.parseInline(tokens)}</span>`;
      }
      return this.parser.parseInline(tokens);
    },
    image({ text, href }: { text: string; href: string }) {
      return `附件 · ${escapeHtml(text || baseName(href))}`;
    },
    code({ text, lang }: { text: string; lang?: string }) {
      const name = String(lang || '').split(/\s/)[0].slice(0, 30);
      let code = escapeHtml(text);
      if (text.length < 65000 && name && hljs.getLanguage(name)) {
        try {
          code = hljs.highlight(text, { language: name, ignoreIllegals: true }).value;
        } catch {}
      }
      return `<div class="fence"><div><span>${escapeHtml(name || 'text')}</span><button type="button" class="code-copy"><span>复制代码</span></button></div><pre><code>${code}</code></pre></div>`;
    },
  },
});

md.use({
  extensions: [
    {
      name: 'cjkLabel',
      level: 'inline',
      start(src: string) {
        return src.indexOf('**');
      },
      tokenizer(src: string) {
        const hit = /^\*\*([\p{Script=Han}A-Za-z0-9][\p{Script=Han}A-Za-z0-9 ·（）()、/－-]{0,47}[：:])\*\*(?=[\p{Script=Han}A-Za-z0-9])/u.exec(src);
        if (hit && /\p{Script=Han}/u.test(hit[1])) {
          return { type: 'cjkLabel', raw: hit[0], text: hit[1] };
        }
        return undefined;
      },
      renderer(token: any) {
        return `<strong>${escapeHtml(token.text)}</strong>`;
      },
    },
  ],
});

export function highlightCode(text: string, lang = ''): string {
  const raw = String(text || '');
  if (raw.length < 80000 && lang && hljs.getLanguage(lang)) {
    try {
      return hljs.highlight(raw, { language: lang, ignoreIllegals: true }).value;
    } catch {}
  }
  return escapeHtml(raw);
}

const proseCache = new Map<string, string>();
const MAX_PROSE_CACHE = 400;

export function renderProseHtml(text?: string | null): string {
  const raw = String(text || '').replace(/\r\n?/g, '\n');
  if (!raw) return '';
  const cached = proseCache.get(raw);
  if (cached !== undefined) return cached;

  let html = '';
  refs = [];
  try {
    html = String(md.parse(raw));
  } catch {
    html = escapeHtml(raw);
  }
  html = html.replace(/<input\b[^>]*type=["']?checkbox["']?[^>]*>/gi, (tag) =>
    /\bchecked\b/i.test(tag)
      ? '<span class="todo-box done" aria-hidden="true">✓</span>'
      : '<span class="todo-box open" aria-hidden="true"></span>',
  );
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'div', 'span', 'br', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
      'strong', 's', 'del', 'em', 'blockquote', 'hr', 'ol', 'ul', 'li', 'pre', 'code', 'a', 'button',
    ],
    ALLOWED_ATTR: ['class', 'href', 'start', 'title', 'type', 'aria-hidden'],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
    ALLOW_DATA_ATTR: false,
  });
  const result = beautify(
    clean
      .replaceAll('<table>', '<div class="table-wrap"><table>')
      .replaceAll('</table>', '</table></div>')
      .replaceAll('<a href=', '<a target="_blank" rel="noopener noreferrer" href=')
      .replaceAll(
        '<button type="button" class="code-copy"><span>复制代码</span></button>',
        `<button type="button" class="code-copy">${iconHtml('Copy', 13)}<span>复制代码</span></button>`,
      )
      .replace(/<li([^>]*)>\s*<span class="todo-box/g, '<li$1 class="todo-item"><span class="todo-box'),
    refs,
    iconHtml,
  );

  if (proseCache.size >= MAX_PROSE_CACHE) {
    const first = proseCache.keys().next().value;
    if (first !== undefined) proseCache.delete(first);
  }
  proseCache.set(raw, result);
  return result;
}
