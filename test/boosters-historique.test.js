// Tests : l'historique des boosters (1.34.0). En IndexedDB, il garde 20 000 ouvertures au lieu de 1 500 et il est rangé à part, une
// entrée par compte et par mois (wmstats.v1.b.<compte>.<AAAA-MM>) : un booster ouvert n'écrit que le mois en cours, et la partie
// personnelle ne grossit plus avec lui.
// Lancer : node --test test/*.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, fakeBus } = require('./harness');

const KEY = 'wmstats.v1', MINE = KEY + '.u._';
const tick = () => new Promise(r => setImmediate(r));
const pack = (t, n = 0) => ({ t, k: 'common', c: [['card-' + n, 'Carte ' + n, 'C'], ['card-' + (n + 1), 'Carte ' + (n + 1), 'R']] });
const month = t => new Date(t).toISOString().slice(0, 7);
const T0 = Date.parse('2026-10-01T12:00:00Z');
async function idbLoad(data, bus) {
  const env = load({ idb: { data: data || new Map(), bus } });
  await env.ready;
  return env;
}

test('boosters : au-delà de 1 500 ouvertures en IndexedDB, le compte continue de monter', async () => {
  const { t } = await idbLoad();
  for (let i = 0; i < 1600; i++) t.onPull([{ card: { id: 'card-' + i, wikipedia_title: 'Carte ' + i, rarity: 'C' } }], 'common');
  await t.store.idle();
  assert.equal(t.db.pulls.length, 1600);
});

test('boosters : rangés par mois, hors de la partie personnelle ; un booster ouvert n’écrit que son mois', async () => {
  const { t, idbData, idbStats } = await idbLoad();
  t.db.pulls = [pack(T0, 0), pack(T0 + 864e5, 2), pack(Date.parse('2026-11-05T12:00:00Z'), 4)];
  t.saveDb();
  await t.store.idle();
  assert.equal(JSON.parse(idbData.get(KEY + '.b._.2026-10')).length, 2);
  assert.equal(JSON.parse(idbData.get(KEY + '.b._.2026-11')).length, 1);
  assert.equal(JSON.parse(idbData.get(MINE)).pulls, undefined, 'pas dans la partie personnelle');
  const n0 = idbStats.puts.length;
  t.onPull([{ card: { id: 'card-9', wikipedia_title: 'Carte 9', rarity: 'C' } }], 'common');
  await t.store.idle();
  assert.deepEqual(idbStats.puts.slice(n0), [KEY + '.b._.' + month(Date.now())], 'seulement le mois en cours');
});

test('boosters : relus au rechargement, dans l’ordre', async () => {
  const data = new Map();
  const a = await idbLoad(data);
  a.t.db.pulls = [pack(T0, 0), pack(T0 + 864e5, 2), pack(Date.parse('2026-11-05T12:00:00Z'), 4)];
  a.t.saveDb();
  await a.t.store.idle();
  const b = await idbLoad(data);
  assert.deepEqual([...b.t.db.pulls].map(p => p.t), [...a.t.db.pulls].map(p => p.t));
});

test('boosters : ceux d’une version d’avant (dans la partie personnelle) sont repris, puis rangés par mois', async () => {
  const data = new Map([['wmstats.meta', '{"since":1}'], [KEY, '{"userId":"","prices":{}}'], [MINE, JSON.stringify({ cards: {}, pulls: [pack(T0, 0), pack(T0 + 864e5, 2)] })]]);
  data.hasKv = true;
  const { t, idbData } = await idbLoad(data);
  assert.equal(t.db.pulls.length, 2);
  t.saveDb();
  await t.store.idle();
  assert.equal(JSON.parse(idbData.get(KEY + '.b._.2026-10')).length, 2);
  assert.equal(JSON.parse(idbData.get(MINE)).pulls, undefined, 'la partie personnelle s’allège');
});

test('boosters : au-delà de 20 000, les plus anciens partent, et ne reviennent pas au rechargement', async () => {
  const data = new Map();
  const a = await idbLoad(data);
  a.t.db.pulls = Array.from({ length: 20000 }, (_, i) => pack(T0 + i * 6e4, i));
  a.t.saveDb();
  await a.t.store.idle();
  a.t.onPull([{ card: { id: 'card-x', wikipedia_title: 'X', rarity: 'C' } }], 'common');
  await a.t.store.idle();
  assert.equal(a.t.db.pulls.length, 20000);
  assert.equal(a.t.db.pulls[0].t, T0 + 6e4, 'le plus ancien est parti');
  const b = await idbLoad(data);
  assert.equal(b.t.db.pulls.length, 20000);
  assert.equal(b.t.db.pulls[0].t, T0 + 6e4);
});

test('boosters : en mode secours (localStorage), toujours 1 500 au plus', () => {
  const { t } = load();
  for (let i = 0; i < 1510; i++) t.onPull([{ card: { id: 'card-' + i, wikipedia_title: 'Carte ' + i, rarity: 'C' } }], 'common');
  assert.equal(t.db.pulls.length, 1500);
});

test('boosters : deux onglets ouvrent chacun un booster le même mois, les deux restent', async () => {
  const data = new Map(), bus = fakeBus();
  const a = await idbLoad(data, bus), b = await idbLoad(data, bus);
  a.t.onPull([{ card: { id: 'card-a', wikipedia_title: 'A', rarity: 'C' } }], 'common');
  b.t.onPull([{ card: { id: 'card-b', wikipedia_title: 'B', rarity: 'C' } }], 'common');
  await a.t.store.idle();
  await b.t.store.idle();
  for (let i = 0; i < 30; i++) await tick();
  const saved = JSON.parse(data.get(KEY + '.b._.' + month(Date.now())));
  assert.deepEqual(saved.map(p => p.c[0][0]).sort(), ['card-a', 'card-b']);
  assert.equal(a.t.db.pulls.length, 2, 'A a repris celui de B');
  assert.equal(b.t.db.pulls.length, 2, 'B a repris celui de A');
});

test('« Effacer l’historique des boosters » efface aussi les mois rangés', async () => {
  const { t, idbData } = await idbLoad();
  t.db.pulls = [pack(T0, 0), pack(Date.parse('2026-11-05T12:00:00Z'), 4)];
  t.saveDb();
  await t.store.idle();
  t.db.pulls = [];
  t.saveDb();
  await t.store.idle();
  assert.deepEqual([...idbData.keys()].filter(k => k.startsWith(KEY + '.b.')), []);
});

test('origine d’une carte : un booster puis un achat ajoutés ensuite sont pris en compte (index refait)', () => {
  const { t } = load();
  const now = Date.now();
  assert.equal(t.originOf('card-1', 'C', false, now).kind, 'guess');
  t.db.pulls.push(pack(T0, 1)); // card-1 en C
  assert.equal(t.originOf('card-1', 'C', false, now).kind, 'pull');
  t.db.auctions.B1 = ['b', 'card-1', 'Carte 1', 'C', null, null, 250, new Date(T0 + 864e5).toISOString(), false];
  const o = t.originOf('card-1', 'C', false, now);
  assert.equal(o.kind, 'buy');
  assert.equal(o.cost, 250);
});
