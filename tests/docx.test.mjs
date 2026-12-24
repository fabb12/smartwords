import test from 'node:test';
import assert from 'node:assert/strict';
import mammoth from 'mammoth';
import {exportDocx} from '../lib/docx.ts';
test('Word export preserves paragraphs, headings, lists and table text',async()=>{
 const text=t=>({type:'text',text:t});
 const blob=await exportDocx({type:'doc',content:[{type:'heading',attrs:{level:1},content:[text('Titolo di prova')]},{type:'paragraph',content:[{...text('Testo in grassetto'),marks:[{type:'bold'}]}]},{type:'bulletList',content:[{type:'listItem',content:[{type:'paragraph',content:[text('Elemento lista')]}]}]},{type:'table',content:[{type:'tableRow',content:[{type:'tableCell',content:[{type:'paragraph',content:[text('Cella di prova')]}]}]}]}]});
 const result=await mammoth.extractRawText({buffer:Buffer.from(await blob.arrayBuffer())});
 for(const expected of ['Titolo di prova','Testo in grassetto','Elemento lista','Cella di prova'])assert.ok(result.value.includes(expected));
 const html=await mammoth.convertToHtml({buffer:Buffer.from(await blob.arrayBuffer())});assert.ok(html.value.includes('<strong>Testo in grassetto</strong>'));
});

test('Word export accepts rgb(), short and translucent colors instead of failing', async () => {
  const { wordColor } = await import('../lib/docx.ts');
  assert.equal(wordColor('rgb(15, 138, 77)'), '0F8A4D'); assert.equal(wordColor('#285c8e'), '285C8E'); assert.equal(wordColor('#abc'), 'AABBCC');
  assert.equal(wordColor('rgba(0, 0, 0, 0.5)'), '808080'); assert.equal(wordColor('#ffc8004d'), 'FFEEB2'); assert.equal(wordColor('red'), 'FF0000');
  assert.equal(wordColor('var(--x)'), undefined); assert.equal(wordColor(null), undefined);
  const text = (t, marks) => ({ type: 'text', text: t, marks });
  const blob = await exportDocx({ type: 'doc', content: [{ type: 'paragraph', content: [
    text('Verde', [{ type: 'textStyle', attrs: { color: 'rgb(15, 138, 77)' } }]), text(' strano', [{ type: 'textStyle', attrs: { color: 'hsl(1 2% 3%)' } }]), text(' evidenziato', [{ type: 'highlight', attrs: { color: '#ffc8004d' } }]),
  ] }] });
  const { default: JSZip } = await import('jszip'), xml = await (await JSZip.loadAsync(await blob.arrayBuffer())).file('word/document.xml').async('string');
  assert.match(xml, /w:color w:val="0F8A4D"/); assert.match(xml, /w:fill="FFEEB2"/);
});

const parts = async (doc, options) => {
  const { default: JSZip } = await import('jszip'), zip = await JSZip.loadAsync(await (await exportDocx({ type: 'doc', content: doc }, { fonts: { body: 'Arial', mono: 'Courier New' }, ...options })).arrayBuffer());
  const read = name => zip.file('word/' + name).async('string');
  return { document: await read('document.xml'), styles: await read('styles.xml'), numbering: await read('numbering.xml'), footer: await read('footer1.xml') };
};
const words = (t, ...marks) => ({ type: 'text', text: t, marks });
const para = (t, attrs) => ({ type: 'paragraph', attrs, content: t ? [words(t)] : [] });
const styleOf = (xml, id) => xml.match(new RegExp(`<w:style [^>]*w:styleId="${id}"[\\s\\S]*?</w:style>`))[0];

test('il foglio di Word usa le stesse misure dell’anteprima (app/globals.css)', async () => {
  const { SHEET } = await import('../lib/docx.ts'), { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = selector => css.split('}').map(r => r.split('{')).filter(r => r.length === 2 && r[0].trim() === selector).map(r => r[1]).join(';');
  const has = (selector, ...declarations) => { for (const d of declarations) assert.ok(rule(selector).split(';').includes(d), `${selector}: ${d}`); };
  const { body, headings: h, list, quote, table, image } = SHEET;
  has('.manuscript', `font-size:${body.size}px`, `line-height:${body.line}`, `color:${body.color}`); has('.manuscript p', `margin:0 0 ${body.after}px`);
  has('.manuscript h1', `font-size:${h[1].size}px`, 'font-weight:400', `line-height:${h[1].line}`, `letter-spacing:${h[1].tracking}px`, `margin:0 0 ${h[1].after}px`, `color:${h[1].color}`);
  has('.manuscript h2', `font-size:${h[2].size}px`, 'font-weight:400', `line-height:${h[2].line}`, `margin:${h[2].before}px 0 ${h[2].after}px`, `color:${h[2].color}`);
  has('.manuscript h3', `font-size:${h[3].size}px`, 'font-weight:600', `line-height:${h[3].line}`, `margin:${h[3].before}px 0 ${h[3].after}px`);
  has('.manuscript em', `color:${SHEET.italic}`); has('.manuscript a', `color:${SHEET.link}`);
  has('.manuscript ul,.manuscript ol', `padding-left:${list.indent}px`, `margin:${list.margin}px 0`); has('.manuscript li p', `margin:${list.item}px 0`);
  has('.manuscript blockquote', `border-left:${quote.bar}px solid ${quote.line}`, `padding-left:${quote.pad}px`, `color:${quote.color}`);
  has('.manuscript table', `margin:${table.margin}px 0`); has('.manuscript td,.manuscript th', `border:1px solid ${table.line}`, `padding:${table.pad}px`); has('.manuscript th', `background:${table.head}`);
  has('.manuscript img', `margin:${image.margin}px auto`);
});

test('Word: foglio A4, dimensioni, colori e interlinea dell’anteprima come stili modificabili', async () => {
  const { document, styles, footer } = await parts([{ type: 'heading', attrs: { level: 1 }, content: [words('Titolo')] }, para('Testo')], { title: 'Prova' });
  assert.match(document, /w:pgSz w:w="11906" w:h="16838"/); assert.match(document, /w:top="1140"/); assert.match(document, /w:left="1140"/);
  const base = styles.match(/<w:docDefaults>[\s\S]*<\/w:docDefaults>/)[0], h1 = styleOf(styles, 'Heading1');
  assert.match(base, /w:ascii="Arial"/); assert.match(base, /<w:sz w:val="27"\/>/); assert.match(base, /w:color w:val="3D443F"/); assert.match(base, /w:line="376"/); // 18px, 1.8 / 1.149
  assert.match(h1, /<w:sz w:val="57"\/>/); assert.match(h1, /w:color w:val="293B30"/); assert.match(h1, /<w:b w:val="false"\/>/);
  assert.match(footer, /Pagina /); assert.match(footer, /PAGE/); assert.match(footer, /NUMPAGES/);
  assert.equal(new Set([...styles.matchAll(/w:styleId="([^"]+)"/g)].map(m => m[1])).size, [...styles.matchAll(/w:styleId="/g)].length);
});

test('Word: righe vuote, spazi ripetuti e spazio tra i blocchi restano quelli del foglio', async () => {
  const { document } = await parts([para('Uno'), para(''), para('Tre   spazi'), { type: 'heading', attrs: { level: 2 }, content: [words('Titolo')] }, para('Fine')]);
  const spacing = [...document.matchAll(/<w:spacing ([^/]*)\/>/g)].map(m => ({ before: +m[1].match(/w:before="(\d+)"/)[1], after: +m[1].match(/w:after="(\d+)"/)[1] }));
  assert.equal(spacing.length, 5); assert.match(document, /xml:space="preserve">Tre   spazi</);
  // 21px between paragraphs, on one side only; before a heading its larger margin (38px) wins, corrected by the line spacing.
  assert.deepEqual(spacing[1], { before: 0, after: 315 }); assert.equal(spacing[2].after, 0);
  const lead = (size, line) => (size * line - size * 1.149) / 2, gap = Math.round((38 - lead(18, 1.8) + lead(24, 1.4)) * 15); assert.equal(spacing[3].before, gap);
});

test('Word: gli elenchi sono elenchi veri, annidati, con il numero iniziale', async () => {
  const item = (...content) => ({ type: 'listItem', content });
  const { document, numbering } = await parts([
    { type: 'bulletList', content: [item(para('Uno'), { type: 'bulletList', content: [item(para('Dentro'))] })] },
    { type: 'orderedList', attrs: { start: 5 }, content: [item(para('Cinque')), item(para('Sei'))] }, { type: 'orderedList', attrs: { start: 1 }, content: [item(para('Da capo'))] },
  ]);
  assert.deepEqual([...document.matchAll(/w:ilvl w:val="(\d)"/g)].map(m => m[1]), ['0', '1', '0', '0', '0']);
  const ids = [...document.matchAll(/w:numId w:val="(\d+)"/g)].map(m => m[1]); assert.equal(ids[0], ids[1]); assert.equal(ids[2], ids[3]); assert.equal(new Set(ids).size, 3);
  assert.match(numbering, /<w:start w:val="5"\/>/); assert.doesNotMatch(document, /•|5\./);
});

test('Word: corsivo, link, carattere e dimensione seguono le regole dell’anteprima', async () => {
  const style = attrs => ({ type: 'textStyle', attrs });
  const { document } = await parts([{ type: 'paragraph', content: [
    words('corsivo', { type: 'italic' }), words('corsivo blu', { type: 'italic' }, style({ color: '#285c8e' })), words('link', { type: 'link', attrs: { href: 'https://example.com' } }),
    words('grande', style({ fontFamily: 'Georgia, serif', fontSize: '24px' })), words('punti', style({ fontSize: '12pt' })), words('codice', { type: 'code' }),
  ] }]);
  const run = t => [...document.matchAll(/<w:r>[\s\S]*?<\/w:r>/g)].map(m => m[0]).find(r => r.includes(`>${t}<`));
  assert.match(run('corsivo'), /<w:i\/>[\s\S]*7C8479/); assert.match(run('corsivo blu'), /285C8E/); assert.match(run('link'), /<w:u [\s\S]*4D7654|4D7654[\s\S]*<w:u /);
  assert.match(run('grande'), /w:ascii="Georgia"/); assert.match(run('grande'), /<w:sz w:val="36"\/>/); assert.match(run('punti'), /<w:sz w:val="24"\/>/); assert.match(run('codice'), /w:ascii="Courier New"/);
  assert.doesNotMatch(run('corsivo'), /w:sz|w:rFonts/);
});

test('Word: tabelle con bordi, larghezze e celle unite', async () => {
  const cell = (type, t, attrs) => ({ type, attrs, content: [para(t)] });
  const { document } = await parts([{ type: 'table', content: [
    { type: 'tableRow', content: [cell('tableHeader', 'A', { colwidth: [120] }), cell('tableHeader', 'B'), cell('tableHeader', 'C')] },
    { type: 'tableRow', content: [cell('tableCell', 'alta', { rowspan: 2 }), cell('tableCell', 'larga', { colspan: 2 })] }, { type: 'tableRow', content: [cell('tableCell', 'x'), cell('tableCell', 'y')] },
  ] }]);
  assert.deepEqual([...document.matchAll(/<w:gridCol w:w="(\d+)"\/>/g)].map(m => +m[1]), [1800, 3915, 3915]);
  assert.match(document, /CDD5C5/); assert.match(document, /w:fill="F0F3E9"/); assert.match(document, /<w:gridSpan w:val="2"\/>/); assert.match(document, /<w:vMerge w:val="restart"\/>/); assert.match(document, /<w:jc w:val="center"\/>/);
  assert.match(document, /<\/w:tbl><w:p>/);
});
