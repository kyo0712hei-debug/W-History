const ROUNDS_PER_GAME = 5;
const CARDS_PER_SIDE = 5;
const HIGH_SCORE_KEY = "hasame-sekainendai-high-score";
const DISPLAY_NAME_KEY = "hasame-display-name";
const SCOPE_LABELS = {
  all: "歴史総合（全範囲）",
  "broad-intro": "時代を横断（入門）",
  modernization: "近代化と私たち",
  "international-order": "国際秩序の変化や大衆化",
  globalization: "グローバル化と私たち",
  "eighteenth-century": "18世紀の世界とアジア",
  "industrial-revolution": "産業革命・アメリカ独立前後",
  "french-revolution": "フランス革命・ナポレオン前後",
  "vienna-order": "ウィーン体制・国民国家",
  imperialism: "産業化・帝国主義前後",
  "world-war-one": "第一次大戦・戦後秩序",
  "mass-society": "大衆社会・世界恐慌",
  "world-war-two": "第二次大戦・戦後改革",
  "early-cold-war": "冷戦開始・脱植民地化",
  "cold-war-growth": "冷戦・高度経済成長",
  "cold-war-end": "新自由主義・冷戦終結",
  "globalization-era": "冷戦後のグローバル化"
};
const CURRICULUM_UNITS = new Set(["B", "C", "D"]);
const CURRICULUM_SCOPE_UNITS = {
  modernization: "B",
  "international-order": "C",
  globalization: "D"
};

let events = [];
let eventHints = {};
let deckManifestPromise = null;
let causalGraphPromise = null;
let onlineAssetsPromise = null;
let soloLaunch = 0;
let soloLoading = false;
let selectedMode = "solo";
const BEGINNER_RANGE_MARKERS = [
  { scope: "eighteenth-century", label: "18世紀の世界とアジア", tick: "18世紀" },
  { scope: "industrial-revolution", label: "産業革命・アメリカ独立前後", tick: "産業革命" },
  { scope: "french-revolution", label: "フランス革命・ナポレオン前後", tick: "フランス革命" },
  { scope: "vienna-order", label: "ウィーン体制・国民国家", tick: "ウィーン体制" },
  { scope: "imperialism", label: "産業化・帝国主義前後", tick: "帝国主義" },
  { scope: "world-war-one", label: "第一次大戦・戦後秩序", tick: "第一次大戦" },
  { scope: "mass-society", label: "大衆社会・世界恐慌", tick: "大衆社会" },
  { scope: "world-war-two", label: "第二次大戦・戦後改革", tick: "第二次大戦" },
  { scope: "early-cold-war", label: "冷戦開始・脱植民地化", tick: "冷戦開始" },
  { scope: "cold-war-growth", label: "冷戦・高度経済成長", tick: "高度成長" },
  { scope: "cold-war-end", label: "新自由主義・冷戦終結", tick: "冷戦終結" },
  { scope: "globalization-era", label: "冷戦後のグローバル化", tick: "冷戦後" }
];

const INTRO_SPAN = Object.freeze({min: 0, max: 150});
const deckCache = new Map();
let game = null;
let supabaseClient = null;
let currentUser = null;
let onlineSession = null;
let roomChannel = null;
let rankedChannel = null;
let queueTimer = null;
let rankedProgressTimer = null;
let toastTimer = null;
let queueBusy = false;

const el = {};
document.addEventListener("DOMContentLoaded", initialize);

async function initialize() {
  [
    "homeScreen", "homeLanding", "difficultyPanel", "difficultyHeading", "difficultyBack", "beginnerMode", "startBeginnerSolo", "onlineTitle", "onlinePreviewNote", "gameScreen", "summaryScreen", "onlinePanel", "onlineModeSelect", "casualSetup", "roomLobby",
    "rankedQueue", "startSolo", "multiplayer", "navSolo", "navMultiplayer", "eventCount", "roundProgress", "roundSummary", "brandHome", "rangeStart", "rangeEnd", "rangeControl", "rangeMarks", "rangeTicks", "rangeStartLabel", "rangeEndLabel", "hintPlaytest", "hintPlaytestLabel", "onlineBack",
    "playerName", "chooseCasual", "chooseRanked", "casualBack", "createRoom", "roomCodeInput", "joinRoom",
    "roomCodeDisplay", "copyRoomCode", "roomStatus", "roomPlayerCount", "roomPlayerList", "toggleReady",
    "startRoom", "leaveRoom", "rankedBack", "rankedStatus", "findRanked", "cancelRanked", "rankedRating",
    "backHome", "roundCounter", "modeLabel", "totalScore", "rankBattleBar", "rankOpponentName", "ownHp",
    "opponentHp", "targetTitle", "targetRegion", "leftSlot", "rightSlot", "putLeft", "putRight",
    "selectionHint", "optionsGrid", "submitAnswer", "answerPanel", "answerEyebrow", "answerTitle",
    "answerSummary", "roundPoints", "answerReview", "gapNote", "nextRound", "finalScore", "bestScore",
    "onlineResults", "onlineResultTitle", "onlineResultText", "finalRoomPlayerList", "playAgain",
    "summaryHome", "toast"
  ].forEach((id) => { el[id] = document.getElementById(id); });

  renderRangeMarkers();
  updateRangeSelection();
  bindEvents();
  try {
    const savedName = localStorage.getItem(DISPLAY_NAME_KEY);
    if (savedName) el.playerName.value = savedName;
  } catch {}

  getCausalGraph().catch(() => {});
}

function readEmbedded(id) {
  const element = document.getElementById(id);
  return element ? JSON.parse(element.textContent) : null;
}

async function readJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`出題データを読み込めませんでした（${res.status}）`);
  return res.json();
}

function getDeckManifest() {
  if (!deckManifestPromise) {
    deckManifestPromise = Promise.resolve().then(() => readEmbedded("deck-manifest")
      ?? readJson("data/deck-manifest.json")).catch((error) => {
      deckManifestPromise = null;
      throw error;
    });
  }
  return deckManifestPromise;
}

function normalizePool(rows) {
  return rows.map(normalizeEvent).filter((event) => event.displayTitle && CURRICULUM_UNITS.has(event.unit));
}

function fetchSoloDeck(scope) {
  if (!deckCache.has(scope)) {
    const value = (async () => {
      const manifest = await getDeckManifest();
      const meta = manifest.decks[scope];
      if (!meta?.playable) throw new Error("この範囲の札が足りません。別の範囲を選んでください。");
      let data = readEmbedded(`deck-${scope}`);
      if (!data) {
        if (window.HASAME_PREVIEW && meta.children) {
          return (await Promise.all(meta.children.map(async (child) => {
            const shard = readEmbedded(`deck-${child}`);
            if (!shard) throw new Error("組み込みの出題データがありません。");
            Object.assign(eventHints, shard.hints);
            return normalizePool(shard.events);
          }))).flat();
        }
        data = await readJson(`data/decks/${scope}.json`);
      }
      Object.assign(eventHints, data.hints);
      return normalizePool(data.events);
    })().catch((error) => {
      deckCache.delete(scope);
      throw error;
    });
    deckCache.set(scope, value);
  }
  return deckCache.get(scope);
}

function prepareOnlineAssets() {
  if (!onlineAssetsPromise) {
    onlineAssetsPromise = Promise.all([
      new Promise((resolve, reject) => {
        if (window.supabase?.createClient) return resolve();
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          reject(new Error("通信対戦のライブラリを読み込めませんでした。"));
        };
        document.head.append(script);
      }),
      getCausalGraph()
    ]).then(([, graph]) => graph).catch((error) => {
      onlineAssetsPromise = null;
      throw error;
    });
  }
  return onlineAssetsPromise;
}

function normalizeEvent(event) {
  const match = String(event.date).match(/^(-?\d+)(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/);
  const year = Number(event.year ?? match?.[1] ?? 0);
  const month = event.month ?? (match?.[2] ? Number(match[2]) : null);
  const day = event.day ?? (match?.[3] ? Number(match[3]) : null);
  const scope = event.scope || scopeForYear(year, event.field);
  const unit = event.unit || (year >= 1700 && year < 1914 ? "B" : year < 1947 && year >= 1914 ? "C" : year >= 1947 ? "D" : null);
  return { ...event, year, month, day, scope, unit, displayTitle: cleanEventTitle(event.title) };
}

function cleanEventTitle(value) {
  let title = String(value ?? "");
  title = title.replace(/紀元[2２][6６][0０][0０]年/gu, "皇紀");
  title = title.replace(/内乱の[1１]世紀/gu, "内乱期");

  // Remove complete date strings first so a date such as "1800-1-1" cannot
  // leave a stray month or day behind. The article-number guard below keeps
  // "第1条～10条" intact.
  title = title.replace(/(?<![0-9０-９])(?:紀元前|前)?[0-9０-９]{3,7}[-/／][0-9０-９]{1,2}(?:[-/／][0-9０-９]{1,2})?(?![0-9０-９])/giu, "");
  title = title.replace(/(?:明治|大正|昭和|平成|令和|慶応|慶應|安政|天保|弘化|嘉永|文久|元治|文化|文政|寛政|天明|宝暦|享保|正徳|元禄|寛永|慶長|天正|文禄|永禄|弘治|天文|大永|永正|文明|応仁|貞観|天平|大化)(?:元|[0-9０-９]{1,3})年(?:[0-9０-９]{1,2}月(?:[0-9０-９]{1,2}日)?)?/gu, "");
  title = title.replace(/(?:紀元前|前)?[0-9０-９]{3,7}年[0-9０-９]{1,2}月(?:[0-9０-９]{1,2}日)?/gu, "");

  // Remove date spans, including abbreviated spans such as "～82". The
  // article-number guard keeps "第1条～10条" intact.
  title = title.replace(/(?:紀元前|前)?[0-9０-９]{1,7}\s*[〜～~-]\s*[0-9０-９]{1,7}(?:年代|年紀|世紀|年|bc|bce)?(?![0-9０-９]|条)/giu, "");
  title = title.replace(/(?:前)?[0-9０-９]{3,4}\*?\s*[〜～~-]\s*(?:前)?[0-9０-９]{2,4}\*?/giu, "");
  title = title.replace(/[～〜~]\s*(?:(?:紀元前|前)?[0-9０-９]{1,4}(?:\/[0-9０-９]{1,2}(?:\/[0-9０-９]{1,2})?|年(?:[0-9０-９]{1,2}月(?:[0-9０-９]{1,2}日)?)?|年代|世紀|bc|bce)|[0-9０-９]{1,2}月|[0-9０-９]{1,4})(?:頃|まで)?(?![0-9０-９]|条)/giu, "");

  // Remove explicit year/century annotations while preserving durations such
  // as "10年任期".
  title = title.replace(/((?:紀元前|前)?[0-9０-９]{1,7}(?:[〜～~-][0-9０-９]{1,7})?)(年代|年紀|世紀|年|bc|bce)(?:中頃|末頃|初頭|初期|前半|後半|頃|ごろ|まで)?(?:から|に|の)?/giu,
    (match, _number, unit, offset, source) => {
      const following = source.slice(offset + match.length);
      if (unit === "年" && /^(?:間|任期|ぶり)/u.test(following)) return match;
      return "";
    });

  // Keep dated proper names, but drop optional answer-date annotations.
  title = title.replace(/([（(])\s*[0-9０-９]{1,2}月[0-9０-９]{1,2}日(?:[、，,]\s*|(?=[）)]))/gu, "$1");
  title = title.replace(/[～〜~]\s*まで(?=\s*[）)]|$)/gu, "");

  // Month/day dates may appear without a range marker, usually in parentheses.
  title = title.replace(/(^|[^0-9０-９])([0-9０-９]{1,4}[\/／][0-9０-９]{1,2}(?:[\/／][0-9０-９]{1,2})?)(?![0-9０-９])/gu, "$1");
  title = title.replace(/(^|[^0-9０-９])[0-9０-９]{1,2}[\/／](?![0-9０-９])/gu, "$1");
  // Some source rows omit 年 after an inline year (for example, "就任1897").
  // Strip isolated three- or four-digit years, while keeping numbered names,
  // article counts, ages, and quantities intact.
  title = title.replace(/(?<![0-9０-９])([0-9０-９]{3,4})(?![0-9０-９])/gu, (match, _digits, offset, source) => {
    if (source[offset - 1] === "第") return match;
    const following = source.slice(offset + match.length);
    if (/^\s*(?:世|代|回|次|条|ヵ国|カ国|歳|人|名|件|個|項|位|号|ヵ所|カ所)/u.test(following)) return match;
    return "";
  });
  title = title.replace(/元年(?:頃|まで)?/gu, "");
  title = title.replace(/^(?:この年|同年)[、，]\s*/u, "");
  title = title.replace(/まで(?=\s*[0-9０-９]*回)/gu, "");
  title = title.replace(/([。．、，])\s*(?:まで|から|帰着|就任|即位|完成|成立|発効|終結|離脱)(?=$|[）)])/gu, "$1");

  title = title.replace(/[（(]([^（）()]*)[）)]/gu, (whole, content) => {
    const remaining = content.trim();
    if (!remaining || /^[～〜~]+$/u.test(remaining) || /^(?:説も有力|説もあり|とも|就任|即位|完成|成立|発効|帰着|終結|離脱|滅亡は)$/u.test(remaining)) return "";
    if (remaining.length < 24 && /(?:は|が|を|の|に|から)$/u.test(remaining)) return "";
    return `${whole[0]}${remaining}${whole.at(-1)}`;
  });

  title = title
    .replace(/[ \t　]+/gu, " ")
    .replace(/([。、])\s+/gu, "$1")
    .replace(/。+[、，]/gu, "。")
    .replace(/[、，]{2,}/gu, "、")
    .replace(/(^[\s、，。・;；:：]+|[\s、，。・;；:：]+$)/gu, "");
  return /[A-Za-zぁ-ゖァ-ヶ一-龠]/u.test(title) ? title : "";
}

function scopeForYear(year, field) {
  if (field) return field;
  if (year < 1700) return "cross-regional";
  if (year < 1760) return "eighteenth-century";
  if (year < 1789) return "industrial-revolution";
  if (year < 1816) return "french-revolution";
  if (year < 1849) return "vienna-order";
  if (year < 1914) return "imperialism";
  if (year < 1924) return "world-war-one";
  if (year < 1939) return "mass-society";
  if (year < 1947) return "world-war-two";
  if (year < 1961) return "early-cold-war";
  if (year < 1980) return "cold-war-growth";
  if (year < 1992) return "cold-war-end";
  return "globalization-era";
}

function candidateHint(event) {
  if (!CURRICULUM_UNITS.has(event.unit)) return "";
  return eventHints[event.id] ?? "";
}

function eventsInScope(scope) {
  const parentUnit = CURRICULUM_SCOPE_UNITS[scope];
  return scope === "all" ? events : events.filter((event) => parentUnit ? event.unit === parentUnit : event.scope === scope);
}

// Once intervals are sorted, five earlier/later nonoverlapping cards can
// be found by counting interval boundaries with binary searches.
function eligibleTargets(pool) {
  const bounds = pool.map(eventBounds);
  if (pool.some((event, i) => event.sortValue != null
      || !Number.isFinite(bounds[i][0]) || !Number.isFinite(bounds[i][1])
      || bounds[i][1] - bounds[i][0] <= 1e-10)) return eligibleTargetsFallback(pool);
  const starts = bounds.map((pair) => pair[0]).sort((a, b) => a - b);
  const ends = bounds.map((pair) => pair[1]).sort((a, b) => a - b);
  return pool.filter((_, i) => {
    const [start, end] = bounds[i];
    const earlier = firstTrue(ends, (value) => value - start > 1e-10);
    const later = starts.length - firstTrue(starts, (value) => end - value <= 1e-10);
    return earlier >= CARDS_PER_SIDE && later >= CARDS_PER_SIDE;
  });
}

function firstTrue(values, predicate) {
  let lo = 0, hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (predicate(values[mid])) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

function eligibleTargetsFallback(pool) {
  return pool.filter((target) => {
    const targetTime = eventTime(target);
    let before = 0, after = 0;
    for (const event of pool) {
      if (event.id === target.id || !canCompare(event, target)) continue;
      const time = eventTime(event);
      if (time < targetTime) before++;
      if (time > targetTime) after++;
      if (before >= CARDS_PER_SIDE && after >= CARDS_PER_SIDE) return true;
    }
    return false;
  });
}

function selectedDifficulty(scope) {
  return 0; // Only beginner is available in either mode.
}

function filterDifficulty(pool, difficulty) {
  return pool.filter((event) => (event.minDifficulty ?? 2) <= difficulty);
}

function causalIndex(raw) {
  const cards = new Map(raw.cards.map((event) => [event.id, normalizeEvent(event)]));
  const links = new Map();
  for (const relation of raw.relations) {
    if (relation.status !== "verified" || !relation.explanation ||
        !relation.sources?.some(([, address]) => address.startsWith("https://"))) continue;
    const a = cards.get(relation.cause), b = cards.get(relation.effect);
    if (!a || !b || eventTime(a) >= eventTime(b) || !canCompare(a, b)) continue;
    if (!links.has(a.id)) links.set(a.id, new Map());
    if (!links.has(b.id)) links.set(b.id, new Map());
    links.get(a.id).set(b.id, relation);
    links.get(b.id).set(a.id, relation);
  }
  return { cards, links, negative: new Map((raw.negative ?? []).map(e=>[[e.a,e.b].sort().join("|"),e])), catalogCount: raw.catalogCount, relationCount: [...links.values()].reduce((n,m)=>n+m.size,0)/2 };
}
function pairedKey(a, b) { return a < b ? a + "|" + b : b + "|" + a; }
function index365(raw) {
  const cards = new Map(raw.cards.map(e => [e.id, normalizeEvent(e)]));
  const blocked = new Set(raw.excluded.map(([a, b]) => pairedKey(a, b)));
  const links = new Map();
  for (const r of raw.relations) links.set(pairedKey(r.cause, r.effect), r);
  const sides = new Map();
  for (const t of cards.values()) {
    const before = [], after = [];
    for (const e of cards.values()) {
      if (t.id === e.id || blocked.has(pairedKey(t.id, e.id)) || (t.date && t.date === e.date)) continue;
      (e.order < t.order ? before : after).push(e);
    }
    sides.set(t.id, [before.reverse(), after]);
  }
  return { cards, sides, blocked, links365: links, targetIds: new Set(raw.targets), catalogCount: cards.size, count365: raw.allowedCount };
}
function gameOrder(event) { return event.order ?? eventTime(event); }
function usesDates(span) { return span && (span.min > 0 || Number.isFinite(span.max)); }
function draw365Sides(graph, target, span, rng) {
  const sides = candidateSides365(graph, target, span);
  if (usesDates(span)) return drawSpanCards(...sides, span, rng);
  if (!span) return sides.map(side => side.slice(0, CARDS_PER_SIDE));
  return sides.map((side, i) => shuffle(side, rng).slice(0,CARDS_PER_SIDE)
    .sort((a,b) => (i === 0 ? -1 : 1) * (a.order-b.order)));
}
function candidateSides365(graph, target, span) {
  const sides = graph.sides.get(target.id);
  if (!usesDates(span)) return sides;
  return sides.map((side, i) => side.filter(e => !e.masked && (target.masked || (i === 0 ? eventTime(e) < eventTime(target) : eventTime(e) > eventTime(target))))
    .sort((a,b) => (i===0 ? -1 : 1)*(eventTime(a)-eventTime(b))));
}

function getCausalGraph() {
  causalGraphPromise ??= Promise.resolve().then(async () => {
    return index365(readEmbedded("intro-365") ?? await readJson("beginner-297.json"));
  }).catch((error) => { causalGraphPromise = null; throw error; });
  return causalGraphPromise;
}
function inspectCausalPair(graph, cardA, cardB) {
  if (graph.links365) {
    const key = pairedKey(cardA, cardB);
    if (graph.blocked.has(key)) return {status:"excluded",relation:null};
    const relation = graph.links365.get(key);
    return relation ? {status:"explained",relation} : {status:"allowed",relation:null};
  }
  const relation = graph.links.get(cardA)?.get(cardB);
  if (relation) return {status:"verified",relation};
  const finding=graph.negative?.get([cardA,cardB].sort().join("|"));
  return finding ? {status:"no_evidence",relation:null,finding} : {status:"unreviewed",relation:null};
}
function scopeAllows(event, scope) {
  return scope === "all" || scope === "broad-intro" ||
    (CURRICULUM_SCOPE_UNITS[scope] ? event.unit === CURRICULUM_SCOPE_UNITS[scope] : event.scope === scope);
}
function causalSides(graph, target, scope) {
  if (graph.sides) return graph.sides.get(target.id);
  const related = [...(graph.links.get(target.id) ?? new Map()).keys()].map(id => graph.cards.get(id));
  return comparableSides(related, target).map((side, index) => side.sort((a,b) =>
    (index === 0 ? -1 : 1) * (eventTime(a) - eventTime(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
}
function causalTargets(graph, scope, span) {
  return [...graph.cards.values()].filter((target) => {
    if (!scopeAllows(target, scope)) return false;
    if (graph.targetIds && !graph.targetIds.has(target.id)) return false;
    const [before, after] = graph.sides ? candidateSides365(graph, target, span) : causalSides(graph, target, scope);
    return (graph.sides ? usesDates(span) : span) ? spanPairs(before, after, span) :
      before.length >= CARDS_PER_SIDE && after.length >= CARDS_PER_SIDE;
  });
}
function renderRangeMarkers() {
  el.rangeTicks.replaceChildren();
  el.rangeMarks.replaceChildren();
  BEGINNER_RANGE_MARKERS.forEach((marker, index) => {
    const percent = `${index / (BEGINNER_RANGE_MARKERS.length - 1) * 100}%`;
    const mark = document.createElement("span");
    mark.className = "range-mark";
    mark.style.left = percent;
    el.rangeMarks.append(mark);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "range-tick";
    button.dataset.index = String(index);
    button.textContent = marker.tick;
    button.title = marker.label;
    button.setAttribute("aria-label", marker.label);
    el.rangeTicks.append(button);
  });
  const max = String(BEGINNER_RANGE_MARKERS.length - 1);
  el.rangeStart.max = max;
  el.rangeEnd.max = max;
  el.rangeStart.value = "0";
  el.rangeEnd.value = max;
}

function updateRangeSelection(activeHandle = null) {
  let start = Number(el.rangeStart.value);
  let end = Number(el.rangeEnd.value);
  if (start > end) {
    if (activeHandle === "start") {
      end = start;
      el.rangeEnd.value = String(end);
    } else {
      start = end;
      el.rangeStart.value = String(start);
    }
  }
  const max = BEGINNER_RANGE_MARKERS.length - 1;
  el.rangeControl.style.setProperty("--range-start", `${start / max * 100}%`);
  el.rangeControl.style.setProperty("--range-end", `${end / max * 100}%`);
  el.rangeStartLabel.textContent = BEGINNER_RANGE_MARKERS[start].label;
  el.rangeEndLabel.textContent = BEGINNER_RANGE_MARKERS[end].label;
  el.rangeStart.setAttribute("aria-valuetext", BEGINNER_RANGE_MARKERS[start].label);
  el.rangeEnd.setAttribute("aria-valuetext", BEGINNER_RANGE_MARKERS[end].label);
  [...el.rangeTicks.children].forEach((button, index) => {
    button.classList.toggle("is-start", index === start);
    button.classList.toggle("is-end", index === end);
    button.classList.toggle("is-in-range", index > start && index < end);
  });
}

function setRangeMarker(index) {
  const start = Number(el.rangeStart.value);
  const end = Number(el.rangeEnd.value);
  const startDistance = Math.abs(index - start);
  const endDistance = Math.abs(index - end);
  if (index <= start || (index < end && startDistance <= endDistance)) {
    el.rangeStart.value = String(index);
    updateRangeSelection("start");
  } else {
    el.rangeEnd.value = String(index);
    updateRangeSelection("end");
  }
}

function selectedRange() {
  return {
    rangeStart: Number(el.rangeStart.value),
    rangeEnd: Number(el.rangeEnd.value)
  };
}

async function startSelectedSolo() {
  if (soloLoading) return;
  const {rangeStart, rangeEnd} = selectedRange();
  const scopes = new Set(BEGINNER_RANGE_MARKERS.slice(rangeStart, rangeEnd + 1).map(e => e.scope));
  const scope = rangeStart === 0 && rangeEnd === BEGINNER_RANGE_MARKERS.length - 1 ? "all" :
    BEGINNER_RANGE_MARKERS[rangeStart].tick + (rangeStart === rangeEnd ? "" : "〜" + BEGINNER_RANGE_MARKERS[rangeEnd].tick);
  const difficulty = selectedDifficulty(scope);
  const span = INTRO_SPAN;
  const token = ++soloLaunch;
  soloLoading = true;
  el.startBeginnerSolo.disabled = el.playAgain.disabled = true;
  try {
    const graph = await getCausalGraph();
    if (token !== soloLaunch) return;
    const possible = causalTargets(graph, "all", span).filter(e => scopes.has(e.scope));
    if (!possible.length) {
      throw new Error("この条件では、使用できる札が前後5枚ずつそろいません。出題範囲を広げてください。");
    }
    startGame({mode:"solo",scope,selectedPool:[...graph.cards.values()],selectedTargets:possible,difficulty,span,graph});
  } catch (error) { showToast(readableError(error)); }
  finally { soloLoading = false; el.startBeginnerSolo.disabled = el.playAgain.disabled = false; }
}

function bindEvents() {
  el.rangeStart.addEventListener("input", () => updateRangeSelection("start"));
  el.rangeEnd.addEventListener("input", () => updateRangeSelection("end"));
  el.rangeTicks.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-index]");
    if (button) setRangeMarker(Number(button.dataset.index));
  });
  [el.startSolo, el.navSolo].forEach(button => button.addEventListener("click", () => showDifficulty("solo")));
  el.difficultyBack.addEventListener("click", showHome);
  el.beginnerMode.addEventListener("click", () => selectedMode === "online" ? showOnlinePanel() : el.rangeStart.focus());
  el.startBeginnerSolo.addEventListener("click", startSelectedSolo);
  el.onlineBack.addEventListener("click", () => showDifficulty("online"));
  el.chooseCasual.addEventListener("click", () => showOnlineSection("casualSetup"));
  el.chooseRanked.addEventListener("click", () => showOnlineSection("rankedQueue"));
  el.casualBack.addEventListener("click", () => showOnlineSection("onlineModeSelect"));
  el.rankedBack.addEventListener("click", async () => {
    if (queueTimer) await cancelRankedSearch();
    showOnlineSection("onlineModeSelect");
  });
  el.createRoom.addEventListener("click", createRoom);
  el.joinRoom.addEventListener("click", joinRoom);
  el.copyRoomCode.addEventListener("click", copyRoomCode);
  el.toggleReady.addEventListener("click", toggleReady);
  el.startRoom.addEventListener("click", startRoom);
  el.leaveRoom.addEventListener("click", leaveRoom);
  el.findRanked.addEventListener("click", startRankedSearch);
  el.cancelRanked.addEventListener("click", cancelRankedSearch);
  el.playerName.addEventListener("change", saveDisplayName);
  el.playerName.addEventListener("blur", saveDisplayName);

  el.backHome.addEventListener("click", showHome);
  el.brandHome.addEventListener("click", (event) => { event.preventDefault(); showHome(); });
  el.summaryHome.addEventListener("click", showHome);
  el.playAgain.addEventListener("click", () => {
    if (game?.mode === "solo") startSelectedSolo();
    else showDifficulty("online");
  });
  el.putLeft.addEventListener("click", () => placeSelected("left"));
  el.putRight.addEventListener("click", () => placeSelected("right"));
  el.leftSlot.addEventListener("click", () => selectPlacedCard("left"));
  el.rightSlot.addEventListener("click", () => selectPlacedCard("right"));
  el.submitAnswer.addEventListener("click", submitAnswer);
  el.nextRound.addEventListener("click", advanceRound);
}

function saveDisplayName() {
  const name = el.playerName.value.trim().slice(0, 20);
  el.playerName.value = name;
  try { if (name) localStorage.setItem(DISPLAY_NAME_KEY, name); } catch {}
}

function playerName() {
  saveDisplayName();
  return el.playerName.value.trim();
}

function getSupabase() {
  if (supabaseClient) return supabaseClient;
  const config = window.HASAME_SUPABASE_CONFIG;
  if (!config?.url || !config?.publishableKey) {
    throw new Error("Supabase の URL と Publishable key が設定されていません。supabase-config.js を確認してください。");
  }
  if (!window.supabase?.createClient) throw new Error("Supabase クライアントを読み込めませんでした。");
  supabaseClient = window.supabase.createClient(config.url, config.publishableKey);
  return supabaseClient;
}

async function ensureAuthenticated() {
  await prepareOnlineAssets();
  const client = getSupabase();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) throw sessionError;
  if (sessionData.session?.user) {
    currentUser = sessionData.session.user;
    return currentUser;
  }
  const { data, error } = await client.auth.signInAnonymously();
  if (error) {
    if (/anonymous|disabled|signup/i.test(error.message)) {
      throw new Error("Supabase の Auth 設定で Anonymous Sign-Ins を有効にしてください。");
    }
    throw error;
  }
  currentUser = data.user;
  return currentUser;
}

function showDifficulty(mode) {
  showHome();
  selectedMode = mode;
  el.homeLanding.hidden = true;
  el.difficultyPanel.hidden = false;
  el.difficultyHeading.textContent = mode === "solo" ? "ひとりで：難易度を選ぶ" : "みんなで：難易度を選ぶ";
  el.navSolo.classList.toggle("is-active", mode === "solo");
  el.navMultiplayer.classList.toggle("is-active", mode === "online");
  el.difficultyHeading.focus();
}

function showOnlinePanel() {
  soloLaunch++;
  el.difficultyPanel.hidden = true;
  el.onlinePreviewNote.hidden = !window.HASAME_PREVIEW;
  for (const button of [el.createRoom, el.joinRoom, el.findRanked]) button.disabled = !!window.HASAME_PREVIEW;
  el.homeScreen.hidden = false;
  el.homeLanding.hidden = true;
  el.gameScreen.hidden = true;
  el.summaryScreen.hidden = true;
  el.onlinePanel.hidden = false;
  el.onlineModeSelect.hidden = false;
  el.casualSetup.hidden = true;
  el.roomLobby.hidden = true;
  el.rankedQueue.hidden = true;
  el.navSolo.classList.remove("is-active");
  el.navMultiplayer.classList.add("is-active");
  el.onlineTitle.focus();
}

function showOnlineSection(id) {
  el.onlineModeSelect.hidden = id !== "onlineModeSelect";
  el.casualSetup.hidden = id !== "casualSetup";
  el.roomLobby.hidden = id !== "roomLobby";
  el.rankedQueue.hidden = id !== "rankedQueue";
}

function showScreen(screenId) {
  ["homeScreen", "gameScreen", "summaryScreen"].forEach((id) => { el[id].hidden = id !== screenId; });
  document.querySelector(".app-shell").classList.toggle("is-playing", screenId !== "homeScreen");
}

function showHome() {
  soloLaunch++;
  if (queueTimer) cancelRankedSearch();
  cleanupChannels();
  onlineSession = null;
  game = null;
  el.onlinePanel.hidden = true;
  el.homeLanding.hidden = false;
  el.difficultyPanel.hidden = true;
  el.onlineModeSelect.hidden = false;
  el.casualSetup.hidden = true;
  el.roomLobby.hidden = true;
  el.rankedQueue.hidden = true;
  el.onlineResults.hidden = true;
  el.rankBattleBar.hidden = true;
  el.navSolo.classList.add("is-active");
  el.navMultiplayer.classList.remove("is-active");
  showScreen("homeScreen");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showToast(message) {
  if (!el.toast) return;
  el.toast.textContent = message;
  el.toast.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.toast.classList.remove("is-visible"), 3600);
}

async function createRoom() {
  try {
    await ensureAuthenticated();
    const name = requirePlayerName();
    const { data, error } = await supabaseClient.rpc("hasame_create_room", { p_display_name: name });
    if (error) throw error;
    const row = firstRow(data);
    onlineSession = { type: "casual", roomId: row.room_id, roomCode: row.room_code, isHost: true, startedGame: false };
    await enterRoomLobby();
  } catch (error) { showToast(readableError(error)); }
}

async function joinRoom() {
  try {
    await ensureAuthenticated();
    const name = requirePlayerName();
    const code = el.roomCodeInput.value.trim().toUpperCase();
    if (code.length !== 6) throw new Error("6文字のルームコードを入力してください。");
    const { data, error } = await supabaseClient.rpc("hasame_join_room", { p_code: code, p_display_name: name });
    if (error) throw error;
    const row = firstRow(data);
    onlineSession = { type: "casual", roomId: row.room_id, roomCode: row.room_code, isHost: false, startedGame: false };
    await enterRoomLobby();
  } catch (error) { showToast(readableError(error)); }
}

function requirePlayerName() {
  const name = playerName();
  if (name.length < 1) throw new Error("プレイヤー名を入力してください。");
  return name;
}

function firstRow(data) {
  if (Array.isArray(data)) return data[0];
  return data;
}

async function enterRoomLobby() {
  showOnlineSection("roomLobby");
  el.roomCodeDisplay.textContent = onlineSession.roomCode;
  if (roomChannel) await getSupabase().removeChannel(roomChannel);
  roomChannel = getSupabase()
    .channel(`hasame-room-${onlineSession.roomId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "hasame_rooms", filter: `id=eq.${onlineSession.roomId}` }, loadRoom)
    .on("postgres_changes", { event: "*", schema: "public", table: "hasame_room_players", filter: `room_id=eq.${onlineSession.roomId}` }, loadRoom)
    .subscribe();
  await loadRoom();
}

async function loadRoom() {
  if (!onlineSession?.roomId) return;
  const roomResult = await getSupabase().from("hasame_rooms").select("*").eq("id", onlineSession.roomId).maybeSingle();
  if (roomResult.error) { showToast(readableError(roomResult.error)); return; }
  if (!roomResult.data) { el.roomStatus.textContent = "ルームが見つかりません。"; return; }
  const playerResult = await getSupabase()
    .from("hasame_room_players")
    .select("room_id,user_id,display_name,is_host,is_ready,score,finished_at,joined_at")
    .eq("room_id", onlineSession.roomId)
    .order("joined_at");
  if (playerResult.error) { showToast(readableError(playerResult.error)); return; }

  const room = roomResult.data;
  const players = playerResult.data || [];
  onlineSession.room = room;
  onlineSession.players = players;
  onlineSession.isHost = room.host_user_id === currentUser.id;
  el.roomCodeDisplay.textContent = room.code;
  el.roomPlayerCount.textContent = `${players.length}/${room.max_players}人`;
  el.roomStatus.textContent = room.status === "waiting" ? "参加者がそろったら、全員が準備完了を押してください。"
    : room.status === "playing" ? "ゲーム進行中です。"
    : "ゲーム終了。結果を表示しています。";
  const list = players.map((player) => {
    const row = document.createElement("li");
    row.className = "room-player-row";
    const name = document.createElement("span");
    name.textContent = `${player.display_name}${player.is_host ? "（ホスト）" : ""}`;
    const state = document.createElement("span");
    state.className = `player-state${player.is_ready ? " is-ready" : ""}`;
    state.textContent = player.finished_at ? `${player.score.toLocaleString("ja-JP")}点` : player.is_ready ? "準備完了" : "準備中";
    row.append(name, state);
    return row;
  });
  el.roomPlayerList.replaceChildren(...list);
  const me = players.find((player) => player.user_id === currentUser.id);
  el.toggleReady.textContent = me?.is_ready ? "準備を解除" : "準備完了";
  el.toggleReady.hidden = room.status !== "waiting";
  const allReady = players.length >= 2 && players.every((player) => player.is_ready);
  el.startRoom.hidden = !onlineSession.isHost || room.status !== "waiting";
  el.startRoom.disabled = !allReady;
  el.leaveRoom.hidden = room.status !== "waiting";

  if (room.status === "playing" && !onlineSession.startedGame) {
    const session = onlineSession;
    session.startedGame = true;
    try { await startOnlineIntro("casual", room.id, session); }
    catch (error) { session.startedGame = false; showToast(readableError(error)); }
  } else if (room.status === "finished") {
    renderCasualResults(players);
  }
}

async function toggleReady() {
  try {
    const me = onlineSession?.players?.find((player) => player.user_id === currentUser.id);
    const { error } = await getSupabase().rpc("hasame_set_room_ready", {
      p_room_id: onlineSession.roomId,
      p_ready: !me?.is_ready
    });
    if (error) throw error;
    await loadRoom();
  } catch (error) { showToast(readableError(error)); }
}

async function startRoom() {
  try {
    const { data, error } = await getSupabase().rpc("hasame_start_room", { p_room_id: onlineSession.roomId });
    if (error) throw error;
    if (!data) throw new Error("全員の準備が完了していません。");
    await loadRoom();
  } catch (error) { showToast(readableError(error)); }
}

async function leaveRoom() {
  try {
    const { error } = await getSupabase().rpc("hasame_leave_room", { p_room_id: onlineSession.roomId });
    if (error) throw error;
    cleanupChannels();
    onlineSession = null;
    showOnlineSection("casualSetup");
  } catch (error) { showToast(readableError(error)); }
}

async function copyRoomCode() {
  try {
    await navigator.clipboard.writeText(onlineSession.roomCode);
    showToast("ルームコードをコピーしました。");
  } catch { showToast(`ルームコード：${onlineSession.roomCode}`); }
}

async function startRankedSearch() {
  if (queueBusy) return;
  try {
    await ensureAuthenticated();
    requirePlayerName();
    queueBusy = true;
    el.findRanked.hidden = true;
    el.cancelRanked.hidden = false;
    el.rankedStatus.textContent = "対戦相手を探しています。";
    await pollRankedQueue();
    if (queueBusy) {
      if (queueTimer) window.clearInterval(queueTimer);
      queueTimer = window.setInterval(pollRankedQueue, 4000);
    }
  } catch (error) {
    queueBusy = false;
    el.findRanked.hidden = false;
    el.cancelRanked.hidden = true;
    showToast(readableError(error));
  }
}

async function pollRankedQueue() {
  if (!queueBusy) return;
  try {
    const { data, error } = await getSupabase().rpc("hasame_join_ranked_queue", { p_display_name: requirePlayerName() });
    if (error) throw error;
    const row = firstRow(data);
    el.rankedRating.textContent = `現在のレート：${row.own_rating ?? 1000}`;
    if (row.queue_status === "matched" && row.match_id) {
      queueBusy = false;
      if (queueTimer) window.clearInterval(queueTimer);
      queueTimer = null;
      el.cancelRanked.hidden = true;
      el.rankedStatus.textContent = `${row.opponent_name} さんとマッチしました。`;
      await enterRankedMatch(row);
    }
  } catch (error) {
    await cancelRankedSearch();
    showToast(readableError(error));
  }
}

async function cancelRankedSearch() {
  queueBusy = false;
  if (queueTimer) window.clearInterval(queueTimer);
  queueTimer = null;
  try {
    if (supabaseClient && currentUser) await supabaseClient.rpc("hasame_leave_ranked_queue");
  } catch {}
  if (el.findRanked) el.findRanked.hidden = false;
  if (el.cancelRanked) el.cancelRanked.hidden = true;
  if (el.rankedStatus) el.rankedStatus.textContent = "検索を中止しました。";
}

async function enterRankedMatch(row) {
  const { data: match, error } = await getSupabase().from("hasame_ranked_matches").select("*").eq("id", row.match_id).single();
  if (error) throw error;
  const opponentName = match.player_a_id === currentUser.id ? match.player_b_name : match.player_a_name;
  onlineSession = {
    type: "ranked",
    matchId: match.id,
    opponentName,
    opponentRating: row.opponent_rating,
    myRating: row.own_rating,
    match,
    startedGame: true
  };
  subscribeRankedMatch();
  await startOnlineIntro("ranked", match.id, onlineSession);
}

function subscribeRankedMatch() {
  if (rankedChannel) getSupabase().removeChannel(rankedChannel);
  rankedChannel = getSupabase()
    .channel(`hasame-ranked-${onlineSession.matchId}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "hasame_ranked_matches", filter: `id=eq.${onlineSession.matchId}` }, refreshRankedMatch)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "hasame_ranked_round_answers", filter: `match_id=eq.${onlineSession.matchId}` }, refreshRankedMatch)
    .subscribe();
}

async function refreshRankedMatch() {
  if (!onlineSession?.matchId || !game || game.mode !== "ranked") return;
  const { data, error } = await getSupabase().from("hasame_ranked_matches").select("*").eq("id", onlineSession.matchId).single();
  if (error || !data) return;
  updateRankHud(data);
  onlineSession.match = data;
  game.matchStatus = data.status;
  if (data.status === "completed" || data.current_round > game.roundNumber) {
    await markRankedRoundResolved(data);
  }
}

function updateRankHud(match) {
  if (!el.rankBattleBar || !currentUser) return;
  const amA = match.player_a_id === currentUser.id;
  el.rankBattleBar.hidden = false;
  el.rankOpponentName.textContent = onlineSession?.opponentName || "対戦相手";
  el.ownHp.textContent = (amA ? match.hp_a : match.hp_b).toLocaleString("ja-JP");
  el.opponentHp.textContent = (amA ? match.hp_b : match.hp_a).toLocaleString("ja-JP");
}

async function markRankedRoundResolved(match) {
  if (!game || game.mode !== "ranked" || game.rankResolved) return;
  game.rankResolved = true;
  if (rankedProgressTimer) window.clearInterval(rankedProgressTimer);
  rankedProgressTimer = null;
  updateRankHud(match);
  el.nextRound.disabled = false;
  el.nextRound.textContent = match.status === "completed" || game.roundNumber >= ROUNDS_PER_GAME
    ? "対戦結果を見る →" : "次の問題へ →";
  const amA = match.player_a_id === currentUser.id;
  const ownScore = amA ? match.score_a : match.score_b;
  const opponentScore = amA ? match.score_b : match.score_a;
  el.gapNote.textContent = `このラウンドの対戦が確定しました。HP あなた ${amA ? match.hp_a : match.hp_b} ／ 相手 ${amA ? match.hp_b : match.hp_a}。累計 ${ownScore} 対 ${opponentScore}。`;
}

async function submitRankedRound(points) {
  if (!onlineSession?.matchId || !game || game.rankSubmitted) return;
  game.rankSubmitted = true;
  game.rankResolved = false;
  el.nextRound.disabled = true;
  el.nextRound.textContent = "相手の回答待ち…";
  el.gapNote.textContent = "回答を送信しました。相手の回答を待っています。";
  try {
    const { data, error } = await getSupabase().rpc("hasame_submit_ranked_round", {
      p_match_id: onlineSession.matchId,
      p_round_number: game.roundNumber,
      p_points: points,
      p_left_event_id: game.left.id,
      p_right_event_id: game.right.id,
      p_correct: game.lastCorrect
    });
    if (error) throw error;
    const row = firstRow(data);
    if (row) {
      game.matchStatus = row.match_status;
      updateRankHud({
        player_a_id: currentUser.id === onlineSession.match.player_a_id ? currentUser.id : onlineSession.match.player_a_id,
        player_b_id: onlineSession.match.player_b_id,
        hp_a: row.hp_a,
        hp_b: row.hp_b,
        score_a: row.score_a,
        score_b: row.score_b
      });
      if (row.round_resolved) {
        game.rankResolved = true;
        el.nextRound.disabled = false;
        el.nextRound.textContent = row.match_status === "completed" || game.roundNumber >= ROUNDS_PER_GAME
          ? "対戦結果を見る →" : "次の問題へ →";
        const amA = onlineSession.match.player_a_id === currentUser.id;
        const ownHp = amA ? row.hp_a : row.hp_b;
        const opponentHp = amA ? row.hp_b : row.hp_a;
        el.gapNote.textContent = `このラウンドの対戦が確定しました。HP あなた ${ownHp} ／ 相手 ${opponentHp}。`;
      }
    }
    if (!game.rankResolved) {
      if (rankedProgressTimer) window.clearInterval(rankedProgressTimer);
      rankedProgressTimer = window.setInterval(refreshRankedMatch, 2000);
    }
  } catch (error) {
    game.rankSubmitted = false;
    el.nextRound.disabled = false;
    showToast(readableError(error));
  }
}

function cleanupChannels() {
  if (roomChannel && supabaseClient) supabaseClient.removeChannel(roomChannel);
  if (rankedChannel && supabaseClient) supabaseClient.removeChannel(rankedChannel);
  roomChannel = null;
  rankedChannel = null;
  if (rankedProgressTimer) window.clearInterval(rankedProgressTimer);
  rankedProgressTimer = null;
}

// Match IDs seed all clients with the same five questions, independent of solo settings.
async function startOnlineIntro(mode, seed, session) {
  const graph = await getCausalGraph();
  if (onlineSession !== session) return;
  const scope = "all";
  const possible = causalTargets(graph, scope, INTRO_SPAN)
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  if (possible.length < ROUNDS_PER_GAME) throw new Error("初級の対戦には、出題できるお題が5題以上必要です。");
  startGame({mode, seed, scope, selectedPool: [...graph.cards.values()], selectedTargets: possible,
    difficulty: 0, span: INTRO_SPAN, graph});
}

function startGame({ mode, seed = null, scope, selectedPool, selectedTargets, difficulty, span, graph, first = "" }) {
  if (!graph || !selectedPool || !selectedTargets?.length) {
    showToast("この条件では、使用できる札が前後5枚ずつそろいません。");
    return;
  }
  const pool = selectedPool, possible = selectedTargets;
  game = {
    mode, seed, scope, pool, possible, difficulty, span, graph, first, totalRounds: graph ? Math.min(ROUNDS_PER_GAME, possible.length) : ROUNDS_PER_GAME, loadingRound: false,
    roundNumber: 0, total: 0, usedTargets: [], current: null,
    rounds: [],
    left: null, right: null, selectedId: null, answered: false,
    random: Math.random, rankResolved: false, rankSubmitted: false,
    lastCorrect: false, matchStatus: onlineSession?.match?.status || null
  };
  el.totalScore.textContent = "0";
  el.modeLabel.textContent = mode === "solo" ? (SCOPE_LABELS[scope] ?? "ひとりで")
    : mode === "casual" ? "カジュアル・初級"
    : "ランク・初級";
  el.rankBattleBar.hidden = mode !== "ranked";
  if (mode === "ranked" && onlineSession?.match) updateRankHud(onlineSession.match);
  el.onlineResults.hidden = true;
  showScreen("gameScreen");
  createRound();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function createRound() {
  const nextNumber = game.roundNumber + 1;
  game.random = game.seed ? seededRandom(`${game.seed}:${nextNumber}`) : Math.random;
  const target = nextNumber === 1 && game.first ? game.graph.cards.get(game.first) : chooseTarget();
  if (!target) {
    showToast("この範囲で出題できるお題がありません。");
    showHome();
    return;
  }
  const [before, after] = draw365Sides(game.graph, target, game.span, game.random);
  if (before.length !== CARDS_PER_SIDE || after.length !== CARDS_PER_SIDE) {
    showToast("この条件では札が足りません。出題範囲を広げてください。");
    showHome();
    return;
  }
  const rankScoring = [target,...before,...after].some(e => e.masked);
  const scoreTime = rankScoring ? gameOrder : eventTime;
  // For a custom year range the draft is already sorted by representative date.
  // For untimed cards use only catalogue positions, never a recovered calendar date.
  before.sort((a,b) => scoreTime(b)-scoreTime(a));
  after.sort((a,b) => scoreTime(a)-scoreTime(b));

  game.roundNumber = nextNumber;
  game.usedTargets.push(target.id);
  const candidateSpan = scoreTime(after.at(-1)) - scoreTime(before.at(-1));
  game.current = { target, options: shuffle([...before, ...after], game.random), before, after, candidateSpan, rankScoring };
  game.left = null;
  game.right = null;
  game.selectedId = null;
  game.answered = false;
  game.rankResolved = false;
  game.rankSubmitted = false;

  el.roundCounter.textContent = `第${game.roundNumber}問 / ${game.totalRounds}`;
  el.roundProgress.setAttribute("aria-valuemax", String(game.totalRounds));
  el.roundProgress.setAttribute("aria-valuenow", String(game.roundNumber));
  [...el.roundProgress.children].forEach((segment, index) => {
    segment.hidden = index >= game.totalRounds;
    segment.classList.toggle("is-done", index < game.roundNumber);
    segment.classList.toggle("is-current", index === game.roundNumber - 1);
  });
  el.targetTitle.textContent = target.displayTitle;
  el.targetRegion.textContent = `${target.region} ／ ${target.theme}`;
  el.answerPanel.hidden = true;
  el.submitAnswer.hidden = false;
  el.submitAnswer.disabled = true;
  el.nextRound.disabled = false;
  el.nextRound.textContent = game.roundNumber === game.totalRounds ? "結果を見る →" : "次の問題へ →";
  renderSlots();
  renderOptions();
  updatePlacementControls();

}

function comparableSides(pool, target) {
  const time = eventTime(target);
  const before = [], after = [];
  for (const event of pool) {
    if (event.id === target.id || !canCompare(event, target)) continue;
    const value = eventTime(event);
    if (value < time) before.push(event);
    if (value > time) after.push(event);
  }
  return [before.sort((a, b) => eventTime(b) - eventTime(a)), after.sort((a, b) => eventTime(a) - eventTime(b))];
}

// Enumerate the admissible outer pairs without enumerating all ten-card sets.
// To be the outermost card on its side, a card must have at least four closer
// comparable cards available. Either end may be closer than the upper bound.
function spanPairs(before, after, { min, max }, visit) {
  if (before.length < CARDS_PER_SIDE || after.length < CARDS_PER_SIDE) return false;
  const first = CARDS_PER_SIDE - 1;
  const earlier = before.map(eventTime), later = after.map(eventTime);
  if (later[first] - earlier[first] > max + 1e-10) return false;
  let found = false, lower = later.length, upper = later.length;
  for (let i = first; i < earlier.length; i++) {
    while (lower > first && later[lower - 1] - earlier[i] >= min - 1e-10) lower--;
    while (upper > first && later[upper - 1] - earlier[i] > max + 1e-10) upper--;
    if (lower >= upper) continue;
    if (!visit) return true;
    found = true;
    visit(i, lower, upper);
  }
  return found;
}

function eligibleSpanTargets(pool, span) {
  const possible = eligibleTargets(pool);
  // An unrestricted lower bound only needs the fifth closest card per side.
  // Use one common sort, then walk away from each target until each side has five.
  if (span.min === 0) {
    const ordered = pool.map((e) => [e, eventTime(e)]).sort((a, b) => a[1] - b[1]);
    const positions = new Map(ordered.map(([e], i) => [e.id, i]));
    return possible.filter((target) => {
      const pos = positions.get(target.id), time = ordered[pos][1];
      const fifth = (step) => {
        let seen = 0;
        for (let i = pos + step; i >= 0 && i < ordered.length; i += step) {
          const [candidate, date] = ordered[i];
          if (Math.abs(date - time) > span.max + 1e-10) break;
          if (date !== time && canCompare(candidate, target) && ++seen === CARDS_PER_SIDE) return date;
        }
        return NaN;
      };
      return fifth(1) - fifth(-1) <= span.max + 1e-10;
    });
  }
  return possible.filter((target) => spanPairs(...comparableSides(pool, target), span));
}

function drawSpanCards(before, after, span, random) {
  let left, right, pairCount = 0;
  spanPairs(before, after, span, (i, lower, upper) => {
    // Reservoir sample across bounded pairs, weighting each row by its length.
    const count = upper - lower;
    pairCount += count;
    const sample = Math.floor(random() * pairCount);
    if (sample < count) [left, right] = [i, lower + sample];
  });
  const drawSide = (cards, outer) => {
    const indexes = shuffle(Array.from({ length: outer }, (_, i) => i), random)
      .slice(0, CARDS_PER_SIDE - 1).sort((a, b) => a - b);
    return [...indexes.map((i) => cards[i]), cards[outer]];
  };
  return [drawSide(before, left), drawSide(after, right)];
}

function chooseTarget() {
  const unused = game.possible.filter((event) => !game.usedTargets.includes(event.id));
  const pool = unused.length ? unused : game.possible;
  return pool[Math.floor(game.random() * pool.length)];
}

function renderSlots() {
  renderSlot(el.leftSlot, game.left, "左");
  renderSlot(el.rightSlot, game.right, "右");
  el.submitAnswer.disabled = game.answered || !game.left || !game.right;
}

function renderSlot(button, event, side) {
  button.replaceChildren();
  button.classList.toggle("slot-filled", Boolean(event));
  button.disabled = game.answered;
  if (!event) {
    const placeholder = document.createElement("span");
    placeholder.className = "slot-placeholder";
    placeholder.textContent = "ここに置く";
    button.append(placeholder);
    button.setAttribute("aria-label", `${side}の札。選んだ候補をここに置きます`);
    return;
  }
  const title = document.createElement("span");
  title.className = "slot-event-title";
  title.textContent = event.displayTitle;
  button.append(title);
  if (game.answered) {
    const date = document.createElement("span");
    date.className = "slot-event-date";
    date.textContent = formatRevealDate(event, [game.current.target, ...game.current.options]);
    button.append(date);
  }
  button.setAttribute("aria-label", `${side}の札：${event.displayTitle}${game.answered ? `、${formatRevealDate(event, [game.current.target, ...game.current.options])}` : ""}`);
}

function renderOptions() {
  el.optionsGrid.replaceChildren();
  game.current.options.forEach((event) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "option-card";
    card.classList.toggle("is-selected", game.selectedId === event.id);
    card.disabled = game.answered;
    card.setAttribute("aria-pressed", String(game.selectedId === event.id));
    const main = document.createElement("span");
    main.className = "option-main";
    const title = document.createElement("span");
    title.className = "option-title";
    title.textContent = event.displayTitle;
    main.append(title);
    if (game.answered) {
      const date = document.createElement("span");
      date.className = "option-date";
      date.textContent = formatRevealDate(event, [game.current.target, ...game.current.options]);
      main.append(date);
    }
    const meta = document.createElement("span");
    meta.className = "option-meta";
    meta.textContent = `${event.region} ・ ${event.theme}`;
    card.append(main);
    const note = candidateHint(event);
    if (note) {
      const hint = document.createElement("span");
      hint.className = "option-hint";
      hint.textContent = note;
      card.append(hint);
    }
    card.append(meta);
    card.addEventListener("click", () => {
      if (game.answered) return;
      game.selectedId = event.id;
      renderOptions();
      updatePlacementControls();
    });
    el.optionsGrid.append(card);
  });
}

function placeSelected(side) {
  if (!game || game.answered || !game.selectedId) return;
  const event = game.current.options.find((item) => item.id === game.selectedId);
  if (!event) return;
  const otherSide = side === "left" ? "right" : "left";
  if (game[otherSide]?.id === event.id) game[otherSide] = null;
  game[side] = event;
  game.selectedId = null;
  renderSlots();
  renderOptions();
  updatePlacementControls();
}

function selectPlacedCard(side) {
  if (!game || game.answered || !game[side]) return;
  game.selectedId = game[side].id;
  renderOptions();
  updatePlacementControls();
}

function updatePlacementControls() {
  const selected = game?.current.options.find((event) => event.id === game.selectedId);
  el.putLeft.disabled = game?.answered || !selected;
  el.putRight.disabled = game?.answered || !selected;
  el.leftSlot.disabled = game?.answered;
  el.rightSlot.disabled = game?.answered;
  if (selected) el.selectionHint.textContent = `${selected.displayTitle}。左か右を選択`;
  else if (game?.left && game?.right) el.selectionHint.textContent = "2枚を配置済み。答え合わせ";
  else el.selectionHint.textContent = "候補の札を選択";
  el.submitAnswer.disabled = game?.answered || !game?.left || !game?.right;
}

function submitAnswer() {
  if (!game?.left || !game?.right || game.answered) return;
  const { target, options } = game.current;
  const correct = gameOrder(game.left) < gameOrder(target) && gameOrder(target) < gameOrder(game.right);
  game.lastCorrect = correct;
  const scoreTime = game.current.rankScoring ? gameOrder : eventTime;
  const gap = scoreTime(game.right) - scoreTime(game.left);
  const closestGap = scoreTime(game.current.after[0]) - scoreTime(game.current.before[0]);
  const widestGap = scoreTime(game.current.after.at(-1)) - scoreTime(game.current.before.at(-1));
  let points = 0;
  if (correct) {
    points = widestGap <= closestGap ? 1000 : Math.round(1000 * (widestGap - gap) / (widestGap - closestGap));
    points = Math.max(0, Math.min(1000, points));
  }

  game.answered = true;
  game.selectedId = null;
  game.total += points;
  game.rounds.push({
    number: game.roundNumber, target, options: [...options], left: game.left, right: game.right,
    points, correct, gap
  });
  el.totalScore.textContent = game.total.toLocaleString("ja-JP");
  el.submitAnswer.hidden = true;
  el.answerPanel.hidden = false;
  el.answerPanel.classList.toggle("is-correct", correct);
  el.answerPanel.classList.toggle("is-wrong", !correct);
  el.answerEyebrow.textContent = correct ? "正解" : "不正解";
  el.answerTitle.textContent = "正しい順序";
  el.answerSummary.textContent = correct
    ? `${formatRevealDate(game.left, [target, ...options])} の出来事 → お題 → ${formatRevealDate(game.right, [target, ...options])} の出来事`
    : "";
  el.roundPoints.textContent = points.toLocaleString("ja-JP");
  const answerGap = correct ? `選んだ札の間隔 約${formatInterval(gap)}` : "0点";
  el.gapNote.textContent = game.current.rankScoring ? "この問題は年数ではなく年表上の順番で採点" : game.mode === "solo"
    ? `${answerGap} ／ 候補全体 約${formatInterval(game.current.candidateSpan)}`
    : (correct ? `間隔 約${formatInterval(gap)}` : "0点");

  renderSlots();
  renderOptions();
  updatePlacementControls();
  renderReview(target, options, game.left, game.right);
  el.nextRound.textContent = game.roundNumber === game.totalRounds ? "結果を見る →" : "次の問題へ →";
  el.answerPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });

  if (game.mode === "ranked") submitRankedRound(points);
}

function renderReview(target, options, left, right) {
  const entries = [target, ...options].sort((a, b) => gameOrder(a) - gameOrder(b));
  el.answerReview.replaceChildren();
  entries.forEach((event) => {
    const row = document.createElement("div");
    row.className = "review-row";
    if (event.id === target.id) row.classList.add("is-target");
    if (event.id === left.id || event.id === right.id) row.classList.add("is-chosen");
    const role = document.createElement("span");
    role.className = "review-role";
    role.textContent = event.id === target.id ? "お題" : event.id === left.id ? "左の札" : event.id === right.id ? "右の札" : "候補";
    const title = document.createElement("span");
    title.className = "review-title";
    title.textContent = event.displayTitle;
    const date = document.createElement("time");
    date.className = "review-date";
    date.textContent = formatRevealDate(event, entries);
    row.append(role, title, date);
    el.answerReview.append(row);
  });
  if (!game.graph) return;
  const links = document.createElement("section");
  links.className = "causal-review";
  const heading = document.createElement("h3");
  heading.textContent = "この問題に出た札のつながり";
  links.append(heading);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i], b = entries[j];
      const {relation} = inspectCausalPair(game.graph, a.id, b.id);
      if (!relation) continue;
      const card = document.createElement("article");
      const title = document.createElement("strong");
      const explanation = document.createElement("p");
      title.textContent = a.displayTitle + " → " + b.displayTitle;
      explanation.textContent = relation.explanation;
      card.append(title, explanation);
      links.append(card);
    }
  }
  if (links.childElementCount > 1) el.answerReview.append(links);
}

async function advanceRound() {
  if (!game.answered || game.loadingRound) return;
  if (game.mode === "ranked" && !game.rankResolved) return;
  if (game.mode === "ranked" && game.matchStatus === "completed") {
    await finishGame();
    return;
  }
  if (game.roundNumber >= game.totalRounds) {
    await finishGame();
    return;
  }
  createRound();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function finishGame() {
  if (game.mode === "casual") await finishCasualGame();
  if (game.mode === "ranked") await finishRankedGame();
  el.finalScore.textContent = game.total.toLocaleString("ja-JP");
  let previousBest = 0;
  const recordKey = HIGH_SCORE_KEY + "-intro365-" + game.totalRounds;
  try { previousBest = Number(localStorage.getItem(recordKey) || 0); } catch {}
  const isNewRecord = game.total > previousBest;
  const best = Math.max(previousBest, game.total);
  try { localStorage.setItem(recordKey, String(best)); } catch {}
  el.bestScore.textContent = isNewRecord ? "新記録" : `最高記録 ${best.toLocaleString("ja-JP")}点`;
  renderGameSummary();
  showScreen("summaryScreen");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderGameSummary() {
  el.roundSummary.replaceChildren();
  game.rounds.forEach((round) => {
    const details = document.createElement("details");
    details.className = "round-summary-item";
    const heading = document.createElement("summary");
    const number = document.createElement("span");
    number.className = "summary-round-number";
    number.textContent = `R${round.number}`;
    const target = document.createElement("strong");
    target.className = "summary-round-target";
    target.textContent = round.target.displayTitle;
    const result = document.createElement("span");
    result.className = `summary-round-result ${round.correct ? "is-correct" : "is-wrong"}`;
    result.textContent = round.correct ? "正解" : "不正解";
    const score = document.createElement("span");
    score.className = "summary-round-score";
    score.textContent = `${round.points.toLocaleString("ja-JP")}点`;
    heading.append(number, target, result, score);

    const eventsPanel = document.createElement("div");
    eventsPanel.className = "round-summary-events";
    const ordered = [round.target, ...round.options].sort((a, b) => gameOrder(a) - gameOrder(b));
    ordered.forEach((event) => {
      const row = document.createElement("div");
      row.className = "round-summary-event";
      const role = document.createElement("span");
      role.className = "round-summary-role";
      role.textContent = event.id === round.target.id ? "お題"
        : event.id === round.left.id ? "左の札"
        : event.id === round.right.id ? "右の札" : "";
      const title = document.createElement("span");
      title.className = "round-summary-title";
      title.textContent = event.displayTitle;
      const date = document.createElement("time");
      date.className = "round-summary-date";
      date.textContent = formatRevealDate(event, ordered);
      row.append(role, title, date);
      eventsPanel.append(row);
    });
    details.append(heading, eventsPanel);
    el.roundSummary.append(details);
  });
}

async function finishCasualGame() {
  try {
    const { error } = await getSupabase().rpc("hasame_submit_room_score", {
      p_room_id: onlineSession.roomId,
      p_score: game.total
    });
    if (error) throw error;
    el.onlineResults.hidden = false;
    el.onlineResultTitle.textContent = "ルームの結果";
    el.onlineResultText.textContent = "得点を送信しました。他の参加者が終了すると順位が更新されます。";
    await loadRoom();
    renderCasualResults(onlineSession.players || []);
  } catch (error) {
    el.onlineResults.hidden = false;
    el.onlineResultTitle.textContent = "結果の送信に失敗しました";
    el.onlineResultText.textContent = readableError(error);
  }
}

function renderCasualResults(players) {
  if (!el.onlineResults || !onlineSession || onlineSession.type !== "casual") return;
  el.onlineResults.hidden = false;
  el.onlineResultTitle.textContent = "カジュアル結果";
  const finished = players.filter((player) => player.finished_at).length;
  el.onlineResultText.textContent = `${players.length}人中${finished}人が結果を送信しました。`;
  const sorted = [...players].sort((a, b) => b.score - a.score);
  const rows = sorted.map((player, index) => {
    const li = document.createElement("li");
    li.className = "room-player-row";
    const name = document.createElement("span");
    name.textContent = `${index + 1}位　${player.display_name}`;
    const score = document.createElement("span");
    score.className = "player-state";
    score.textContent = player.finished_at ? `${player.score.toLocaleString("ja-JP")}点` : "プレイ中";
    li.append(name, score);
    return li;
  });
  el.finalRoomPlayerList.replaceChildren(...rows);
}

async function finishRankedGame() {
  try {
    const { data: match, error } = await getSupabase().from("hasame_ranked_matches").select("*").eq("id", onlineSession.matchId).single();
    if (error) throw error;
    onlineSession.match = match;
    const { data: profile } = await getSupabase().from("hasame_ranked_profiles").select("rating").eq("user_id", currentUser.id).maybeSingle();
    const amA = match.player_a_id === currentUser.id;
    const ownHp = amA ? match.hp_a : match.hp_b;
    const enemyHp = amA ? match.hp_b : match.hp_a;
    const result = match.winner_user_id === currentUser.id ? "勝利"
      : match.winner_user_id ? "敗北" : "引き分け";
    el.onlineResults.hidden = false;
    el.onlineResultTitle.textContent = `ランクマッチ：${result}`;
    el.onlineResultText.textContent = `${onlineSession.opponentName} さんとの対戦。残りHP あなた ${ownHp} ／ 相手 ${enemyHp}。レート ${onlineSession.myRating ?? 1000} → ${profile?.rating ?? onlineSession.myRating ?? 1000}。`;
  } catch (error) {
    el.onlineResults.hidden = false;
    el.onlineResultTitle.textContent = "ランク結果";
    el.onlineResultText.textContent = readableError(error);
  }
}

function canCompare(a, b) {
  const [aStart, aEnd] = eventBounds(a);
  const [bStart, bEnd] = eventBounds(b);
  return aEnd - bStart <= 1e-10 || bEnd - aStart <= 1e-10;
}

function eventTime(event) {
  if (event.sortValue != null) return Number(event.sortValue);
  const [start, end] = eventBounds(event);
  return (start + end) / 2;
}

function astronomicalYear(year) {
  return year < 0 ? year + 1 : year;
}

function eventBounds(event) {
  if (event.rangeStartDate && event.rangeEndDate) {
    const parse = (value) => value.split("-").map(Number);
    return [dateBounds(...parse(event.rangeStartDate))[0], dateBounds(...parse(event.rangeEndDate))[1]];
  }
  if (event.rangeStartYear != null && event.rangeEndYear != null) {
    const start = astronomicalYear(Number(event.rangeStartYear));
    const end = astronomicalYear(Number(event.rangeEndYear)) + 1;
    return [start, end];
  }

  return dateBounds(event.year, event.month, event.day);
}

function dateBounds(rawYear, month, day) {
  const year = astronomicalYear(Number(rawYear));
  if (month == null) return [year, year + 1];
  const start = year + (month - 1) / 12;
  if (day == null) return [start, year + month / 12];
  const date = new Date(0);
  date.setUTCFullYear(year, month, 0);
  const daysInMonth = date.getUTCDate();
  return [start + (day - 1) / (12 * daysInMonth), start + day / (12 * daysInMonth)];
}

function formatYear(event) {
  if (event.dateLabel) return event.dateLabel;
  const base = event.year < 0 ? `紀元前${Math.abs(event.year)}年` : `${event.year}年`;
  return event.dateQualifier ? `${base}${event.dateQualifier}` : base;
}

function formatRevealDate(event, context) {
  if (event.masked) return "年代非表示";
  if (event.dateLabel) return formatYear(event);
  const sameYear = context.filter((other) => other.id !== event.id && other.year === event.year);
  const year = event.year < 0 ? `紀元前${Math.abs(event.year)}年` : `${event.year}年`;
  const qualifier = event.dateQualifier || "";
  if (!sameYear.length || event.month == null) return year + qualifier;
  if (event.rangeEndDate) {
    const [, endMonth, endDay] = event.rangeEndDate.split("-").map(Number);
    if (endMonth !== event.month) return `${year}${event.month}〜${endMonth}月`;
    if (endDay != null && sameYear.some((other) => other.month === event.month)) {
      return `${year}${event.month}月${event.day}〜${endDay}日`;
    }
  }
  if (sameYear.some((other) => other.month === event.month) && event.day != null) {
    return `${year}${event.month}月${event.day}日${qualifier}`;
  }
  return `${year}${event.month}月${qualifier}`;
}

function formatInterval(value) {
  const gap = Math.abs(value);
  if (gap < 1 / 12) return `${Math.max(1, Math.round(gap * 365.2425))}日`;
  if (gap < 1) return `${Math.max(1, Math.round(gap * 12))}か月`;
  const rounded = Math.round(gap * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}年`;
}

function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function seededRandom(seedText) {
  let state = 2166136261;
  for (const char of String(seedText)) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function readableError(error) {
  const message = String(error?.message || error || "通信に失敗しました。");
  if (/Anonymous Sign-Ins/i.test(message)) return "Supabase Auth の Anonymous Sign-Ins を有効にしてください。";
  if (/Failed to fetch|NetworkError/i.test(message)) return "ネットワークに接続できません。通信状態を確認してください。";
  return message;
}

