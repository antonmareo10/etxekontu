// Genera data/municipios.csv a partir de data/municipios.json (los mismos datos que usa la web).
// Separador «;» y UTF-8 con BOM para que se abra bien en Excel; sin decimales.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const TERRITORIO = { '01': 'Araba/Álava', 20: 'Gipuzkoa', 48: 'Bizkaia' };
const LETRAS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const celda = (v) => (v == null ? '' : /[;"\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));

export function aCSV(munis) {
  const cab = ['codigo_ine', 'territorio', 'municipio', 'certificados_vivienda_vigentes', ...LETRAS.map((l) => `letra_${l}`), 'coste_teorico_mediano_eur_ano'];
  const filas = [...munis]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((m) => [m.id, TERRITORIO[m.c], m.n, m.cert, ...LETRAS.map((l) => m.dist?.[l] ?? 0), m.coste ?? null].map(celda).join(';'));
  return `﻿${[cab.join(';'), ...filas].join('\r\n')}\r\n`;
}

const raiz = new URL('../', import.meta.url);
export const leerMunicipios = () => JSON.parse(readFileSync(new URL('data/municipios.json', raiz), 'utf8'));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('data/municipios.csv', raiz), aCSV(leerMunicipios()));
  console.log('data/municipios.csv escrito');
}
