import { AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, HeadingLevel, ImageRun, LevelFormat, LineRuleType, Packer, PageNumber, Paragraph, ShadingType, Tab, Table, TableCell, TableLayoutType, TableRow, TextRun, WidthType, type IParagraphOptions, type IRunOptions, type ParagraphChild } from 'docx';
import type { JSONContent } from '@tiptap/core';
import { A4 } from './pagination.ts';

const NAMED:Record<string,string>={black:'000000',white:'FFFFFF',red:'FF0000',green:'008000',blue:'0000FF',yellow:'FFFF00',orange:'FFA500',purple:'800080',gray:'808080',grey:'808080'};
// Word accepts only 6-digit hex. Pasted text and the editor can carry rgb(), rgba(),
// #rgb or #rrggbbaa: translucent colors are blended onto the white page. Anything
// unrecognized is dropped, so one odd color never blocks the export.
export function wordColor(value:unknown):string|undefined{
  if(typeof value!=='string')return undefined;const v=value.trim().toLowerCase();
  let rgb:number[]|null=null,alpha=1;
  const hex=/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v);
  if(hex){const h=hex[1].length<=4?[...hex[1]].map(c=>c+c).join(''):hex[1];rgb=[0,2,4].map(i=>parseInt(h.slice(i,i+2),16));if(h.length===8)alpha=parseInt(h.slice(6,8),16)/255;}
  const fn=/^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(v);
  if(fn){const part=(x:string,max:number)=>x.endsWith('%')?parseFloat(x)/100*max:parseFloat(x);rgb=[1,2,3].map(i=>part(fn[i],255));if(fn[4]!==undefined)alpha=part(fn[4],1);}
  if(!rgb&&NAMED[v])return NAMED[v];
  if(!rgb||rgb.some(n=>!Number.isFinite(n)))return undefined;
  alpha=Math.max(0,Math.min(1,alpha));
  return rgb.map(n=>Math.round(Math.max(0,Math.min(255,n))*alpha+255*(1-alpha)).toString(16).padStart(2,'0')).join('').toUpperCase();
}

// The A4 sheet of the editor, in CSS pixels: the same numbers as the .manuscript rules in app/globals.css
// (tests/docx.test.mjs compares the two). The Word file is built from these, so it looks like the preview.
type Block = { size: number; line: number; color: string; before: number; after: number; bold?: boolean; tracking?: number };
const INK = '#3d443f';
export const SHEET = {
  body: { size: 18, line: 1.8, color: INK, before: 0, after: 21 } as Block,
  headings: {
    1: { size: 38, line: 1.22, color: '#293b30', before: 0, after: 27, tracking: -1.3 },
    2: { size: 24, line: 1.4, color: '#394b3c', before: 38, after: 19 },
    3: { size: 22, line: 1.4, color: INK, before: 28, after: 16, bold: true },
    4: { size: 18, line: 1.8, color: INK, before: 0, after: 0 },
    5: { size: 18, line: 1.8, color: INK, before: 0, after: 0 },
    6: { size: 18, line: 1.8, color: INK, before: 0, after: 0 },
  } as Record<number, Block>,
  italic: '#7c8479', link: '#4d7654',
  list: { indent: 25, margin: 15, item: 5 },
  quote: { bar: 3, pad: 20, line: '#a8b692', color: '#6b7967' },
  table: { margin: 20, pad: 8, line: '#cdd5c5', head: '#f0f3e9' },
  image: { margin: 12 },
  footer: { size: 11, bottom: 25, color: '#889189' },
};
const WIDTH = A4.width - 2 * A4.margin, HEIGHT = A4.height - 2 * A4.margin;
// 1 CSS pixel = 0.75 points: 15 twips, 1.5 half-points (font sizes), 6 eighths of a point (borders).
const twips = (px: number) => Math.round(px * 15), half = (px: number) => Math.max(2, Math.round(px * 1.5)), border = (px: number) => Math.round(px * 6);

// Height of a single-spaced line, relative to the font size. Word multiplies it by the line spacing, CSS multiplies
// the font size instead: dividing by this ratio gives lines of the same height as on the sheet.
const NATURAL: Record<string, number> = { 'arial': 1.149, 'times new roman': 1.149, 'georgia': 1.136, 'verdana': 1.215, 'courier new': 1.133, 'segoe ui': 1.33, 'helvetica neue': 1.193, 'helvetica': 1.149, 'roboto': 1.172, 'calibri': 1.221, 'cambria': 1.172, 'consolas': 1.171, 'menlo': 1.164, 'tahoma': 1.207, 'trebuchet ms': 1.161 };
const measured = new Map<string, number>();
function naturalLine(font: string): number {
  const known = NATURAL[font.toLowerCase()] ?? measured.get(font); if (known) return known;
  let ratio = 1.2;
  if (typeof document !== 'undefined' && document.body) {
    const probe = document.createElement('div'); probe.textContent = 'Hg';
    probe.style.cssText = 'position:absolute;visibility:hidden;font-size:200px;line-height:normal;white-space:nowrap'; probe.style.fontFamily = `"${font.replace(/["\\]/g, '')}"`;
    document.body.appendChild(probe); ratio = probe.getBoundingClientRect().height / 200 || ratio; probe.remove();
  }
  measured.set(font, ratio); return ratio;
}

export type WordFonts = { body: string; mono: string };
// «Sistema» is a different font on every computer: Word needs its name. The candidate whose text is exactly as
// wide as the one on screen is the font in use; Apple's own font is not available to Word, so its closest one is used.
export function screenFonts(): WordFonts {
  const plain = { body: 'Arial', mono: 'Courier New' };
  if (typeof document === 'undefined') return plain;
  const pen = document.createElement('canvas').getContext('2d'); if (!pen) return plain;
  const width = (family: string) => { pen.font = `100px ${family}`; return pen.measureText('Quel vituperabile xenofobo zelante, 0123456789 «àèìòù»').width; };
  const find = (stack: string, other: string, names: string[]) => { const target = width(stack); return names.find(name => Math.abs(width(`"${name}", ${other}`) - target) < 0.01); };
  const apple = /Mac|iPhone|iPad/.test(navigator.userAgent), stack = getComputedStyle(document.documentElement).getPropertyValue('--font-writing').trim() || 'system-ui';
  return {
    body: find(stack, 'monospace', ['Segoe UI', 'Roboto', 'Ubuntu', 'Cantarell', 'Noto Sans', 'Inter', 'DejaVu Sans', 'Helvetica Neue', 'Arial']) || (apple ? 'Helvetica Neue' : plain.body),
    // Two monospace fonts can share the same width, so the narrower «sans-serif» is the fallback here.
    mono: find('ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace', 'sans-serif', ['Menlo', 'Consolas', 'Courier New']) || plain.mono,
  };
}
const GENERIC = /^(ui-.*|system-ui|-apple-system|blinkmacsystemfont|sans-serif|inherit|initial|var\(.*)$/i;
function fontName(value: unknown, fonts: WordFonts): string {
  const first = typeof value === 'string' ? value.split(',')[0].trim().replace(/^["']|["']$/g, '') : '';
  if (/^(ui-)?monospace$/i.test(first)) return fonts.mono;
  if (/^(ui-)?serif$/i.test(first)) return 'Times New Roman';
  return !first || GENERIC.test(first) ? fonts.body : first;
}
function pixels(value: unknown, parent: number): number {
  const m = /^([\d.]+)(px|pt|em|rem|%)?$/.exec(String(value ?? '').trim()); if (!m) return parent;
  const n = parseFloat(m[1]), size = m[2] === 'pt' ? n * 4 / 3 : m[2] === 'em' ? n * parent : m[2] === 'rem' ? n * 16 : m[2] === '%' ? n / 100 * parent : n;
  return size > 0 ? size : parent;
}

type Picture = { type: 'png' | 'jpg' | 'gif' | 'bmp'; data: Uint8Array; width?: number; height?: number };
const bytes = (base64: string) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
// Word has no WebP or AVIF: the browser redraws them as PNG. Without a browser, or if a web image cannot be read, nothing.
async function redraw(src: string): Promise<Picture | undefined> {
  if (typeof document === 'undefined') return undefined;
  try {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = src;
    await Promise.race([img.decode(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
    const canvas = document.createElement('canvas'); canvas.width = img.naturalWidth || 600; canvas.height = img.naturalHeight || 400;
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { type: 'png', data: bytes(canvas.toDataURL('image/png').split(',')[1]), width: canvas.width, height: canvas.height };
  } catch { return undefined; }
}
async function pictures(content: JSONContent): Promise<Map<string, Picture>> {
  const found = new Map<string, Picture>(), nodes: JSONContent[] = [];
  (function visit(n: JSONContent) { if (n.type === 'image') nodes.push(n); n.content?.forEach(visit); })(content);
  for (const n of nodes) {
    const src = String(n.attrs?.src || ''); if (!src || found.has(src)) continue;
    const ready = /^data:image\/(png|jpe?g|gif|bmp);base64,([\s\S]+)$/.exec(src), sized = Number(n.attrs?.width) > 0 && Number(n.attrs?.height) > 0;
    const drawn = ready && sized ? undefined : await redraw(src);
    if (ready) found.set(src, { type: ready[1].startsWith('jp') ? 'jpg' : ready[1] as 'png', data: bytes(ready[2]), width: drawn?.width, height: drawn?.height });
    else if (drawn) found.set(src, drawn);
  }
  return found;
}

// Where a block sits: available width and left edge in pixels, inherited color, and the container it belongs to.
type Place = { width: number; indent: number; color: string; bold?: boolean; center?: boolean; keep?: boolean; item?: boolean; cell?: boolean; bar?: number; depth: number };
// A block waiting for its spacing: vertical margins collapse on the sheet, so they are known only next to the neighbours.
// `lead` is half of the space between lines: the sheet puts it above and below the text, Word only below.
type Item = { before: number; after: number; lead: number; table?: boolean; make: (before: number, after: number) => Paragraph | Table };
type Marker = { reference: string; level: number; hanging: number };

const ALIGN: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = { center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED };
const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];
// A list deeper than the nine levels of Word stays on the last one.
const LAST_LEVEL = 8;

class Builder {
  readonly fonts: WordFonts; readonly images: Map<string, Picture>;
  readonly ordered: { reference: string; level: number; start: number }[] = [];
  constructor(fonts: WordFonts, images: Map<string, Picture>) { this.fonts = fonts; this.images = images; }

  // Line spacing (in 240ths of a single line) that gives the CSS line height with these runs, and its half-leading.
  line(block: Block, runs: { size: number; font: string; line: number }[]) {
    const all = runs.length ? runs : [{ size: block.size, font: this.fonts.body, line: block.line }];
    const css = Math.max(block.size * block.line, ...all.map(r => r.size * r.line)), natural = Math.max(...all.map(r => r.size * naturalLine(r.font)));
    return { spacing: Math.round(240 * css / natural), lead: Math.abs(css - natural) / 2 };
  }

  // Inline text. A run carries what was chosen for it or differs from the paragraph style, so the file stays easy to restyle.
  inline(nodes: JSONContent[] = [], block: Block, place: Place, code = false) {
    const children: ParagraphChild[] = [], used: { size: number; font: string; line: number }[] = []; let last: IRunOptions = {};
    const visit = (n: JSONContent) => {
      if (n.type === 'hardBreak') { children.push(new TextRun({ ...last, break: 1 })); return; }
      if (n.type !== 'text') { n.content?.forEach(visit); return; }
      const marks = n.marks || [], has = (type: string) => marks.some(m => m.type === type), attrs = (type: string) => marks.find(m => m.type === type)?.attrs;
      const style = attrs('textStyle') || {}, link = String(attrs('link')?.href || ''), mark = marks.find(m => m.type === 'highlight');
      const size = pixels(style.fontSize, block.size), font = code || has('code') ? this.fonts.mono : fontName(style.fontFamily, this.fonts);
      const line = /^[\d.]+$/.test(String(style.lineHeight ?? '')) ? Number(style.lineHeight) : style.lineHeight ? pixels(style.lineHeight, size) / size : block.line;
      // Same precedence as the style sheet: italics are paler unless the text has a color of its own.
      const color = has('italic') && !style.color && !style.backgroundColor ? SHEET.italic : wordColor(style.color) ? style.color : link ? SHEET.link : block.color;
      const fill = mark ? wordColor(mark.attrs?.color || 'yellow') : wordColor(style.backgroundColor), bold = has('bold') || place.bold;
      used.push({ size, font, line });
      last = {
        ...(bold ? { bold: true } : {}), ...(has('italic') ? { italics: true } : {}), ...(has('underline') || link ? { underline: {} } : {}), ...(has('strike') ? { strike: true } : {}),
        ...(font !== this.fonts.body ? { font } : {}), ...(style.fontSize || size !== block.size ? { size: half(size) } : {}), color: wordColor(color),
        ...(fill ? { shading: { type: ShadingType.CLEAR, fill, color: 'auto' } } : {}),
      };
      const runs = String(n.text || '').split('\n').map((row, i) => new TextRun({ ...last, ...(i ? { break: 1 } : {}), children: row.split('\t').flatMap((part, j) => j ? [new Tab(), part] : [part]) }));
      if (/^(https?:\/\/|mailto:)/i.test(link)) children.push(new ExternalHyperlink({ link, children: runs })); else children.push(...runs);
    };
    nodes.forEach(visit);
    return { children, used, last };
  }

  // Position on the page shared by every paragraph: indent, bar of a quotation, page flow.
  frame(place: Place, marker?: Marker): IParagraphOptions {
    const hanging = marker?.hanging || 0;
    return {
      widowControl: false, ...(place.keep ? { keepNext: true } : {}),
      ...(place.indent || hanging ? { indent: { left: twips(place.indent), ...(hanging ? { hanging: twips(hanging) } : {}) } } : {}),
      ...(place.bar === undefined ? {} : { border: { left: { style: BorderStyle.SINGLE, size: border(SHEET.quote.bar), color: wordColor(SHEET.quote.line), space: Math.max(0, Math.min(31, Math.round((place.indent - hanging - place.bar - SHEET.quote.bar) * 0.75))) } } }),
    };
  }

  text(n: JSONContent, place: Place, marker?: Marker): Item {
    const level = n.type === 'heading' ? Math.max(1, Math.min(6, Number(n.attrs?.level) || 2)) : 0, code = n.type === 'codeBlock';
    const block: Block = level ? { ...SHEET.headings[level], ...(level > 2 ? { color: place.color } : {}) } : { ...SHEET.body, color: place.color };
    const { children, used, last } = this.inline(n.content, block, place, code), standard = this.line(block, []).spacing, { spacing: line, lead } = this.line(block, used);
    const align = ALIGN[n.attrs?.textAlign] || (place.center && !n.attrs?.textAlign ? AlignmentType.CENTER : undefined);
    const [before, after] = level ? [block.before, block.after] : code || place.cell ? [0, 0] : place.item ? [SHEET.list.item, SHEET.list.item] : [block.before, block.after];
    return {
      before, after, lead, make: (b, a) => new Paragraph({
        ...this.frame(place, marker), children, ...(level ? { heading: HEADINGS[level - 1] } : {}), ...(align ? { alignment: align } : {}),
        ...(marker ? { numbering: { reference: marker.reference, level: marker.level } } : {}),
        // The paragraph mark counts in the height of the last line: it gets the look of the last run.
        run: last, spacing: { before: twips(b), after: twips(a), ...(line !== standard ? { line, lineRule: LineRuleType.AUTO } : {}) },
      }),
    };
  }

  list(n: JSONContent, place: Place): Item[] {
    const level = Math.min(LAST_LEVEL, place.depth), numbers = n.type === 'orderedList', reference = numbers ? `numeri-${this.ordered.length + 1}` : 'punti';
    if (numbers) this.ordered.push({ reference, level, start: Number(n.attrs?.start) || 1 });
    const marker = { reference, level, hanging: numbers ? 5 : 15 };
    const inside = { ...place, item: true, depth: place.depth + 1, indent: place.indent + SHEET.list.indent, width: place.width - SHEET.list.indent };
    return margins((n.content || []).flatMap(item => (item.content || []).flatMap((child, i) => i || child.type !== 'paragraph' ? this.blocks([child], inside) : [this.text(child, inside, marker)])), SHEET.list.margin);
  }

  table(n: JSONContent, place: Place): Item {
    const rows = n.content || [], first = (rows[0]?.content || []).flatMap(c => Array.from({ length: Number(c.attrs?.colspan) || 1 }, (_, i) => Number(c.attrs?.colwidth?.[i]) || 0));
    const known = first.reduce((a, b) => a + b, 0), missing = first.filter(w => !w).length, free = Math.max(40 * missing, place.width - known);
    let columns = first.map(w => w || free / missing); const total = columns.reduce((a, b) => a + b, 0);
    if (total > place.width) columns = columns.map(w => w * place.width / total);
    const edge = { style: BorderStyle.SINGLE, size: border(1), color: wordColor(SHEET.table.line) }, pad = twips(SHEET.table.pad);
    // Cells spanning rows push the following ones to the right: needed to know how wide each cell is.
    const busy = columns.map(() => 0);
    const body = rows.map((row, r) => {
      let col = 0; const cells = (row.content || []).map(cell => {
        while (busy[col] > 0) col++;
        const span = Number(cell.attrs?.colspan) || 1, tall = Number(cell.attrs?.rowspan) || 1, head = cell.type === 'tableHeader', width = columns.slice(col, col + span).reduce((a, b) => a + b, 0) || place.width / Math.max(1, columns.length);
        for (let i = col; i < col + span; i++) if (i < busy.length) busy[i] = tall;
        col += span;
        const inside: Place = { width: width - 2 * SHEET.table.pad - 1, indent: 0, color: place.color, bold: head || undefined, center: head || undefined, keep: r < rows.length - 1, cell: true, depth: 0 };
        const items = this.blocks(cell.content, inside);
        return new TableCell({ children: stack(items), margins: { top: pad, left: pad, right: pad, bottom: twips(Math.max(0, SHEET.table.pad - (items.at(-1)?.lead || 0))) }, width: { size: twips(width), type: WidthType.DXA }, ...(span > 1 ? { columnSpan: span } : {}), ...(tall > 1 ? { rowSpan: tall } : {}), ...(head ? { shading: { type: ShadingType.CLEAR, fill: wordColor(SHEET.table.head), color: 'auto' } } : {}) });
      });
      busy.forEach((left, i) => { busy[i] = Math.max(0, left - 1); });
      return new TableRow({ cantSplit: true, children: cells });
    });
    const width = columns.reduce((a, b) => a + b, 0);
    return {
      table: true, lead: 0, before: SHEET.table.margin, after: SHEET.table.margin, make: () => new Table({
        rows: body, columnWidths: columns.map(twips), width: { size: twips(width), type: WidthType.DXA }, layout: TableLayoutType.FIXED,
        ...(place.indent ? { indent: { size: twips(place.indent), type: WidthType.DXA } } : {}),
        borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
      }),
    };
  }

  image(n: JSONContent, place: Place): Item {
    const picture = this.images.get(String(n.attrs?.src || '')), alt = String(n.attrs?.alt || ''), align = n.attrs?.textAlign, given = (v: unknown) => Number(v) > 0 ? Number(v) : 0;
    if (!picture) return this.text({ type: 'paragraph', content: [{ type: 'text', text: `[Immagine: ${alt}]` }] }, place);
    const ratio = given(n.attrs?.width) && given(n.attrs?.height) ? given(n.attrs?.height) / given(n.attrs?.width) : (picture.height || 280) / (picture.width || 450);
    let width = align === 'justify' ? place.width : given(n.attrs?.width) || (given(n.attrs?.height) ? given(n.attrs?.height) / ratio : picture.width || 450);
    width = Math.min(width, place.width, HEIGHT / ratio);
    const run = new ImageRun({ type: picture.type, data: picture.data, transformation: { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(width * ratio)) }, altText: { title: alt || 'Immagine', description: alt || 'Immagine', name: 'Immagine' } });
    // Single spacing and a tiny paragraph mark: the line is as tall as the image.
    return { before: SHEET.image.margin, after: SHEET.image.margin, lead: 0, make: (b, a) => new Paragraph({ ...this.frame(place), alignment: align === 'left' ? AlignmentType.LEFT : align === 'right' ? AlignmentType.RIGHT : AlignmentType.CENTER, children: [run], run: { size: 2 }, spacing: { before: twips(b), after: twips(a), line: 240, lineRule: LineRuleType.AUTO } }) };
  }

  blocks(nodes: JSONContent[] = [], place: Place): Item[] {
    return nodes.flatMap((n): Item[] => {
      if (n.type === 'paragraph' || n.type === 'heading' || n.type === 'codeBlock') return [this.text(n, place)];
      if (n.type === 'bulletList' || n.type === 'orderedList') return this.list(n, place);
      if (n.type === 'table') return [this.table(n, place)];
      if (n.type === 'image') return [this.image(n, place)];
      if (n.type === 'blockquote') { const gap = SHEET.quote.bar + SHEET.quote.pad; return this.blocks(n.content, { ...place, bar: place.indent, indent: place.indent + gap, width: place.width - gap, color: SHEET.quote.color }); }
      if (n.type === 'horizontalRule') return [{ before: 0, after: 0, lead: 0, make: (b, a) => new Paragraph({ ...this.frame(place), children: [], run: { size: 2 }, border: { bottom: { style: BorderStyle.SINGLE, size: border(1), color: wordColor(place.color), space: 0 } }, spacing: { before: twips(b), after: twips(a), line: 20, lineRule: LineRuleType.EXACT } }) }];
      return this.blocks(n.content, place);
    });
  }
}

// Margins of a container (a list) merge with those of its first and last block.
function margins(items: Item[], size: number): Item[] {
  if (items.length) { items[0].before = Math.max(items[0].before, size); const last = items[items.length - 1]; last.after = Math.max(last.after, size); }
  return items;
}
const spacer = (px: number) => new Paragraph({ children: [], widowControl: false, run: { size: 2 }, spacing: { before: 0, after: 0, line: Math.max(20, twips(px)), lineRule: LineRuleType.EXACT } });
// Between two blocks the sheet shows the larger of the two margins. Programs disagree on adding or merging them,
// so the whole gap is written on one side only. Tables have no spacing in Word: their neighbour carries it.
function stack(items: Item[]): (Paragraph | Table)[] {
  const gaps = items.map((item, i) => Math.max(0, i ? Math.max(items[i - 1].after, item.before) - items[i - 1].lead + item.lead : item.before + item.lead)), out: (Paragraph | Table)[] = [];
  const above = (i: number) => i === 0 || items[i - 1].table || items[i].before > items[i - 1].after && !items[i].table;
  items.forEach((item, i) => {
    if (item.table && above(i) && gaps[i] > 0) out.push(spacer(gaps[i]));
    out.push(item.make(above(i) ? gaps[i] : 0, i === items.length - 1 ? item.after : above(i + 1) ? 0 : gaps[i + 1]));
  });
  // Word wants a paragraph after the last table of a page or of a cell.
  if (!items.length || items[items.length - 1].table) out.push(spacer(1));
  return out;
}

export async function exportDocx(content: JSONContent, options: { title?: string; fonts?: WordFonts } = {}) {
  const fonts = options.fonts || screenFonts(), builder = new Builder(fonts, await pictures(content));
  const children = stack(builder.blocks(content.content, { width: WIDTH, indent: 0, color: INK, depth: 0 }));
  const look = (block: Block) => ({
    run: { font: fonts.body, size: half(block.size), color: wordColor(block.color), bold: !!block.bold, italics: false, ...(block.tracking ? { characterSpacing: twips(block.tracking) } : {}) },
    paragraph: { spacing: { before: twips(block.before), after: twips(block.after), line: builder.line(block, []).spacing, lineRule: LineRuleType.AUTO } },
  });
  const heading = (level: number) => { const style = look(SHEET.headings[level]); return { ...style, paragraph: { ...style.paragraph, outlineLevel: level - 1 } }; };
  const body = look(SHEET.body), plain = { font: fonts.body, size: half(SHEET.body.size), color: wordColor(INK), bold: false, italics: false };
  const small = { font: fonts.body, size: half(SHEET.footer.size), color: wordColor(SHEET.footer.color) };
  // The last line of a page keeps its space below out of the text area, as on the sheet.
  const bottom = A4.margin - 2 * builder.line(SHEET.body, []).lead;
  const marker = (level: number, bullet?: string, start = 1) => ({ level, start, format: bullet ? LevelFormat.BULLET : LevelFormat.DECIMAL, text: bullet || `%${level + 1}.`, alignment: bullet ? AlignmentType.LEFT : AlignmentType.RIGHT, style: { run: { ...plain, ...(bullet ? { font: 'Arial' } : {}) }, paragraph: { indent: { left: twips(SHEET.list.indent * (level + 1)), hanging: twips(bullet ? 15 : 5) } } } });
  return Packer.toBlob(new Document({
    creator: 'Scrivia — Argument writing', title: options.title, compatibility: { version: 15 },
    styles: { default: {
      // Kerning is on in the browser and off in Word: without it the lines would break at other words.
      document: { run: { ...body.run, kern: 2, language: { value: 'it-IT' } }, paragraph: body.paragraph },
      heading1: heading(1), heading2: heading(2), heading3: heading(3), heading4: heading(4), heading5: heading(5), heading6: heading(6),
    }, paragraphStyles: [{ id: 'Footer', name: 'footer', basedOn: 'Normal', run: small, paragraph: { alignment: AlignmentType.RIGHT, spacing: { before: 0, after: 0, line: 240, lineRule: LineRuleType.AUTO } } }] },
    numbering: { config: [
      { reference: 'punti', levels: Array.from({ length: LAST_LEVEL + 1 }, (_, i) => marker(i, ['•', '◦', '▪'][Math.min(i, 2)])) },
      ...builder.ordered.map(list => ({ reference: list.reference, levels: Array.from({ length: list.level + 1 }, (_, i) => marker(i, undefined, i === list.level ? list.start : 1)) })),
    ] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: twips(A4.margin), bottom: twips(bottom), left: twips(A4.margin), right: twips(A4.margin), header: twips(SHEET.footer.bottom), footer: twips(SHEET.footer.bottom) } } },
      footers: { default: new Footer({ children: [new Paragraph({ style: 'Footer', children: [new TextRun({ children: ['Pagina ', PageNumber.CURRENT, ' di ', PageNumber.TOTAL_PAGES] })] })] }) },
      children,
    }],
  }));
}
