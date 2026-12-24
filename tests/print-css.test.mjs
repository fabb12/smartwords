import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Il PDF si ottiene dalla stampa del browser: nelle viste a più pagine il testo era impaginato a colonne più larghe
// del foglio A4 e le colonne oltre la prima venivano tagliate (metà del documento mancava nel PDF).
const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const printBlocks = [...css.matchAll(/@media print\{((?:[^{}]|\{[^{}]*\})*)\}/g)].map(m => m[1]);
const rule = (selector) => printBlocks.flatMap(b => [...b.matchAll(/([^{}]+)\{([^{}]*)\}/g)]).filter(m => m[1].split(',').map(s => s.trim()).includes(selector)).map(m => m[2]).join(';');

test('in stampa la vista a più pagine non usa colonne né la larghezza della griglia', () => {
  const grid = rule('.page-grid .manuscript');
  for (const declaration of ['width:auto', 'height:auto', 'min-height:0', 'column-count:auto', 'column-wrap:nowrap', 'column-height:auto']) assert.ok(grid.includes(declaration), declaration);
});

test('in stampa le pagine sono bianche anche in tema scuro', () => {
  assert.match(rule(':root[data-theme=dark] .paged .canvas'), /background:#fff!important/);
  assert.match(rule(':root[data-theme=dark]'), /color-scheme:light/);
});

test('la stampa usa le dimensioni del testo e i margini dell’anteprima A4', () => {
  assert.match(rule('.manuscript'), /font-size:18px/); assert.match(rule('.manuscript h1'), /font-size:38px/);
  assert.match(css, /@page\{size:A4;margin:76px 75px 75px 76px\}/);
});

test('il PDF contiene solo i fogli preparati, ognuno dal suo salto di pagina', () => {
  assert.match(rule('body:has(>.print-sheets)>:not(.print-sheets)'), /display:none!important/);
  for (const declaration of ['display:block!important', 'height:76px!important', 'break-before:page']) assert.ok(rule('.print-sheets .a4-page-break').includes(declaration), declaration);
  assert.match(rule('.manuscript *'), /print-color-adjust:exact/);
});
