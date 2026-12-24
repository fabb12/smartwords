import { Editor } from '@tiptap/core';
import { desktop } from './desktop.ts';
import { documentExtensions } from './document-extensions.ts';
import { A4, Pagination, paginateNow } from './pagination.ts';

// PDF: the document is laid out again on the same A4 sheets of the «1 pagina» view, whatever view, zoom, theme or
// screen is in use, and only those sheets are printed. Pages break where they do in the preview, and the text of the
// PDF is real text in the same fonts. The desktop app writes the file; browsers do it from their print window.
async function sheets(source: Editor): Promise<HTMLElement> {
  const shown = source.state, content = source.getJSON();
  const root = document.createElement('div'), paper = document.createElement('div');
  root.className = 'print-sheets paged a4-stack'; root.setAttribute('aria-hidden', 'true'); root.inert = true; paper.className = 'paper';
  for (const [name, px] of Object.entries({ width: A4.width, height: A4.height, margin: A4.margin, gap: A4.gap })) paper.style.setProperty('--page-' + name, px + 'px');
  root.appendChild(paper); document.body.appendChild(root);
  const ready = () => Promise.all([document.fonts?.ready, ...[...root.querySelectorAll('img')].map(img => img.decode().catch(() => {}))]);
  const editor = new Editor({ element: paper, extensions: [...documentExtensions, Pagination], content, editable: false, editorProps: { attributes: { class: 'manuscript' } } });
  try {
    await ready();
    const total = paginateNow(editor.view, shown), copy = editor.view.dom.cloneNode(true) as HTMLElement;
    // A plain copy is printed: the live editor would measure itself again on the printed page.
    copy.dataset.page = '1'; copy.removeAttribute('contenteditable'); copy.style.setProperty('--page-total', `"${total}"`);
    editor.destroy(); paper.textContent = ''; paper.appendChild(copy);
    await ready(); prepareBreaks(copy);
    return root;
  } catch (err) { root.remove(); throw err; } finally { if (!editor.isDestroyed) editor.destroy(); }
}

// The spacers between the pages of the preview become the starts of the printed sheets (rules in app/globals.css).
function prepareBreaks(copy: HTMLElement) {
  const stops = [...copy.querySelectorAll<HTMLElement>('.a4-page-break')], top = copy.getBoundingClientRect().top;
  const changes = stops.map(stop => {
    const box = stop.getBoundingClientRect(), page = 1 + Math.round((box.bottom - top - A4.margin) / (A4.height + A4.gap));
    let first = stop; while (!first.previousSibling && first.parentElement && first.parentElement !== copy) first = first.parentElement;
    // The bar of a quotation that goes on to the next page is hidden in the margins of both sheets.
    const bars: HTMLElement[][] = [];
    for (let quote = stop.closest('blockquote'); quote; quote = quote.parentElement?.closest('blockquote') || null) {
      const left = quote.getBoundingClientRect().left, cover = (x: number, height: number) => { const el = document.createElement('i'); el.className = 'quote-cover'; el.style.cssText = `margin-left:${x}px;height:${height}px`; return el; };
      bars.push([cover(left - box.left, A4.margin), ...(quote.contains(first) && quote !== first ? [cover(left - first.getBoundingClientRect().left, Math.max(0, box.height - A4.margin - A4.gap))] : [])]);
    }
    return { stop, page, first, bars };
  });
  for (const { stop, page, first, bars } of changes) {
    stop.dataset.page = String(page);
    // A break at the very start of a block moves the block to the new sheet with its margin, which the preview leaves behind.
    for (let el = stop; el !== first;) { el = el.parentElement!; el.style.marginTop = '0'; }
    for (const [head, tail] of bars) { stop.appendChild(head); if (tail) first.parentElement!.insertBefore(tail, first); }
  }
}

// Resolves to true when the file has been written (desktop app) and to false when the browser shows its print window
// or the user cancels.
export async function savePdf(editor: Editor, name: string): Promise<boolean> {
  const root = await sheets(editor), page = document.createElement('style'), html = document.documentElement, theme = html.dataset.theme, title = document.title;
  page.textContent = '@page{size:A4;margin:0}'; document.head.appendChild(page);
  // White paper also from the dark theme; browsers propose the page title as the name of the PDF.
  html.dataset.theme = 'light'; document.title = name;
  let done = false;
  const restore = () => { if (done) return; done = true; window.removeEventListener('afterprint', restore); window.removeEventListener('pointerdown', restore); root.remove(); page.remove(); if (theme) html.dataset.theme = theme; else delete html.dataset.theme; document.title = title; };
  const save = desktop()?.savePdf;
  if (save) { try { return await save(name); } finally { restore(); } }
  // Phones return from print() at once: the sheets stay until printing ends, or until the page is used again.
  window.addEventListener('afterprint', restore); window.addEventListener('pointerdown', restore);
  try { window.print(); } catch (err) { restore(); throw err; }
  return false;
}
