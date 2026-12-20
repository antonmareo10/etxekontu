// Coherencia de los datos agregados y de los textos en los dos idiomas: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEXTOS } from '../js/i18n.js';
import { aCSV, leerMunicipios } from '../scripts/csv.mjs';

const munis = leerMunicipios();
const eus = JSON.parse(readFileSync(new URL('../data/euskadi.json', import.meta.url), 'utf8'));

test('los 252 municipios de Euskadi, con código INE único', () => {
  assert.equal(munis.length, 252);
  assert.equal(new Set(munis.map((m) => m.id)).size, 252);
  for (const m of munis) assert.match(m.id, /^(01|20|48)\d{3}$/);
});

test('en cada municipio, las letras suman el total de certificados', () => {
  for (const m of munis) assert.equal(Object.values(m.dist).reduce((a, b) => a + b, 0), m.cert, m.n);
});

test('los totales de Euskadi cuadran con la suma por letra', () => {
  assert.equal(Object.values(eus.dist).reduce((a, b) => a + b, 0), eus.n_residenciales);
});

test('el CSV descargable está al día con los datos de la web', () => {
  assert.equal(readFileSync(new URL('../data/municipios.csv', import.meta.url), 'utf8'), aCSV(munis));
});

test('cada texto existe en euskera y en castellano', () => {
  const eu = Object.keys(TEXTOS.eu).sort(), es = Object.keys(TEXTOS.es).sort();
  assert.deepEqual(eu.filter((k) => !es.includes(k)), [], 'solo en euskera');
  assert.deepEqual(es.filter((k) => !eu.includes(k)), [], 'solo en castellano');
  for (const k of eu) assert.ok(TEXTOS.eu[k].trim() && TEXTOS.es[k].trim(), k);
});

test('la web se puede instalar: manifiesto con nombre, colores e iconos que existen y miden lo que dicen', () => {
  const man = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(man.short_name, 'Etxekontu');
  assert.equal(man.display, 'standalone');
  assert.equal(man.start_url, '/');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(html, new RegExp(`<meta name="theme-color" content="${man.theme_color}">`));
  const tamanos = new Set();
  for (const ic of man.icons) {
    const png = readFileSync(new URL(`..${ic.src}`, import.meta.url));
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    assert.equal(`${w}x${h}`, ic.sizes, ic.src);
    tamanos.add(`${ic.purpose}:${ic.sizes}`);
  }
  for (const t of ['any:192x192', 'any:512x512', 'maskable:512x512']) assert.ok(tamanos.has(t), t);
});
