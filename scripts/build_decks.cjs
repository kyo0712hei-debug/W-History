#!/usr/bin/env node
// Generate one compact deck per selection, with a small initial manifest.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const data = path.join(root, "data");
const read = (name) => JSON.parse(fs.readFileSync(path.join(data, name), "utf8"));
const raw = ["events", "curriculum-supplements"].flatMap((name) => read(name + ".json"));
const hints = read("event-hints.json");
const prominence = read("event-prominence.json");
const difficulty = read("event-difficulty.json");
const ctx = { raw, hints, prominence, difficulty, document: { addEventListener() {} } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, "game.js"), "utf8"), ctx);
const generated = vm.runInContext(`
  (() => {
    const rows = raw.map(event => {
      const source = { ...event, minDifficulty: difficulty[event.id] ?? 2 };
      return { source, normalized: normalizeEvent(source) };
    })
      .filter(row => row.normalized.displayTitle && CURRICULUM_UNITS.has(row.normalized.unit));
    const unknownProminence = Object.keys(prominence).filter(id => !rows.some(row => row.source.id === id));
    if (unknownProminence.length) throw Error("Unknown prominence IDs: " + unknownProminence);
    if (Object.keys(difficulty).some(id => !rows.some(row => row.source.id === id))) {
      throw Error("Difficulty tags have unknown or out-of-scope IDs");
    }
    if (Object.values(difficulty).some(rank => rank !== 0 && rank !== 1)) throw Error("Invalid difficulty tag");
    const decks = {};
    const bundles = {};
    const leaves = [...new Set(rows.map(row => row.normalized.scope))].sort();
    if (leaves.some(key => !Object.hasOwn(SCOPE_LABELS, key))) throw Error("Unexpected scope in curriculum data");
    function build(key, members, children = null) {
      const normalized = members.map(row => row.normalized);
      const knownHints = normalized.filter(row => hints[row.id] && CURRICULUM_UNITS.has(row.unit));
      const tiers = [0, 1, 2].map(rank => {
        const tierCards = normalized.filter(row => row.minDifficulty <= rank);
        const hintedCards = knownHints.filter(row => row.minDifficulty <= rank);
        return { count: tierCards.length,
          playable: eligibleTargets(tierCards).length >= ROUNDS_PER_GAME,
          hintPlayable: eligibleTargets(hintedCards).length >= ROUNDS_PER_GAME };
      });
      decks[key] = { count: members.length, playable: tiers[2].playable, tiers, ...(children ? { children } : {}) };
      bundles[key] = {
        events: members.map(row => prominence[row.source.id]
          ? { ...row.source, prominence: prominence[row.source.id] } : row.source),
        hints: Object.fromEntries(knownHints.map(row => [row.id, hints[row.id]]))
      };
    }
    for (const key of leaves) build(key, rows.filter(row => row.normalized.scope === key));
    for (const [key, unit] of Object.entries(CURRICULUM_SCOPE_UNITS)) {
      const members = rows.filter(row => row.normalized.unit === unit);
      const children = [...new Set(members.map(row => row.normalized.scope))];
      for (const child of children) {
        if (rows.some(row => row.normalized.scope === child && row.normalized.unit !== unit)) {
          throw Error("Deck crosses curriculum units: " + child);
        }
      }
      build(key, members, children);
    }
    build("broad-intro", rows.filter(row => row.source.minDifficulty === 0));
    if (!decks["broad-intro"].playable) throw Error("Intro deck is too small");
    const randomScopes = leaves.filter(key => decks[key].playable);
    if (randomScopes.length < ROUNDS_PER_GAME) throw Error("Not enough random scopes");
    const tierCounts = [0, 1, 2].map(rank => rows.filter(row => row.source.minDifficulty <= rank).length);
    return { manifest: { total: rows.length, tierCounts, randomScopes, decks }, bundles };
  })()
`, ctx);
const deckDir = path.join(data, "decks");
fs.mkdirSync(deckDir, { recursive: true });
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value) + "\n");
write(path.join(data, "deck-manifest.json"), generated.manifest);
for (const [key, deck] of Object.entries(generated.bundles)) {
  if (!/^[a-z-]+$/.test(key)) throw Error("Invalid scope: " + key);
  write(path.join(deckDir, key + ".json"), deck);
}
// Remove obsolete generated shards; the original timeline sources are kept.
for (const name of fs.readdirSync(deckDir)) {
  if (/^[a-z-]+\.json$/.test(name) && !Object.hasOwn(generated.bundles, name.slice(0, -5))) {
    fs.unlinkSync(path.join(deckDir, name));
  }
}
console.log(`Decks: ${Object.keys(generated.bundles).length}; random scopes: ${generated.manifest.randomScopes.length}; cards: ${generated.manifest.total}`);
