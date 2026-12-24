import test from 'node:test';
import assert from 'node:assert/strict';
import { docToMarkdown, docToText } from '../lib/plain-export.ts';

const t = (text, ...marks) => ({ type: 'text', text, marks: marks.map(m => typeof m === 'string' ? { type: m } : m) });
const p = (content, attrs) => ({ type: 'paragraph', attrs, content: typeof content === 'string' ? content ? [t(content)] : [] : content });
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [t(text)] });
const li = (...content) => ({ type: 'listItem', content }), ul = (...content) => ({ type: 'bulletList', content }), ol = (start, ...content) => ({ type: 'orderedList', attrs: { start }, content });
const md = (...content) => docToMarkdown({ type: 'doc', content }).replace(/\n$/, ''), txt = (...content) => docToText({ type: 'doc', content }).replace(/\n$/, '');
const size = px => ({ type: 'textStyle', attrs: { fontSize: px + 'px' } });

test('Markdown: titoli, enfasi, link e sottolineato', () => {
  assert.equal(md(h(1, 'Titolo'), h(3, 'Minore')), '# Titolo\n\n### Minore');
  assert.equal(md(p([t('un '), t('grassetto', 'bold'), t(' e '), t('corsivo', 'italic'), t(', '), t('tutti e due', 'bold', 'italic'), t('.')])), 'un **grassetto** e *corsivo*, ***tutti e due***.');
  assert.equal(md(p([t('sotto', 'underline'), t(' '), t('evidenza', 'highlight'), t(' '), t('no', 'strike'), t(' '), t('a`b', 'code')])), '<u>sotto</u> <mark>evidenza</mark> ~~no~~ ``a`b``');
  assert.equal(md(p([t('sito', { type: 'link', attrs: { href: 'https://example.com/a (b)' } })])), '[sito](<https://example.com/a (b)>)');
});

test('Markdown: gli spazi stanno fuori dai marcatori e le parole spezzate da dimensioni diverse si riuniscono', () => {
  assert.equal(md(p([t('parola ', 'bold'), t('dopo')])), '**parola** dopo');
  assert.equal(md(p([t('uno ', 'bold', size(18)), t('due', 'bold', size(24))])), '**uno due**');
  assert.equal(md(p([t('uno', 'bold'), t(' '), t('due', 'bold')])), '**uno due**');
  assert.equal(md(p([t('grassetto ', 'bold'), t('e corsivo', 'bold', 'italic')])), '**grassetto *e corsivo***');
  // Between punctuation and a letter the asterisks would stay on the page: HTML tags instead.
  assert.equal(md(p([t('«Nota»', 'bold'), t('testo')])), '<strong>«Nota»</strong>testo');
  assert.equal(md(p([t('a', 'italic'), t('b', 'bold')])), '*a*<strong>b</strong>');
});

test('Markdown: elenchi annidati, numerazione, citazioni, codice', () => {
  assert.equal(md(ul(li(p('uno'), ul(li(p('dentro')))), li(p('due')))), '- uno\n  - dentro\n- due');
  assert.equal(md(ol(5, li(p('cinque'), p('ancora')), li(p('sei')))), '5. cinque\n\n   ancora\n6. sei');
  assert.equal(md(ul(li(p('a'))), ul(li(p('b')))), '- a\n\n<!-- -->\n\n- b');
  assert.equal(md({ type: 'blockquote', content: [p('una'), p('due')] }), '> una\n>\n> due');
  assert.equal(md({ type: 'codeBlock', attrs: { language: 'js' }, content: [t('a\n  b')] }), '```js\na\n  b\n```');
});

test('Markdown: il testo che somiglia a Markdown resta testo', () => {
  assert.equal(md(p('# non titolo')), '\\# non titolo'); assert.equal(md(p('1. non elenco')), '1\\. non elenco'); assert.equal(md(p('- non elenco')), '\\- non elenco');
  assert.equal(md(p('a*b*c_d_ [x] <i>')), 'a\\*b\\*c\\_d\\_ \\[x\\] \\<i>');
});

test('Markdown: righe vuote, spazi ripetuti, a capo e allineamento', () => {
  assert.equal(md(p('a'), p(''), p('b')), 'a\n\n<br>\n\nb'); assert.equal(md(p('a   b')), 'a \u00a0\u00a0b');
  assert.equal(md(p([t('a'), { type: 'hardBreak' }, t('b')])), 'a\\\nb');
  assert.equal(md(p('mezzo', { textAlign: 'center' })), '<div align="center">\n\nmezzo\n\n</div>');
});

test('Markdown: tabelle con celle unite e immagini in fondo al file', () => {
  const cell = (type, text, attrs) => ({ type, attrs, content: [p(text)] });
  assert.equal(md({ type: 'table', content: [{ type: 'tableRow', content: [cell('tableHeader', 'A'), cell('tableHeader', 'B')] }, { type: 'tableRow', content: [cell('tableCell', 'x|y', { colspan: 2 })] }] }), '| A | B |\n| --- | --- |\n| x\\|y |  |');
  const src = 'data:image/png;base64,AAAA', image = { type: 'image', attrs: { src, alt: 'Nave' } };
  assert.equal(md(image, p('dopo'), image), `![Nave][immagine-1]\n\ndopo\n\n![Nave][immagine-1]\n\n[immagine-1]: ${src}`);
});

test('Testo: capoversi, righe vuote, elenchi e tabelle', () => {
  assert.equal(txt(h(1, 'Titolo'), p('a   b'), p(''), p('c')), 'Titolo\n\na   b\n\n\n\nc');
  assert.equal(txt(ul(li(p('uno'), ol(3, li(p('tre')))), li(p('due')))), '• uno\n  3. tre\n• due');
  assert.equal(txt({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('a')] }, { type: 'tableCell', content: [p('b')] }] }] }), 'a\tb');
  assert.equal(txt({ type: 'image', attrs: { alt: 'Nave' } }), '[Immagine: Nave]');
});
