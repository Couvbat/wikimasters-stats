// Tests : les grandes tables du panneau s'affichent par paquets de 300 lignes (1.34.3). Signalé le 5 décembre : chez un ami, la
// mémoire montait à 6 Go juste après « Recharger ma collection ». La table Collection dessinait toutes les lignes, deux fois de
// suite après un rechargement : 37 000 éléments pour 1 600 cartes, 230 000 pour 10 000 (mesuré dans Chromium).
// Lancer : node --test test/*.test.js
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');

// Les écouteurs posés par h() sont gardés sur l'élément (_ev) pour pouvoir cliquer.
function clickable(t) {
  const proto = Object.getPrototypeOf(t.sortTable('x', [{ t: 'A', cell: () => '' }], [], () => {}));
  proto.addEventListener = function (k, f) { (this._ev = this._ev || {})[k] = f; };
}
const find = (n, f, out = []) => { if (!n || typeof n !== 'object') return out; if (f(n)) out.push(n); for (const k of n.children || []) find(k, f, out); return out; };
const bodyRows = table => find(table, n => n.tagName === 'tbody')[0].children.filter(Boolean).flat().filter(r => r && r.tagName === 'tr');
const moreBtn = table => { const foot = find(table, n => n.tagName === 'tfoot')[0]; return foot ? find(foot, n => n.tagName === 'button')[0] : undefined; };

test('Collection : une grande collection n’affiche que les 300 premières lignes ; « Afficher plus » en ajoute 300', () => {
  const { t, document } = load();
  clickable(t);
  document.querySelectorAll = () => [];
  for (let i = 0; i < 1000; i++) t.db.cards['e' + i] = { cardId: 'C' + i, title: 'Carte ' + i, rarity: 'R', count: 1, tags: [], cat: '' };
  t.db.collectionAt = Date.now();
  Object.assign(t.ui, { open: true, tab: 'opts' });
  t.ui.el.host = {}; t.ui.el.sub = { textContent: '' };
  t.refresh(); // prépare les lignes
  t.ui.el.table = { replaceChildren(...k) { this.kids = k; } };
  t.renderTable();
  let table = t.ui.el.table.kids[0];
  assert.equal(bodyRows(table).length, 300);
  assert.match(String(moreBtn(table).children.join('')), /Afficher 300 de plus/);
  moreBtn(table)._ev.click();
  table = t.ui.el.table.kids[0];
  assert.equal(bodyRows(table).length, 600);
});

test('les tables triables (À vendre…) aussi : 300 lignes, puis 300 de plus', () => {
  const { t } = load();
  clickable(t);
  const items = Array.from({ length: 1000 }, (_, i) => ({ v: i }));
  let redraws = 0;
  const draw = () => t.sortTable('sell', [{ t: 'V', get: r => r.v, cell: r => String(r.v) }], items, () => { redraws++; }, { page: 300 });
  let table = draw();
  assert.equal(bodyRows(table).length, 300);
  moreBtn(table)._ev.click();
  assert.equal(redraws, 1);
  table = draw();
  assert.equal(bodyRows(table).length, 600);
  assert.equal(moreBtn(t.sortTable('petit', [{ t: 'V', cell: r => String(r.v) }], items.slice(0, 20), () => {}, { page: 300 })), undefined, 'pas de bouton quand tout tient');
});
