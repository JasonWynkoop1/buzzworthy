// Archive pack: real TV quiz-show boards, pulled at room start from a
// fan-maintained public dataset (github.com/jwolle1/jeopardy_clue_dataset).
// Nothing from the archive is stored on this site; each new room fetches
// one random season (about 1 to 2.5 MB) and builds boards from it,
// split into topic packs the lobby can switch on and off.
const BWArchive = (() => {
  const BASE = 'https://raw.githubusercontent.com/jwolle1/jeopardy_clue_dataset/main/seasons/';
  const SEASONS = 42;
  const PER_TOPIC = 40;
  const MAX_FINALS = 30;

  // Topic buttons in the lobby. A category goes to the topic whose keywords show up most
  // in its name (counted triple) and its clues; categories that match nothing go to Anything Goes.
  const TOPICS = {
    'History':/\b(histor\w*|wars?|kings?|queens?|presidents?|presidential|empires?|revolution\w*|ancient|centur\w+|civil war|dynast\w*|battles?|colonial|pharaohs?|treaty|emperors?|medieval|founding|generals?|congress|senat\w+|vice president|first lad\w+|napoleon|lincoln|washington)\b/gi,
    'Geography':/\b(geograph\w*|countr\w+|capitals?|cit(y|ies)|rivers?|lakes?|islands?|mountains?|oceans?|continents?|nations?|africa\w*|asia\w*|europe\w*|canad\w+|mexic\w+|border\w*|desert|population|u\.s\. states?|state capital)\b/gi,
    'Science & Nature':/\b(scien\w+|chemi\w+|physic\w*|biolog\w*|elements?|anatom\w*|astronom\w*|planets?|space|animals?|nature|medic\w+|math\w*|plants?|weather|body|bones?|dinosaurs?|birds?|fish|insects?|mammals?|disease|atoms?|molecul\w+|cells?|tech\w*|computers?|invent\w+|trees?|flowers?|dogs?|cats?)\b/gi,
    'Words & Books':/\b(literat\w+|books?|authors?|novels?|novelists?|poe(t|m|try)\w*|words?|vocabulary|shakespeare\w*|language|spell\w*|letters?|fiction|quotations?|rhym\w*|playwrights?|bible\w*|biblical|myth\w*|wrote|written|synonyms?|abbrev\w*|latin|french word|greek)\b/gi,
    'Movies & TV':/\b(movies?|films?|tv|television|oscars?|hollywood|actors?|actress\w*|sitcoms?|cinema|cartoons?|director|starred|stars|show|series|character|disney|emmy)\b/gi,
    'Music':/\b(music\w*|songs?|singers?|bands?|rock|opera\w*|composers?|jazz|albums?|hits?|tunes?|broadway|musicals?|pop|lyrics?|grammy|symphon\w+|guitar|piano|rapper)\b/gi,
    'Sports & Games':/\b(sports?|olympi\w+|baseball|football|basketball|hockey|golf\w*|tennis|nfl|nba|mlb|athlet\w+|games?|teams?|champion\w*|super bowl|world series|boxing|soccer|racing|coach)\b/gi,
    'Food & Drink':/\b(food\w*|cook\w*|cuisine|drinks?|wines?|beers?|fruits?|vegetables?|desserts?|chees\w+|eat\w*|kitchen|recipes?|candy|snacks?|sauces?|bread|cocktails?|meat|restaurant\w*|dish(es)?|chef)\b/gi,
    'Art & Culture':/\b(art|artists?|painters?|paintings?|sculpt\w+|museums?|architect\w*|fashion|religio\w+|philosoph\w+|holidays?|danc\w+|ballet|gods?|goddess\w*|saints?)\b/gi,
  };
  const ANY = 'Anything Goes';

  function topicOf(name, text) {
    let best = ANY, bs = 0;
    for (const [t, re] of Object.entries(TOPICS)) {
      const sc = (name.match(re) || []).length * 3 + (text.match(re) || []).length;
      if (sc > bs) { bs = sc; best = t; }
    }
    return bs >= 3 ? best : ANY;
  }

  const clean = (s) => String(s || '').replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\s+/g, ' ').trim();

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // "(John) Cusack" shows as "John Cusack" and also accepts "Cusack".
  // "Quasimodo (the Hunchback of Notre Dame)" keeps its note on screen and accepts "Quasimodo".
  function response(raw) {
    const r = clean(raw).replace(/^"(.*)"$/, '$1').trim();
    const without = r.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    const leadingOptional = /^\(/.test(r) || /\)\s*\S/.test(r);
    const a = leadingOptional ? r.replace(/[()]/g, '').replace(/\s+/g, ' ').trim() : r;
    const alt = new Set();
    if (without && without !== a) alt.add(without);
    if (a !== r) alt.add(r.replace(/[()]/g, ''));
    // A slash inside a token is part of the answer (AC/DC, 9 3/4, rows/rose),
    // not an invitation to accept just one piece.
    for (const part of without.split(/\s+(?:or|\/)\s+/)) if (part && part !== without) alt.add(part.trim());
    alt.delete(a);
    return { a, alt: [...alt].filter(Boolean).slice(0, 6) };
  }

  function parse(tsv, season) {
    const lines = tsv.split('\n');
    const head = lines.shift().split('\t');
    const col = (n) => head.indexOf(n);
    const iR = col('round'), iV = col('clue_value'), iC = col('category'), iM = col('comments');
    const iQ = col('answer'), iA = col('question'), iD = col('air_date');
    if ([iR, iV, iC, iQ, iA, iD].includes(-1)) return [];
    const groups = new Map();
    const finals = [];
    for (const line of lines) {
      if (!line) continue;
      const f = line.split('\t');
      const round = f[iR], clue = clean(f[iQ]), cat = clean(f[iC]), date = clean(f[iD]);
      const answer = response(f[iA]);
      if (!clue || !answer.a || !cat || !date) continue;
      // Host comments may supply instructions unavailable on our board, even in Final.
      if (clean(f[iM])) continue;
      if (round === '3') {
        finals.push({ category: cat, q: clue, ...answer });
        continue;
      }
      if (round !== '1' && round !== '2') continue;
      const value = Number(f[iV]);
      if (!Number.isFinite(value) || value <= 0) continue;
      const key = `${date}|${round}|${cat}`;
      if (!groups.has(key)) groups.set(key, { name: cat, round, clues: [] });
      groups.get(key).clues.push({ v: value, q: clue, ...answer });
    }
    const categories = [];
    for (const g of groups.values()) {
      // Only full columns: five clues with five different dollar values.
      if (g.clues.length !== 5 || new Set(g.clues.map((c) => c.v)).size !== 5) continue;
      g.clues.sort((x, y) => x.v - y.v);
      categories.push({ name: g.name, clues: g.clues.map(({ q, a, alt }) => ({ q, a, alt })) });
    }
    const seen = new Set();
    const byTopic = new Map([...Object.keys(TOPICS), ANY].map((t) => [t, []]));
    for (const c of shuffle(categories)) {
      const k = c.name.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      byTopic.get(topicOf(c.name, c.clues.map((x) => `${x.q} ${x.a}`).join(' '))).push(c);
    }
    const finalsBy = new Map();
    for (const f of shuffle(finals)) {
      const t = topicOf(f.category, `${f.q} ${f.a}`);
      if (!finalsBy.has(t)) finalsBy.set(t, []);
      finalsBy.get(t).push({ category: f.category, q: f.q, a: f.a, alt: f.alt });
    }
    const year = lines.length ? `${lines[0].split('\t')[iD] || ''}`.slice(0, 4) : '';
    const packs = [];
    for (const [t, cats] of byTopic) {
      if (cats.length < 12) continue;
      packs.push({
        id: `archive-${t.toLowerCase().replace(/[^a-z]+/g, '-')}`,
        title: t,
        description: `Real ${t} boards from season ${season}${year ? ` (${year})` : ''}. A new random season every room.`,
        selected: true,
        categories: cats.slice(0, PER_TOPIC),
        finals: (finalsBy.get(t) || []).slice(0, MAX_FINALS),
      });
    }
    return packs;
  }

  // Seasons 1 and 2 are spotty in the archive, so start from 3. Season N first aired
  // in the fall of 1983 + N, so season 3 is 1986-87 and season 42 is 2025-26.
  const ERAS = {
    any: [3, SEASONS],
    classic: [3, 16],   // 1986-87 to 1999-2000
    '2000s': [17, 26],  // 2000-01 to 2009-10
    recent: [27, SEASONS], // 2010-11 on
  };

  function pickSeason(era) {
    const [lo, hi] = ERAS[era] || ERAS.any;
    return lo + Math.floor(Math.random() * (hi - lo + 1));
  }

  // Downloads one random season from the era and returns { season, packs }.
  async function load(era) {
    const s = pickSeason(era);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(`${BASE}season${s}.tsv`, { signal: ctl.signal });
      if (!res.ok) throw new Error(`season ${s}: ${res.status}`);
      return { season: s, packs: parse(await res.text(), s) };
    } finally {
      clearTimeout(t);
    }
  }

  return { load, parse, response, topicOf, pickSeason, ERAS };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = BWArchive;
else window.BWArchive = BWArchive;
