const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const webArchive = require('../web/archive.js');
const tvArchive = require('../tvos/BuzzworthyTV/Engine/archive.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const json = (file) => JSON.parse(read(file));
const packs = json('web/questions/index.json');
const variants = [
  ['web', 'web/questions', 'web/engine'],
  ['offline', 'offline/public/questions', 'offline/public/engine'],
  ['tvOS', 'tvos/BuzzworthyTV/Questions', 'tvos/BuzzworthyTV/Engine'],
];
const isText = (x) => typeof x === 'string' && x.trim().length > 0;
const nameKey = (x) => x.toLowerCase().trim();

test('pack indexes list each shipped question pack once', () => {
  assert(packs.length > 0);
  assert.equal(new Set(packs).size, packs.length);
  assert.deepEqual(json('offline/public/questions/index.json').sort(), [...packs].sort());
  for (const [,folder] of variants) {
    assert.deepEqual(fs.readdirSync(path.join(root, folder))
      .filter((name) => name !== 'index.json' && name.endsWith('.json')).sort(),
      packs.map((id) => id + '.json').sort());
  }
});

for (const [label, folder, engine] of variants) {
  const { Game } = require(path.join(root, engine, 'game.js'));
  for (const id of packs) {
    test(`${label}: ${id} loads two complete boards and an answerable final`, () => {
      assert.match(id, /^[a-z0-9_-]+$/);
      const data = json(`${folder}/${id}.json`);
      assert.deepEqual(data, json(`web/questions/${id}.json`));
      assert(isText(data.title));
      assert(data.categories.length >= 12);
      assert(data.finals.length > 0);
      assert(data.finals.every((f) => isText(f.category)));
      const names = data.categories.map((c) => {
        assert(isText(c.name));
        assert.equal(c.clues.length, 5);
        return nameKey(c.name);
      });
      assert.equal(new Set(names).size, names.length);
      const clues = [...data.categories.flatMap((c) => c.clues), ...data.finals];
      assert(clues.every(({ q, a, alt }) =>
        isText(q) && isText(a) && (alt === undefined || (Array.isArray(alt) && alt.every(isText)))));
      assert.equal(new Set(clues.map((c) => nameKey(c.q))).size, clues.length);

      const game = new Game('QAPK', [{ id, ...data, selected: true }]);
      game.join('tester', 'Tester');
      game.setConnected('tester', 1);
      game.previewBoard();
      game.swapCategory(1, 0);
      game.start();
      assert.equal(game.phase, 'board');
      assert.deepEqual(game.rounds.map((board) => board.length), [6, 6]);
      const visibleCategories = game.rounds.flat().map((category) => nameKey(category.name));
      assert.equal(new Set(visibleCategories).size, 12);
      for (const [index, board] of game.rounds.entries()) {
        assert.equal(board.flatMap((category) => category.clues).filter((clue) => clue.dd).length, index + 1);
        for (const category of board) {
          assert.deepEqual(category.clues.map((clue) => clue.value),
            [200, 400, 600, 800, 1000].map((value) => value * (index + 1)));
        }
      }
      assert(data.finals.some((f) => f.q === game.finalClue.q && f.a === game.finalClue.a));
    });
  }
}

const heading = 'round\tclue_value\tdaily_double_value\tcategory\tcomments\tanswer\tquestion\tair_date';
const row = (r, v, cat, comment, clue, answer) =>
  [r, v, 0, cat, comment, clue, answer, '2025-09-08'].join('\t');
const category = (cat, value = 100, answer = 'A correct response') =>
  Array.from({length: 5}, (_, index) =>
    row(1, index === 0 ? value : (index + 1) * 100, cat, '', `${cat} clue ${index}`,
      index === 0 ? answer : 'A correct response'));

for (const [label, archive] of [['web', webArchive], ['tvOS', tvArchive]]) {
  test(`${label}: archive preserves whole slash answers while retaining explicit alternatives`, () => {
    assert.deepEqual(archive.response('AC/DC'), {a: 'AC/DC', alt: []});
    assert.deepEqual(archive.response('9 3/4'), {a: '9 3/4', alt: []});
    assert.deepEqual(archive.response('rows/rose'), {a: 'rows/rose', alt: []});
    assert.deepEqual(archive.response('mercury / quicksilver').alt, ['mercury', 'quicksilver']);
    assert.deepEqual(archive.response('(John) Cusack').alt, ['Cusack']);
  });

  test(`${label}: archive excludes unplayable columns and Finals`, () => {
    const complete = Array.from({ length: 12 }, (_, i) => category(`MISC ${i}`)).flat();
    const fixture = [
      heading, ...complete,
      ...category('BAD VALUE', 'not a number'),
      ...category('BAD RESPONSE', 100, '""'),
      row(3, 0, 'MISC', 'Requires a video', 'What is pictured?', 'A bottle'),
      row(3, 0, 'MISC', '', 'Missing a usable response', '"   "'),
      row(3, 0, 'MISC', '', 'Valid final', 'A correct response'),
    ].join('\n');
    const result = archive.parse(fixture, 42);
    assert.equal(result.length, 1);
    assert.equal(result[0].categories.length, 12);
    assert(result[0].categories.every((c) => c.clues.length === 5));
    assert.deepEqual(result[0].finals.map((f) => f.q), ['Valid final']);
    assert.deepEqual(archive.parse(fixture.replace('air_date', 'renamed_field'), 42), []);
  });
}
