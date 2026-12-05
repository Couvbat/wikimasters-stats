// Tests : deux fenêtres ouvertes sur le panneau ne se renvoient plus les données sans fin (1.34.2). Vu le 5 décembre chez un ami
// de Jules : la fenêtre WikiMasters à 140 % de processeur, réseau à zéro, près de 5 Go. Chaque nouveau dessin du panneau enregistre
// la photo du jour de la collection (snapshot) ; une fenêtre qui reprenait les données de l'autre redessinait, recalculait la
// photo à sa façon et l'enregistrait, et l'autre faisait de même, sans fin.
// Lancer : node --test test/*.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, fakeBus } = require('./harness');

const T = new Date(Date.now() - 3600e3).toISOString();
const wait = ms => new Promise(r => setTimeout(r, ms));
// Un onglet avec le panneau monté et ouvert (sur un onglet qui ne dessine rien), et la collection lue aujourd'hui.
async function tab(data, bus, opt = {}) {
  const env = load(Object.assign({ idb: { data, bus } }, opt));
  await env.ready;
  const { t, document } = env;
  document.querySelectorAll = () => [];
  t.ui.el.host = {};
  t.ui.el.sub = { textContent: '' };
  t.ui.open = true;
  t.ui.tab = 'opts';
  return env;
}

test('une fenêtre qui reprend les données d’une autre ne réenregistre pas sa photo du jour', async () => {
  const data = new Map(), bus = fakeBus();
  const a = await tab(data, bus), b = await tab(data, bus);
  for (const env of [a, b]) { env.t.db.collectionAt = Date.now(); env.t.db.cards = { x1: { cardId: 'C1', title: 'C1', rarity: 'R', count: 1 } }; }
  a.t.saveDb();
  await a.t.store.idle();
  await wait(1800);
  const txB = b.idbStats.tx;
  // A reçoit une carte de plus et des prix : la valeur de la collection change.
  a.t.db.cards = Object.assign({}, a.t.db.cards, { x2: { cardId: 'C2', title: 'C2', rarity: 'R', count: 1 } });
  a.t.db.obsSales.C2 = Array.from({ length: 5 }, () => ({ p: 500, t: T, g: 0, x: 1, r: 'R' }));
  a.t.saveDb();
  await a.t.store.idle();
  await wait(1800); // B reprend les données de A et redessine
  assert.ok(b.t.db.cards.x2, 'B a repris la carte de A');
  assert.equal(b.idbStats.tx, txB, 'B n’a rien écrit en retour');
});

test('une fenêtre cachée ne redessine pas le panneau pour les données d’une autre ; elle le fait en revenant au premier plan', async () => {
  const { fire } = require('./harness');
  const data = new Map(), bus = fakeBus();
  const a = await tab(data, bus), b = await tab(data, bus);
  b.document.visibilityState = 'hidden';
  b.t.ui.el.sub.textContent = '';
  a.t.db.cards = { x1: { cardId: 'C1', title: 'C1', rarity: 'R', count: 1 } };
  a.t.saveDb();
  await a.t.store.idle();
  await wait(1800);
  assert.ok(b.t.db.cards.x1, 'B a bien repris la carte');
  assert.equal(b.t.ui.el.sub.textContent, '', 'mais n’a pas redessiné le panneau, caché');
  b.document.visibilityState = 'visible';
  fire(b.document, 'visibilitychange');
  assert.match(b.t.ui.el.sub.textContent, /Collection/, 'redessiné en revenant au premier plan');
});

test('un onglet caché ne relit pas la page pour ses pastilles ; il le fait en revenant au premier plan', async () => {
  const { fire } = require('./harness');
  const env = load();
  const { t, document } = env;
  let scans = 0;
  document.querySelectorAll = () => { scans++; return []; };
  t.ui.el.host = {};
  document.visibilityState = 'hidden';
  t.refresh(); // demande une relecture de la page (overlaySoon)
  await wait(500);
  assert.equal(scans, 0, 'caché : pas de relecture');
  document.visibilityState = 'visible';
  fire(document, 'visibilitychange');
  await wait(500);
  assert.ok(scans > 0, 'au premier plan : relue');
});
