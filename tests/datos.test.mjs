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
