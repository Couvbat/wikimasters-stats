// Tests : une collection de plus de 20 000 exemplaires (signalé le 5 décembre : 21 184 cartes, le rechargement s'arrêtait à 20 000).
// Lancer : node --test test/*.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, reply } = require('./harness');

const N = 21184;
const items = Array.from({ length: N }, (_, i) => ({ id: 'e' + i, user_id: 'U1', card: { id: 'K' + i, wikipedia_title: 'K' + i, rarity: 'C' } }));
// Le site, page par page (50 exemplaires), jusqu'à une page incomplète.
const site = (pageOf, calls) => async url => {
  if (/^\/api\/my-collection/.test(url)) {
    calls.push(url);
    return reply({ collection: pageOf(Number(/page=(\d+)/.exec(url)[1])) });
  }
  return reply({});
};
const pages = p => items.slice(p * 50, p * 50 + 50);

test('Recharger ma collection : 21 184 exemplaires, tous gardés', async () => {
  const calls = [];
  const { t } = load({ fast: true, fetch: site(pages, calls) });
  t.db.userId = 'U1';
  await t.loadCollection();
  assert.equal(Object.keys(t.db.cards).length, N);
  assert.ok(t.db.cards['e' + (N - 1)], 'le dernier exemplaire');
  assert.equal(calls.length, Math.ceil(N / 50));
  assert.match(t.ui.el.status.textContent, /21184 cartes/);
});

test('mise à jour automatique : la collection relue en entier, au-delà de 20 000', async () => {
  const calls = [];
  const { t } = load({ fast: true, fetch: site(pages, calls) });
  Object.assign(t.db, { userId: 'U1', pro: { U1: true }, collectionFullAt: 0, wishFullAt: Date.now() });
  t.db.ov.autoObs = true;
  await t.autoRun();
  assert.equal(Object.keys(t.db.cards).length, N);
  assert.equal(t.db.autoLast.collection, true);
});

test('un site qui ne finit jamais : rien n’est remplacé, et on le dit', async () => {
  const calls = [];
  const same = pages(0); // toujours une page pleine
  const { t } = load({ fast: true, fetch: site(() => same, calls) });
  t.db.userId = 'U1';
  t.db.cards = { old: { cardId: 'OLD', title: 'Ancienne', rarity: 'L', count: 1 } };
  await t.loadCollection();
  assert.deepEqual(Object.keys(t.db.cards), ['old']);
  assert.match(t.ui.el.status.textContent, /Erreur/);
  assert.ok(calls.length > Math.ceil(N / 50), 'la limite laisse passer une grande collection');
});

test('restaurer une sauvegarde de 21 184 exemplaires', () => {
  const { t } = load();
  const cards = {};
  for (const it of items) cards[it.id] = { cardId: it.card.id, title: it.card.wikipedia_title, rarity: 'C', count: 1 };
  t.mergeBackup(JSON.stringify({ wmstatsBackup: 1, at: Date.now(), data: { cards, collectionAt: Date.now() + 1000 } }));
  assert.equal(Object.keys(t.db.cards).length, N);
});
