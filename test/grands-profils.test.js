// Tests : profils de plus de 20 000 cartes différentes (pool 1.5.0, script 1.34.5). Jusque-là, le serveur refusait un profil de plus de
// 20 000 cartes ou de plus de 2 Mo, et le script ne gardait que 20 000 cartes d'un ami.
// Lancer : node --test test/*.test.js
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { start } = require('../server/server');
const { parseProfile } = require('../server/validate');
const { load } = require('./harness');

const KEY = 'k'.repeat(24);
const N = 25000;
// Des titres longs (environ 80 caractères) : 25 000 cartes font plus de 2 Mo, l'ancienne limite.
const cards = n => Array.from({ length: n }, (_, i) => ['C' + i, 'Un article de Wikipédia au titre assez long, comme il y en a beaucoup, numéro ' + i, 'C', 1]);
const prof = (n, extra) => Object.assign({ id: 'U2', pseudo: 'Paul', at: Date.now() - 1000, cards: cards(n), wish: [] }, extra);

let server, port;
before(async () => {
  server = await start({ dbPath: ':memory:', port: 0, groupKey: KEY, allowedOrigins: [], perMinute: 1000 });
  port = server.address().port;
});
after(() => server.close());

function req(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { 'x-group-key': KEY, ...(data ? { 'content-type': 'application/json' } : {}) } }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {} resolve({ status: res.statusCode, json }); });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

test('serveur : un profil de 25 000 cartes est accepté, 100 001 non', () => {
  assert.equal(parseProfile(prof(N)).cards.length, N);
  assert.throws(() => parseProfile(prof(100001)), e => e.status === 413);
});

test('serveur : un profil de plus de 2 Mo est rangé et rendu en entier', async () => {
  const body = prof(N);
  assert.ok(JSON.stringify(body).length > 2 * 1024 * 1024, 'le corps dépasse l’ancienne limite');
  assert.equal((await req('POST', '/v1/profile', body)).status, 200);
  const got = await req('GET', '/v1/profiles');
  assert.equal(got.status, 200);
  assert.equal(got.json.profiles.find(p => p.id === 'U2').cards.length, N);
});

test('serveur : les autres routes gardent 2 Mo, le profil 16 Mo', async () => {
  assert.equal((await req('POST', '/v1/push', '{"x":"' + 'a'.repeat(2.1e6) + '"}')).status, 413);
  assert.equal((await req('POST', '/v1/profile', '{"x":"' + 'a'.repeat(16.1 * 1024 * 1024) + '"}')).status, 413);
});

test('script : un ami du pool à 25 000 cartes, toutes gardées', () => {
  const { t } = load();
  t.db.userId = 'U1';
  t.applyProfiles([prof(N)]);
  assert.equal(Object.keys(t.db.friends.Paul.cards).length, N);
});

test('script : fichier d’ami et sauvegarde à 25 000 cartes', () => {
  const { t } = load();
  const f = t.parseFriend(JSON.stringify({ wmstats: 1, pseudo: 'Marie', cards: cards(N) }));
  assert.equal(Object.keys(f.cards).length, N);
  const friendCards = Object.fromEntries(cards(N).map(c => [c[0], [c[1], 'C', 1]]));
  t.mergeBackup(JSON.stringify({ wmstatsBackup: 1, at: Date.now(), data: { friends: { Luc: { at: Date.now(), cards: friendCards, wish: {} } } } }));
  assert.equal(Object.keys(t.db.friends.Luc.cards).length, N);
});
