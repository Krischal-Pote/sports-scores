// Run: node test.js  (checks parsing against the live API)
const assert = require('assert');
const { parseTables, parseMatches, splitScore, pinFavourites, countryFirst, chooseDay } = require('./popup.js');

assert.deepStrictEqual(splitScore('289 & 54/2 (15 ov, target 54)'), ['289 & 54/2', '15 ov, target 54']);
assert.deepStrictEqual(splitScore('127 & 215 (f/o)'), ['127 & 215', 'follow-on']);
assert.deepStrictEqual(splitScore('2'), ['2', '']);
assert.deepStrictEqual(splitScore(''), ['', '']);
const status = description => parseMatches([{ date: '2026-11-30', competitions: [{ competitors: [] }],
  status: { type: { state: 'in', description } } }])[0].pause;
assert.strictEqual(status('Stumps'), 'Stumps');
assert.strictEqual(status('Live'), '');
const series = (name, id) => ({ name, events: [{ competitions: [{ class: { internationalClassId: id } }] }] });
assert.deepStrictEqual(countryFirst([series('club', '0'), series('country', '1'), series('club2', '0')]).map(s => s.name),
  ['country', 'club', 'club2']);
const days = ['20261128', '20261129', '20261205'];
assert.strictEqual(chooseDay(days, undefined, '20261130'), '20261129');
assert.strictEqual(chooseDay(days, '20261205', '20261130'), '20261205');
assert.strictEqual(chooseDay(days, undefined, '20261101'), '20261128');
assert.strictEqual(chooseDay([], undefined, '20261130'), undefined);
const game = name => ({ teams: [{ name }] });
assert.deepStrictEqual(pinFavourites([game('a'), game('b'), game('c')], ['c']), [game('c'), game('a'), game('b')]);

const get = async path => (await fetch('https://site.api.espn.com/apis' + path)).json();

(async () => {
  const [table] = parseTables(await get('/v2/sports/soccer/eng.1/standings'), 'soccer');
  assert.strictEqual(table.rows.length, 20);
  assert.strictEqual(String(table.rows[0][0]), '1');
  assert(!table.rows[0].includes('-'), 'missing football stat');

  const matches = parseMatches((await get('/site/v2/sports/soccer/eng.1/scoreboard?limit=200&dates=202611')).events);
  assert(matches.some(m => m.state === 'post' && m.teams.every(t => t.score !== '')), 'no final scores');

  const panel = (await get('/site/v2/sports/cricket/scorepanel')).scores;
  assert(parseMatches(panel[0].events).length > 0, 'no cricket matches');
  let cricketTables = 0;
  for (const series of panel) {
    const tables = parseTables(await get(`/v2/sports/cricket/${series.leagues[0].id}/standings`), 'cricket');
    if (!tables.length) continue; // bilateral tours have no points table
    assert(['M', 'W', 'L', 'Pts'].every(c => tables[0].head.includes(c)), 'missing cricket column in ' + series.leagues[0].name);
    cricketTables++;
  }
  console.log(`OK: ${matches.length} football matches, ${cricketTables} cricket tables`);
})().catch(err => { console.error(err); process.exit(1); });
