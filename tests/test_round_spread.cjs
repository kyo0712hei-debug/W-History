const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const decks = Object.fromEntries(fs.readdirSync("data/decks").map(name =>
  [name, JSON.parse(fs.readFileSync("data/decks/" + name)).events]));
const ctx = { assert, decks, console, document: { addEventListener() {} } };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("game.js", "utf8"), ctx);
vm.runInContext(`
  const rng = seededRandom("bounded spread regression");
  for (let trial = 0; trial < 120; trial++) {
    const side = (prefix, direction) => Array.from({length: 4 + Math.floor(rng()*23)}, (_,i) =>
      ({id: prefix+i, sortValue: 1900 + direction * Math.floor(1 + rng()*160)}))
      .sort((a,b) => direction * (eventTime(a)-eventTime(b)));
    const before = side("b",-1), after = side("a",1);
    for (const [min,max] of [[0,150],[30,75],[60,120],[100,100],[200,250],[0,2],[0,327]]) {
      const brute = before.slice(4).flatMap(left => after.slice(4).map(right =>
        eventTime(right)-eventTime(left))).filter(w => min <= w && w <= max).sort((a,b)=>a-b);
      const found = [];
      assert.equal(spanPairs(before,after,{min,max},(i,lo,hi)=>{
        for (let j=lo; j<hi; j++) found.push(eventTime(after[j])-eventTime(before[i]));
      }), brute.length > 0);
      assert.deepEqual(found.sort((a,b)=>a-b),brute);
      if (!brute.length) continue;
      const [b,a] = drawSpanCards(before,after,{min,max},rng);
      assert.equal(b.length,5); assert.equal(a.length,5);
      assert.equal(new Set(b.concat(a).map(e=>e.id)).size,10);
      assert.ok(brute.includes(eventTime(a.at(-1))-eventTime(b.at(-1))));
    }
  }
  for (const raw of Object.values(decks)) {
    const pool = filterDifficulty(normalizePool(raw),0);
    const cap = {min:0,max:150};
    const viaPairs = pool.filter(t=>spanPairs(...comparableSides(pool,t),cap));
    assert.deepEqual(eligibleSpanTargets(pool,cap),viaPairs);
  }
  const pool = normalizePool(decks["broad-intro.json"]);
  const cap = {min:0,max:150};
  const [before,after] = comparableSides(pool,eligibleSpanTargets(pool,cap)[20]);
  const fingerprints = new Set();
  for (let i=0; i<40; i++) fingerprints.add(drawSpanCards(before,after,cap,rng).flat().map(e=>e.id).join());
  assert.ok(fingerprints.size>30);
  console.log("840 brute-force windows, full intro catalog, and random diversity: OK");
`, ctx);
