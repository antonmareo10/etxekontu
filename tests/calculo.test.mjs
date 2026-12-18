// Pruebas de las funciones de cálculo y búsqueda (sin red ni navegador): npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRECIOS, FACTOR_EPNR, estado, tipoEnergia, normLegacy, normV2, coste, ahorroMejora,
  buscarMuni, limpiarCalle, alternativasCalle, direccion, agrupar, kontsonantez, fecha,
} from '../js/app.js';

const cerca = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test('tipoEnergia reconoce los nombres del registro', () => {
  assert.equal(tipoEnergia('Gas natural'), 'gas');
  assert.equal(tipoEnergia('GasNatural'), 'gas');
  assert.equal(tipoEnergia('Electricidad'), 'elec');
  assert.equal(tipoEnergia('Gasóleo-C'), 'gasoleo');
  assert.equal(tipoEnergia('GLP (Butano, propano...)'), 'glp');
  assert.equal(tipoEnergia('Pellets'), 'pellet');
  assert.equal(tipoEnergia('Biomasa no densificada'), 'biomasa');
  assert.equal(tipoEnergia(''), null);
});

test('coste con consumo por fuente: kWh × precio × superficie', () => {
  const c = { area: 80, viviendas: 1, vectores: { gas: 100, elec: 20 } };
  const r = coste(c);
  cerca(r.anual, (100 * PRECIOS.gas.v + 20 * PRECIOS.elec.v) * 80);
  assert.equal(r.metodo, 'vectores');
  cerca(r.mes, r.anual / 12);
});

test('coste sin consumo por fuente: energía primaria → final con el coeficiente del RITE', () => {
  const c = { area: 100, viviendas: 1, vectores: {}, calTipo: 'gas', acsTipo: 'gas', epnrPartes: { cal: 119, acs: 0, ref: 0 } };
  const r = coste(c);
  cerca(r.anual, (119 / FACTOR_EPNR.gas) * PRECIOS.gas.v * 100);
  assert.equal(r.metodo, 'epnr');
});

test('coste reparte la superficie entre las viviendas del edificio', () => {
  const uno = coste({ area: 90, viviendas: 1, vectores: { gas: 100 } });
  const tres = coste({ area: 270, viviendas: 3, vectores: { gas: 100 } });
  cerca(uno.anual, tres.anual);
});

test('coste no inventa cifras cuando faltan datos o no tienen sentido', () => {
  assert.equal(coste({ area: null, viviendas: 1, vectores: { gas: 100 } }), null);
  assert.equal(coste({ area: 10, viviendas: 1, vectores: { gas: 100 } }), null); // menos de 15 m² por vivienda
  assert.equal(coste({ area: 80, viviendas: 1, vectores: { carbon: 100 } }), null); // combustible sin precio
  assert.equal(coste({ area: 80, viviendas: 1, vectores: {}, calTipo: 'biomasa', epnrPartes: { cal: 50, acs: 0, ref: 0 } }), null);
});

test('ahorroMejora usa el precio de la fuente principal', () => {
  const c = { area: 80, viviendas: 1, finalTot: 150, vectores: { gas: 100, elec: 10 } };
  cerca(ahorroMejora(c, { finalTot: 100 }), 50 * 80 * PRECIOS.gas.v);
  assert.equal(ahorroMejora(c, { finalTot: 149.99 }), null); // ahorro insignificante
});

test('normLegacy lee el esquema histórico de la API', () => {
  const c = normLegacy({
    certificateId: 'X1', energyRating: 'E', numberOfHouses: '0', consumption: '180.5',
    consume: { finalEnergyVector: { naturalGas: { heating: 50, acs: 10 }, peninsularElectricity: { heating: 0, acs: 5 } } },
    location: { street: 'Licenciado Poza', portal: 69, municipality: 'Bilbao' },
    geometryGeneralData: { habitableArea: '75' }, heating: { energyType: 'Gas Natural' },
  });
  assert.equal(c.letra, 'E');
  assert.equal(c.viviendas, 1);
  assert.equal(c.area, 75);
  assert.equal(c.epnr, 180.5);
  assert.deepEqual(c.vectores, { gas: 60, elec: 5 });
  assert.equal(c.calTipo, 'gas');
  assert.equal(c.portal, '69');
});

test('normV2 lee los bloques XML convertidos a JSON de la V2', () => {
  const nodo = (name, ...children) => ({ name, children });
  const txt = (name, text) => ({ name, children: [{ text }] });
  const c = normV2({
    id: 'V1', rating: { nonRenewablePrimaryEnergyTotal: 'D' },
    buildingData: { numberOfDwellings: 2, usefulArea: '150' },
    indicators: {
      finalEnergyTotal: '120',
      finalEnergyVectors: { elements: [nodo('Vectores', nodo('Vector', txt('Nombre', 'GasNatural'), nodo('Consumo', txt('Cal', '50,5'), txt('Acs', '10'))))] },
    },
    improvements: { measures: { elements: [nodo('MedidaMejora', txt('Nombre', ' Aislar fachada '), nodo('Indicadores', nodo('EnergiaFinal', txt('Tot', '90'))))] } },
    installations: { heatingEnergyType: 'Electricidad' },
  });
  assert.equal(c.letra, 'D');
  assert.equal(c.viviendas, 2);
  assert.equal(c.area, 150);
  assert.deepEqual(c.vectores, { gas: 60.5 });
  assert.equal(c.mejoras[0].nombre, 'Aislar fachada');
  assert.equal(c.mejoras[0].finalTot, 90);
  assert.equal(c.calTipo, 'elec');
});

test('limpiarCalle quita el tipo de vía y los artículos, como espera la API', () => {
  assert.equal(limpiarCalle('Avenida de la Libertad'), 'Libertad');
  assert.equal(limpiarCalle('Calle Licenciado Poza'), 'Licenciado Poza');
  assert.equal(limpiarCalle('Algortako Etorbidea'), 'Algortako');
  assert.equal(limpiarCalle('Pº Colón'), 'Pº Colón');
  assert.equal(limpiarCalle('Plaza'), 'Plaza'); // si no queda nada, deja lo escrito
});

test('alternativasCalle prueba la palabra larga, sin -ko y con B/V', () => {
  assert.deepEqual(alternativasCalle('Algortako'), ['Algorta']);
  assert.deepEqual(alternativasCalle('Viteri'), ['Biteri']);
  assert.ok(alternativasCalle('Licenciado Poza').includes('Licenciado'));
});

test('buscarMuni acepta nombres oficiales, partes y nombres de uso común', () => {
  estado.munis = [{ n: 'Bilbao' }, { n: 'Arrasate / Mondragón' }, { n: 'Errenteria' }, { n: 'Donostia / San Sebastián' }];
  assert.equal(buscarMuni('bilbao').n, 'Bilbao');
  assert.equal(buscarMuni('Bilbo').n, 'Bilbao');
  assert.equal(buscarMuni('Mondragón').n, 'Arrasate / Mondragón');
  assert.equal(buscarMuni('mondragon').n, 'Arrasate / Mondragón');
  assert.equal(buscarMuni('San Sebastián').n, 'Donostia / San Sebastián');
  assert.equal(buscarMuni('Rentería').n, 'Errenteria');
  assert.equal(buscarMuni('Madrid'), null);
});

test('agrupar separa calles del mismo nombre y direccion las distingue por el tipo de vía', () => {
  const certs = [
    { portalId: 'P1', via: 'La Florida', tipoVia: 'Kalea/Calle', portal: '1', cp: '01005' },
    { portalId: 'P1', via: 'La Florida', tipoVia: 'Kalea/Calle', portal: '1', cp: '01005' },
    { portalId: 'P2', via: 'La Florida', tipoVia: 'Ibilbidea/Paseo', portal: '1', cp: '01005' },
  ];
  const ed = agrupar(certs);
  assert.equal(ed.length, 2);
  assert.equal(ed.find((e) => e.id === 'P1').certs.length, 2);
  estado.lang = 'es';
  assert.deepEqual(ed.map(direccion), ['Paseo La Florida 1', 'Calle La Florida 1']);
  estado.lang = 'eu';
  assert.deepEqual(ed.map(direccion), ['La Florida ibilbidea 1', 'La Florida kalea 1']);
  assert.equal(direccion({ via: 'Easo', portal: '5' }), 'Easo 5');
});

test('kontsonantez: «e» de apoyo en euskera según cómo se lee el año', () => {
  for (const [n, k] of [[2021, true], [2025, true], [2030, true], [2100, true], [2020, false], [2028, false], [2031, false], [2000, false]]) {
    assert.equal(kontsonantez(n), k, String(n));
  }
});

test('fecha en euskera y en castellano', () => {
  estado.lang = 'eu';
  assert.equal(fecha('2028-09-21T12:00:00'), '2028ko irailaren 21a');
  assert.equal(fecha('2025-08-01T12:00:00'), '2025eko abuztuaren 1a');
  assert.equal(fecha('2030-11-11T12:00:00'), '2030eko azaroaren 11');
  estado.lang = 'es';
  assert.equal(fecha('2028-09-21T12:00:00'), '21 de septiembre de 2028');
  assert.equal(fecha('no es fecha'), '');
});
