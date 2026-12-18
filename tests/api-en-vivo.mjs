// Comprueba contra la API real del Gobierno Vasco que sigue respondiendo como espera la web.
// Usa la red, así que no corre con `npm test`; se lanza con `npm run test:vivo`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normLegacy, normV2 } from '../js/app.js';

const API = 'https://api.euskadi.eus';
const pedir = async (ruta) => {
  const r = await fetch(API + ruta, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
  assert.equal(r.status, 200, ruta);
  return r.json();
};
const ruta = (v2) => `/energy-efficiency${v2 ? '/v2' : ''}/certificates/counties/48/municipalities/020?address=${encodeURIComponent('Licenciado Poza 69')}&itemsOfPage=100&currentPage=1`;

test('API de certificados, esquema histórico', async () => {
  const d = await pedir(ruta(false));
  assert.ok(Array.isArray(d.items) && d.items.length > 0);
  const c = d.items.map(normLegacy)[0];
  assert.match(c.letra, /^[A-G]$/);
});

test('API de certificados, V2', async () => {
  const d = await pedir(ruta(true));
  assert.ok(Array.isArray(d.certificates));
  for (const c of d.certificates.map(normV2)) assert.ok(!c.letra || /^[A-G]$/.test(c.letra));
});

test('API de Udalmap, indicador 69', async () => {
  const d = await pedir('/udalmap/indicators/69/municipalities');
  assert.ok(d);
});
