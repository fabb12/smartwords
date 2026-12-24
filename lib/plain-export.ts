import type { JSONContent } from '@tiptap/core';

// Markdown and plain text from the editor document. Markdown keeps structure and emphasis (underline and highlight
// as <u> and <mark>); fonts, sizes and colors do not exist in Markdown. Both keep empty lines and repeated spaces.

const imageLabel = (n: JSONContent) => `[Immagine: ${n.attrs?.alt || ''}]`;
const span = (cell: JSONContent, side: 'colspan' | 'rowspan') => Math.max(1, Number(cell.attrs?.[side]) || 1);
// Rows with the same number of cells: a merged cell leaves empty ones behind it.
function grid(table: JSONContent): (JSONContent | null)[][] {
  const rows: (JSONContent | null)[][] = (table.content || []).map(() => []);
  (table.content || []).forEach((row, r) => { let col = 0;
    for (const cell of row.content || []) {
      while (rows[r][col] !== undefined) col++;
      for (let y = r; y < Math.min(rows.length, r + span(cell, 'rowspan')); y++) for (let x = col; x < col + span(cell, 'colspan'); x++) rows[y][x] = y === r && x === col ? cell : null;
    }
  });
  const width = Math.max(0, ...rows.map(r => r.length));
  return rows.map(r => Array.from({ length: width }, (_, i) => r[i] ?? null));
}

// ---------------------------------------------------------------------------
// Plain text
// ---------------------------------------------------------------------------
const plain = (nodes: JSONContent[] = []): string => nodes.map(n => n.type === 'text' ? n.text || '' : n.type === 'hardBreak' ? '\n' : n.type === 'image' ? imageLabel(n) : plain(n.content)).join('');
const indent = (text: string, first: string, rest: string) => text.split('\n').map((l, i) => i ? l && rest + l : first + l).join('\n');

function textBlocks(nodes: JSONContent[] = []): string[] {
  return nodes.map(n => {
    if (n.type === 'bulletList' || n.type === 'orderedList') return (n.content || []).map((item, i) => {
      const marker = n.type === 'bulletList' ? '• ' : `${(Number(n.attrs?.start) || 1) + i}. `;
      return indent(textBlocks(item.content).join('\n'), marker, ' '.repeat(marker.length));
    }).join('\n');
    if (n.type === 'blockquote') return indent(textBlocks(n.content).join('\n\n'), '    ', '    ');
    if (n.type === 'table') return grid(n).map(row => row.map(cell => cell ? textBlocks(cell.content).join(' ').replace(/\s*\n\s*/g, ' ') : '').join('\t')).join('\n');
    if (n.type === 'horizontalRule') return '─'.repeat(20);
    if (n.type === 'image') return imageLabel(n);
    return plain(n.content);
  });
}
export const docToText = (doc: JSONContent) => textBlocks(doc.content).join('\n\n').replace(/\n+$/, '') + '\n';

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------
// From the outside in: closing always follows the reverse order, so the marks never overlap.
const MARKS = ['link', 'underline', 'highlight', 'strike', 'bold', 'italic', 'code'] as const;
type MarkName = (typeof MARKS)[number];
type Mark = { key: string; name: MarkName; href?: string };
type Open = { key: string; name: MarkName; at: number; html?: string; close: string };
const HTML: Partial<Record<MarkName, string>> = { underline: 'u', highlight: 'mark' };
const DELIMITER: Partial<Record<MarkName, [string, string]>> = { strike: ['~~', 'del'], bold: ['**', 'strong'], italic: ['*', 'em'] };
const wordy = (c: string) => /[\p{L}\p{N}]/u.test(c);
const escape = (s: string) => s.replace(/[\\`*_[\]<]/g, '\\$&').replace(/~~/g, '\\~\\~').replace(/&(?=#?\w+;)/g, '&amp;');
// Markdown merges repeated spaces and drops those at the start of a line: non-breaking ones stay.
const spaces = (s: string, start: boolean) => s.replace(/\t/g, '\u00a0\u00a0\u00a0 ').replace(/ {2,}/g, m => ' ' + '\u00a0'.repeat(m.length - 1)).replace(/^ /, m => start ? '\u00a0' : m);
const target = (url: string) => /[\s()<>]/.test(url) ? `<${url.replace(/[<>\n]/g, encodeURIComponent)}>` : url;

class Markdown {
  readonly images = new Map<string, string>();

  // `br` is the line break: a backslash in a paragraph, a tag where the text must stay on one line.
  inline(nodes: JSONContent[] = [], br = '\\\n'): string {
    const out: string[] = [], open: Open[] = [];
    const lastChar = () => out.join('').at(-1) || '';
    const close = (keep: number, next: string) => {
      if (open.length <= keep) return;
      // Spaces go outside the marks: «**word **» is not bold in Markdown.
      let tail = ''; for (let i = out.length - 1; i >= 0; i--) { const space = /[\s\u00a0]*$/.exec(out[i])![0]; if (open.some(o => o.at === i)) break; out[i] = out[i].slice(0, out[i].length - space.length); tail = space + tail; if (out[i]) break; }
      while (open.length > keep) {
        const mark = open.pop()!, after = open.length > keep ? '*' : tail || next, before = lastChar();
        // A delimiter between punctuation and a letter would be printed as it is: the HTML tag always works.
        if (mark.html && !wordy(before) && wordy(after)) { out[mark.at] = `<${mark.html}>`; out.push(`</${mark.html}>`); } else out.push(mark.close);
      }
      if (tail) out.push(tail);
    };
    const flat: { text: string; marks: Mark[]; raw?: boolean }[] = [];
    const visit = (n: JSONContent) => {
      if (n.type === 'hardBreak') { flat.push({ text: br, marks: [], raw: true }); return; }
      if (n.type === 'image') { flat.push({ text: this.image(n), marks: [], raw: true }); return; }
      if (n.type !== 'text') { n.content?.forEach(visit); return; }
      const marks = MARKS.flatMap((name): Mark[] => { const m = n.marks?.find(x => x.type === name); if (!m) return []; const href = String(m.attrs?.href || ''); return name === 'link' ? href ? [{ key: 'link ' + href, name, href }] : [] : [{ key: name, name }]; });
      (marks.some(m => m.name === 'code') ? [String(n.text || '').replace(/\n/g, ' ')] : String(n.text || '').split('\n')).forEach((text, i) => {
        if (i) flat.push({ text: br, marks: [], raw: true });
        const last = flat.at(-1), same = last && !last.raw && last.marks.map(m => m.key).join('|') === marks.map(m => m.key).join('|');
        // Runs that differ only in font, size or color are one run here.
        if (same) last.text += text; else if (text) flat.push({ text, marks });
      });
    };
    nodes.forEach(visit);
    flat.forEach((seg, i) => {
      // A line break or a space between two bold words does not interrupt the bold.
      const blank = seg.raw || !seg.text.trim(), marks = blank ? open.filter(o => (flat.slice(i + 1).find(s => !s.raw && s.text.trim())?.marks || []).some(m => m.key === o.key)) : seg.marks;
      let keep = 0; while (keep < open.length && keep < marks.length && open[keep].key === marks[keep].key) keep++;
      close(keep, seg.text[0] || '');
      if (seg.raw) { out.push(seg.text); return; }
      const start = !out.length || out.at(-1) === br;
      if (blank) { out.push(spaces(seg.text, start)); return; }
      const code = seg.marks.some(m => m.name === 'code'), lead = /^\s*/.exec(seg.text)![0], body = seg.text.slice(lead.length);
      if (lead) out.push(spaces(lead, start));
      seg.marks.slice(keep).forEach((mark, j, fresh) => {
        const { name, key } = mark, tag = HTML[name], pair = DELIMITER[name], before = lastChar(), next = j < fresh.length - 1 ? '*' : body[0];
        if (tag) { out.push(`<${tag}>`); open.push({ key, name, at: out.length - 1, close: `</${tag}>` }); }
        else if (pair) {
          const html = !wordy(next) && !(name !== 'strike' && j < fresh.length - 1) && wordy(before) || out.length > 0 && before === pair[0][0] && !open.some(o => o.at === out.length - 1);
          out.push(html ? `<${pair[1]}>` : pair[0]); open.push(html ? { key, name, at: out.length - 1, close: `</${pair[1]}>` } : { key, name, at: out.length - 1, html: pair[1], close: pair[0] });
        }
        else if (name === 'link') { out.push('['); open.push({ key, name, at: out.length - 1, close: `](${target(mark.href!)})` }); }
        else { const fence = '`'.repeat(Math.max(0, ...(body.match(/`+/g) || []).map(m => m.length)) + 1), pad = /^`|`$/.test(body) ? ' ' : ''; out.push(fence + pad); open.push({ key, name, at: out.length - 1, close: pad + fence }); }
      });
      out.push(code ? body : spaces(escape(body), false));
    });
    close(0, '');
    return out.join('').replace(/[ \n]+$/, '');
  }

  image(n: JSONContent): string {
    const src = String(n.attrs?.src || ''), alt = escape(String(n.attrs?.alt || '')).replace(/\s+/g, ' ');
    if (!src.startsWith('data:')) return `![${alt}](${target(src)})`;
    // Embedded images are long lines of characters: they go to the end of the file, the text stays readable.
    if (!this.images.has(src)) this.images.set(src, `immagine-${this.images.size + 1}`);
    return `![${alt}][${this.images.get(src)}]`;
  }

  table(n: JSONContent): string {
    const rows = grid(n); if (!rows.length) return '';
    const cell = (c: JSONContent | null) => c ? (c.content || []).map(p => p.type === 'bulletList' || p.type === 'orderedList' ? textBlocks([p]).join('').split('\n').map(escape).join('<br>') : p.type === 'image' ? this.image(p) : this.inline(p.content, '<br>')).join('<br>').replace(/\|/g, '\\|').replace(/\n/g, ' ') : '';
    const head = rows[0].some(c => c?.type === 'tableHeader') ? rows.shift()! : rows[0].map(() => null);
    const align = head.map((h, i) => { const a = (h || rows[0]?.[i])?.content?.[0]?.attrs?.textAlign; return a === 'center' ? ':---:' : a === 'right' ? '---:' : '---'; });
    return [head.map(cell), align, ...rows.map(r => r.map(cell))].map(r => `| ${r.join(' | ')} |`).join('\n');
  }

  blocks(nodes: JSONContent[] = [], nested = false): string {
    const out: string[] = [];
    nodes.forEach((n, i) => {
      const list = n.type === 'bulletList' || n.type === 'orderedList';
      // Two lists in a row would become one.
      if (list && i && nodes[i - 1].type === n.type) out.push('<!-- -->');
      out.push(this.block(n, nested));
    });
    return out.join('\n\n');
  }

  block(n: JSONContent, nested: boolean): string {
    if (n.type === 'heading') return `${'#'.repeat(Math.max(1, Math.min(6, Number(n.attrs?.level) || 2)))} ${this.inline(n.content, '<br>').replace(/(\s)(#+)$/, '$1\\$2')}`;
    if (n.type === 'bulletList' || n.type === 'orderedList') return (n.content || []).map((item, i) => {
      const marker = n.type === 'bulletList' ? '- ' : `${(Number(n.attrs?.start) || 1) + i}. `, kids = item.content || [];
      // A nested list follows its item without an empty line, so the list stays compact as on the page.
      const body = kids.map((k, j) => (j ? /List$/.test(k.type || '') && kids[j - 1].type === 'paragraph' ? '\n' : '\n\n' : '') + this.block(k, true)).join('');
      return indent(body, marker, ' '.repeat(marker.length));
    }).join('\n');
    if (n.type === 'blockquote') return this.blocks(n.content, true).split('\n').map(l => l ? '> ' + l : '>').join('\n');
    if (n.type === 'codeBlock') { const code = plain(n.content), fence = '`'.repeat(Math.max(2, ...(code.match(/`+/g) || []).map(m => m.length)) + 1); return `${fence}${n.attrs?.language || ''}\n${code}\n${fence}`; }
    if (n.type === 'horizontalRule') return '---';
    if (n.type === 'image') return this.image(n);
    if (n.type === 'table') return this.table(n);
    if (n.type !== 'paragraph') return this.blocks(n.content, nested);
    // A line starting like a heading, a list or a quotation is still a paragraph.
    const text = this.inline(n.content).replace(/^([#>+-]|=+(?=\s*$)|-{2,})/gm, '\\$1').replace(/^(\d+)([.)])(?=\s|$)/gm, '$1\\$2');
    if (!text) return nested ? '' : '<br>';
    const align = n.attrs?.textAlign;
    return !nested && (align === 'center' || align === 'right') ? `<div align="${align}">\n\n${text}\n\n</div>` : text;
  }
}

export function docToMarkdown(doc: JSONContent): string {
  const md = new Markdown(), body = md.blocks(doc.content).replace(/(?:(?:^|\n\n)<br>)+$/, '');
  const images = [...md.images].map(([src, name]) => `[${name}]: ${src}`).join('\n');
  return body + '\n' + (images ? '\n' + images + '\n' : '');
}
