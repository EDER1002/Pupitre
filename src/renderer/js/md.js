// Markdown → HTML seguro, con soporte para la sintaxis de Obsidian.
import { marked } from '../vendor/marked.esm.js';
import DOMPurify from '../vendor/purify.es.js';
import { esc } from './ui.js';

marked.setOptions({ gfm: true, breaks: true });

const SAFE = {
  ADD_ATTR: ['data-embed', 'data-target', 'target'],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|pupitre|obsidian):|#|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};

export function stripFrontmatter(src) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
  if (!m) return { meta: [], body: src };
  const meta = [];
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([^:#\s][^:]*):\s*(.*)$/.exec(line);
    if (kv && kv[2].trim()) meta.push([kv[1].trim(), kv[2].trim().replace(/^["']|["']$/g, '')]);
  }
  return { meta, body: src.slice(m[0].length) };
}

/** Markdown general (respuestas de Claude). */
export function renderMarkdown(src) {
  return DOMPurify.sanitize(marked.parse(String(src || '')), SAFE);
}

/** Markdown de Obsidian: [[enlaces]], ![[imágenes]], ==resaltado==, %%comentarios%%. */
export function renderObsidian(src) {
  const { meta, body } = stripFrontmatter(String(src || ''));
  // Separa bloques de código para no tocarlos.
  const parts = body.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  const text = parts.map((p, i) => {
    if (i % 2) return p;
    return p
      .replace(/%%[\s\S]*?%%/g, '')
      .replace(/!\[\[([^\]]+)\]\]/g, (_m, t) => {
        const target = t.split('|')[0].trim();
        return `<img data-embed="${esc(target)}" alt="${esc(target)}">`;
      })
      .replace(/\[\[([^\]]+)\]\]/g, (_m, t) => {
        const [target, alias] = t.split('|');
        return `<a class="wikilink" href="#" data-target="${esc(target.trim())}">${esc((alias || target).trim())}</a>`;
      })
      .replace(/==([^=\n]+)==/g, '<mark>$1</mark>');
  }).join('');
  const html = DOMPurify.sanitize(marked.parse(text), SAFE);
  return { meta, html };
}
