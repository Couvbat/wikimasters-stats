// Tests : les exemplaires partis au marché (1.34.1). Signalé par Jules le 5 décembre : une carte revenue invendue apparaissait
// plusieurs fois dans Collection, et À vendre proposait des cartes déjà vendues. Mettre une carte en vente la retire de la
// collection du site ; revenue invendue, elle revient comme un nouvel exemplaire (nouvel identifiant). Les pages de la collection
// lues en passant ajoutaient des exemplaires sans jamais en retirer.
// Lancer : node --test test/*.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');

const D = 864e5, now = Date.now(), iso = t => new Date(t).toISOString();
// Un exemplaire de la collection du site (it.id : l'exemplaire, card.id : la carte).
const copy = (id, card, { got = now - 10 * D, rarity = 'UR', starred = false, shiny = false } = {}) =>
  ({ id, user_id: 'U1', obtained_at: iso(got), starred, is_shiny: shiny, card: { id: card, wikipedia_title: card, rarity } });
// Une de tes annonces (en cours, ou dans l'historique avec son prix final).
const auction = (id, card, { created = now - 2 * D, rarity = 'UR', shiny = false, final } = {}) => Object.assign(
  { id, card_id: card, base_amount: 100, listing_base_amount: 100, current_bid: null, effective_bid: 100, created_at: iso(created),
    end_at: iso(created + D), snapshot_rarity: rarity, is_shiny: shiny, card: { wikipedia_title: card, rarity } },
  final === undefined ? {} : { final_price: final, settled_at: iso(created + D) });
const exemplars = (t, card) => Object.keys(t.db.cards).filter(k => t.db.cards[k].cardId === card).sort();
// La collection chargée en entier il y a 5 jours (avant les annonces).
function setup(items) {
  const env = load();
  const real = Date.now;
  env.t.ingestCollection(items, true);
  for (const c of Object.values(env.t.db.cards)) c.seen = now - 5 * D;
  env.t.db.collectionFullAt = now - 5 * D;
  return env;
}

test('une carte mise en vente puis revenue invendue n’apparaît plus qu’une fois', () => {
  const { t } = setup([copy('E1', 'Chihiro'), copy('E9', 'Autre')]);
  t.ingestMarket({ selling: [auction('A1', 'Chihiro')] });
  assert.deepEqual(exemplars(t, 'Chihiro'), [], 'en vente : plus dans la collection, comme sur le site');
  t.ingestMarket({ history: [auction('A1', 'Chihiro', { final: null })] }); // invendue
  t.ingestCollection([copy('E2', 'Chihiro', { got: now - 3600e3 })], false); // revenue : nouvel exemplaire, vu en passant
  assert.deepEqual(exemplars(t, 'Chihiro'), ['E2']);
  assert.deepEqual(exemplars(t, 'Autre'), ['E9'], 'les autres cartes ne bougent pas');
});

test('une carte vendue sort de la collection (et donc d’À vendre), même vue seulement dans l’historique', () => {
  const { t } = setup([copy('E1', 'Mediapart'), copy('E2', 'Mediapart'), copy('E9', 'Autre')]);
  t.ingestMarket({ history: [auction('A1', 'Mediapart', { final: 250 })] });
  assert.equal(exemplars(t, 'Mediapart').length, 1, 'il reste une copie sur deux');
  t.ingestMarket({ history: [auction('A1', 'Mediapart', { final: 250 })] });
  assert.equal(exemplars(t, 'Mediapart').length, 1, 'la même annonce ne retire rien une deuxième fois');
});

test('un exemplaire vu sur le site après la mise en vente, ou obtenu après, n’est jamais retiré', () => {
  const { t } = setup([copy('E1', 'Chihiro')]);
  t.ingestCollection([copy('E1', 'Chihiro')], false); // revu aujourd'hui : il est bien là
  t.ingestCollection([copy('E3', 'Chihiro', { got: now - 3600e3 })], false); // obtenu après la mise en vente
  t.ingestMarket({ selling: [auction('A1', 'Chihiro')] });
  assert.deepEqual(exemplars(t, 'Chihiro'), ['E1', 'E3']);
});

test('un favori n’est jamais retiré (le site ne laisse pas vendre une carte en favori)', () => {
  const { t } = setup([copy('E1', 'ZEvent', { starred: true })]);
  t.ingestMarket({ selling: [auction('A1', 'ZEvent')] });
  assert.deepEqual(exemplars(t, 'ZEvent'), ['E1']);
});

test('deux copies, la mauvaise retirée : quand elle réapparaît sur le site, c’est l’autre qui part', () => {
  const { t } = setup([copy('E1', 'Séminophagie', { got: now - 20 * D }), copy('E2', 'Séminophagie', { got: now - 10 * D })]);
  t.ingestMarket({ selling: [auction('A1', 'Séminophagie')] });
  const left = exemplars(t, 'Séminophagie');
  assert.equal(left.length, 1);
  const gone = left[0] === 'E1' ? 'E2' : 'E1';
  t.ingestCollection([copy(gone, 'Séminophagie', { got: gone === 'E1' ? now - 20 * D : now - 10 * D })], false); // elle est bien chez toi
  assert.deepEqual(exemplars(t, 'Séminophagie'), [gone], 'celle revue reste, l’autre part');
});

test('une collection rechargée en entier après la mise en vente fait foi : rien n’est retiré ensuite', () => {
  const { t } = setup([copy('E1', 'Chihiro'), copy('E2', 'Chihiro')]);
  t.ingestCollection([copy('E2', 'Chihiro')], true); // E1 est au marché ; E2 reste
  t.ingestMarket({ selling: [auction('A1', 'Chihiro')] });
  assert.deepEqual(exemplars(t, 'Chihiro'), ['E2']);
});
