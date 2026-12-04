const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {performance} = require('node:perf_hooks');
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const raw = ['events', 'pre-modern-events', 'curriculum-supplements'].flatMap(name => read('data/' + name + '.json'));
const manifest = read('data/deck-manifest.json');
const decks = Object.fromEntries(Object.keys(manifest.decks).map(key => [key, read('data/decks/' + key + '.json').events]));
const ctx = {assert, raw, manifest, decks, performance, console, document: {addEventListener() {}}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync('game.js', 'utf8'), ctx);
vm.runInContext(`
  const all = normalizePool(raw);
  assert.equal(all.length, manifest.total);
  assert.equal(all.length, 1686);
  assert.deepEqual(["modernization", "international-order", "globalization"].map(key => manifest.decks[key].count), [710, 422, 554]);
  assert.equal(manifest.randomScopes.length, 12);
  assert.ok(all.every(e => CURRICULUM_UNITS.has(e.unit)));
  assert.ok(Object.values(decks).flat().every(e => CURRICULUM_UNITS.has(e.unit)));
  assert.ok(raw.some(e => !normalizeEvent(e).unit), 'original premodern source remains intact');
  const slowStart = performance.now();
  const oldIds = eligibleTargetsFallback(all).map(e => e.id);
  const timeOld = performance.now() - slowStart;
  const fastStart = performance.now();
  const newIds = eligibleTargets(all).map(e => e.id);
  const timeNew = performance.now() - fastStart;
  assert.deepEqual(newIds, oldIds, "same target rules and ordering");
  console.log("Eligibility on the same " + all.length + " events: " + timeOld.toFixed(1) + "ms → " + timeNew.toFixed(1) + "ms");
  for (const [name, rows] of Object.entries(decks)) {
    const normalized = normalizePool(rows);
    assert.deepEqual(eligibleTargets(normalized).map(e => e.id), eligibleTargetsFallback(normalized).map(e => e.id));
    assert.equal(manifest.decks[name].playable, eligibleTargets(normalized).length >= 5);
  }
  assert.ok(manifest.randomScopes.every(key => manifest.decks[key].playable && !manifest.decks[key].children && key !== 'broad-intro'));
  assert.deepEqual([...manifest.tierCounts], [307, 817, 1686]);
  for (const [name, events] of Object.entries(decks)) {
    assert.ok(events.every(e => Number.isInteger(e.minDifficulty) && e.minDifficulty >= 0 && e.minDifficulty <= 2));
    const pool = normalizePool(events);
    for (const rank of [0, 1, 2]) {
      const tier = filterDifficulty(pool, rank);
      assert.equal(tier.length, manifest.decks[name].tiers[rank].count);
      assert.equal(eligibleTargets(tier).length >= 5, manifest.decks[name].tiers[rank].playable);
    }
  }
  for (const rank of [0, 1, 2]) assert.ok(manifest.randomScopes.filter(s => manifest.decks[s].tiers[rank].playable).length >= 5);
  const broad = normalizePool(decks['broad-intro']);
  assert.equal(broad.length, 307);
  assert.ok(broad.every(e => e.minDifficulty === 0));
  assert.ok(broad.some(e => /産業革命/.test(e.title)));
  assert.ok(broad.some(e => /フランス革命/.test(e.title)));
  assert.ok(broad.some(e => /第一次世界大戦/.test(e.title)));
  console.log("All support decks and intro diversity: OK");
`, ctx);
