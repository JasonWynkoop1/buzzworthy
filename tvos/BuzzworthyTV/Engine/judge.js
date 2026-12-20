(function () {
// Lenient answer checking so phone typos don't ruin the fun.

const NUM_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
};

function norm(s) {
  s = String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Drop question phrasing like "what is", "who are", "whats".
  s = s.replace(/^(what|who|where|when|which|whats|whos|wheres)( (is|are|was|were|s))?\s+/, '');
  s = s.replace(/^(a|an|the)\s+/, '');
  s = s
    .split(' ')
    .map((w) => (Object.prototype.hasOwnProperty.call(NUM_WORDS, w) ? String(NUM_WORDS[w]) : w))
    .join(' ');
  return s.trim();
}

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

function tolerance(len) {
  if (len <= 4) return 0;
  if (len <= 7) return 1;
  if (len <= 11) return 2;
  return Math.floor(len / 5);
}

// Check raw numeric answers before text normalization erases signs and decimal points.
function number(s) {
  const input = String(s ?? '').trim().toLowerCase()
    .replace(/^(?:what|who|where|when|which)\s+(?:is|are|was|were)\s+/, '')
    .replace(/[!?]+$/, '').trim().replace(/−/g, '-');
  if (Object.prototype.hasOwnProperty.call(NUM_WORDS, input)) return NUM_WORDS[input];
  if (!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(input)) return null;
  const value = Number(input.replace(/,/g, ''));
  return Number.isFinite(value) ? value : null;
}

function matchOne(g, ans, givenNumber) {
  const answerNumber = number(ans);
  if (answerNumber !== null || givenNumber !== null) return answerNumber !== null && givenNumber === answerNumber;
  const n = norm(ans);
  if (!g || !n) return false;
  if (g === n) return true;
  const gs = g.replace(/ /g, ''), ns = n.replace(/ /g, '');
  if (gs === ns) return true;
  // Pure numbers must match exactly.
  if (/^\d+$/.test(ns) || /^\d+$/.test(gs)) return gs === ns;
  // Don't let typo tolerance turn one year, sequel number, or other digit into another.
  if ((g.match(/\d+/g) || []).join(',') !== (n.match(/\d+/g) || []).join(',')) return false;
  if (lev(gs, ns) <= tolerance(ns.length)) return true;
  // Extra words around the right answer ("the planet mars").
  if ((' ' + g + ' ').includes(' ' + n + ' ') && g.length <= n.length + 14) return true;
  return false;
}

function judge(given, answers) {
  const g = norm(given);
  if (!g) return false;
  const givenNumber = number(given);
  return answers.filter(Boolean).some((a) => matchOne(g, a, givenNumber));
}

if (typeof module !== 'undefined' && module.exports) module.exports = { judge, norm };
else window.BWJudge = { judge, norm };
})();
