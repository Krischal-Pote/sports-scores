// Run: node test.js  (checks parsing against the live API)
const assert = require('assert');
const { parseTables, parseMatches, splitScore, pinFavourites, countryFirst, chooseDay, newestSeason, addPercentage, championOf, leagueChampion, seasonOptions, seriesFormat, goalLines, ballCount, parseLive, advancedURLs, wikiURL, wikiPhotos, parseTeamStats, matchFigures, cricketLeaders, parseDetail, parsePitch, parseCricket, parseLeaders, parseNews, parseCommentary, calendarFile, favouriteMatches } = require('./popup.js');

assert.deepStrictEqual(splitScore('289 & 54/2 (15 ov, target 54)'), ['289 & 54/2', '15 ov, target 54']);
assert.deepStrictEqual(splitScore('127 & 215 (f/o)'), ['127 & 215', 'follow-on']);
assert.deepStrictEqual(splitScore('2'), ['2', '']);
assert.deepStrictEqual(splitScore(''), ['', '']);
const status = description => parseMatches([{ date: '2026-11-30', competitions: [{ competitors: [] }],
  status: { type: { state: 'in', description } } }])[0].pause;
assert.strictEqual(status('Stumps'), 'Stumps');
assert.strictEqual(status('Live'), '');
assert.strictEqual(parseMatches([{ date: '2026-12-09', competitions: [{ competitors: [] }],
  status: { session: 'Day 2  Session 2', type: { state: 'in' } } }])[0].session, 'Day 2, Session 2');
const series = (name, id) => ({ name, events: [{ competitions: [{ class: { internationalClassId: id } }] }] });
assert.deepStrictEqual(countryFirst([series('club', '0'), series('country', '1'), series('club2', '0')]).map(s => s.name),
  ['country', 'club', 'club2']);
const formats = (...cards) => seriesFormat({ events: cards.map(c => ({ competitions: [{ class: { generalClassCard: c } }] })) });
assert.strictEqual(formats('Test', 'Test'), 'Test');
assert.strictEqual(formats('ODI', 'Other OD', undefined), 'ODI');
const goal = (shortName, minute, extra) => ({ athletesInvolved: [{ shortName }], clock: { displayValue: minute }, ...extra });
assert.deepStrictEqual(goalLines([goal('A', "3'"), goal('B', "9'", { ownGoal: true }), goal('A', "80'", { penaltyKick: true })]),
  ["A 3', 80' (P)", "B (OG) 9'"]);
assert.strictEqual(ballCount('25.5/50 ov, target 185'), '155 balls, 145 left');
assert.strictEqual(ballCount('65.4 ov, target 418'), '394 balls');
assert.strictEqual(ballCount('follow-on'), '');
const who = (displayName, extra) => ({ athlete: { displayName }, ...extra });
const ball = (number, type, scoreValue, out) => ({ period: 1, playType: { description: type }, scoreValue,
  over: { number, overs: 1.3, complete: false }, dismissal: { dismissal: out, batsman: who('X') },
  team: { displayName: 'Team', abbreviation: 'T' }, batsman: who('S', { totalRuns: 3, faced: 21 }), otherBatsman: who('X', { totalRuns: 0, faced: 1 }),
  bowler: who('B', { wickets: 2, conceded: 20, overs: 8.1, balls: 49 }), otherBowler: who('C', { wickets: 0, conceded: 9, overs: 3, balls: 18 }), innings: { runs: 40, wickets: 1, target: 50, remainingRuns: 10, ballLimit: 300 } });
assert.deepStrictEqual(parseLive({ rosters: [{ roster: [{ activeName: 'striker', ...who('S') }] }] },
  [ball(1, 'six', 6), ball(2, 'wide', 1), ball(2, 'four', 4), ball(2, 'no run', 0), { ...ball(2, 'out', 0, true), dismissal: { dismissal: true, type: 'leg before wicket', batsman: who('X') } }]),
  { pause: '', session: '', people: {}, batters: [['S 🏏', 3, 21, 0, 0, '14.29']], bowlers: [['B', 8.1, 0, 20, 2, '2.45'], ['C', 3, 0, 9, 0, '3.00']], over: ['wd', '4', '0', 'LBW'], facts: [],
    team: 'Team', score: '40/1 (1.3/50 ov, target 50)', need: 'T require 10 runs' });
const side = (abbreviation, line) => ({ team: { abbreviation }, linescores: [{ period: 1, reviews: { remaining: 1, reviewsPermitted: 2 }, ...line }] });
const chase = ball(1, 'four', 4);
Object.assign(chase.innings, { runRate: 4.5, remainingBalls: 30 });
assert.deepStrictEqual(parseLive({ header: { competitions: [{ competitors: [
  side('A', { isBatting: true, partnerships: [{ runs: 9, fowType: 'end of innings', batsmen: [{ balls: '4' }, { balls: '2' }] }] }), side('B')] }] } }, [chase]).facts,
  [['CRR', '4.50'], ['RRR', '2.00'], ['Partnership', '9 (6)'], ['Reviews left', 'A 1 · B 1']]);
assert.strictEqual(parseLive({}, [chase]).score, '40/1 (1.3/50 ov, CRR 4.50, target 50)');
assert.strictEqual(ballCount('1.3/50 ov, CRR 4.50, target 50'), '9 balls, 291 left');
const gone = (name, wickets, runs) => ({ ...who(name), linescores: [{ period: 1,
  statistics: { categories: [{ stats: [{ name: 'runs', displayValue: '18' }, { name: 'ballsFaced', displayValue: '17' }] }] },
  linescores: [{ statistics: { batting: { outDetails: { shortText: 'b B', details: { innings: { wickets, runs }, over: { overs: 6.5 } } } } } }] }] });
assert.deepStrictEqual(parseLive({ rosters: [{ roster: [gone('Late', 3, 34), gone('Early', 1, 2)] }] }, [ball(1, 'four', 4)]).facts,
  [['Last bat', 'Late 18 (17b) · b B'], ['FOW', '34/3 (6.5 ov)']]);
const noted = text => parseLive({ notes: [{ text }] }, [chase]).pause;
assert.strictEqual(noted('Drinks: Team - 40/1 in 1.3 overs (X 3)'), 'Drinks');
assert.strictEqual(noted('Drinks: Team - 40/1 in 1.0 overs (X 3)'), '');
assert.deepStrictEqual(parseLive({}, []), { batters: [], bowlers: [], over: [] });
const said = parseCommentary([ball(1, 'four', 4), { ...ball(2, 'wide', 1), preText: '<b>Hi</b>', text: 'wide one' }]);
assert.deepStrictEqual(said.map(b => [b.ball, b.text]), [['wd', 'Hi wide one'], ['4', '']]);
const days = ['20261128', '20261129', '20261205'];
assert.strictEqual(chooseDay(days, undefined, '20261130'), '20261129');
assert.strictEqual(chooseDay(days, '20261205', '20261130'), '20261205');
assert.strictEqual(chooseDay(days, undefined, '20261101'), '20261128');
assert.strictEqual(chooseDay([], undefined, '20261130'), undefined);
const game = name => ({ teams: [{ name }] });
assert.deepStrictEqual(pinFavourites([game('a'), game('b'), game('c')], ['c']), [game('c'), game('a'), game('b')]);

const match = (date, state, name) => ({ id: '1', date, state, teams: [{ name, abbr: 'A' }, { name: 'b, c', abbr: 'B' }] });
const now = Date.parse('2026-12-01T00:00:00Z');
const dated = [match('2026-11-01', 'post', 'a'), match('2026-11-28', 'post', 'a'), match('2026-12-05', 'pre', 'z'), match('2026-11-01', 'in', 'a')];
assert.deepStrictEqual(favouriteMatches(dated, ['a'], now), [dated[1], dated[3]]);
const ics = calendarFile(match('2026-12-05T14:00Z', 'pre', 'a'), 'soccer');
assert(ics.includes('DTSTART:20261205T140000Z\r\n') && ics.includes('SUMMARY:a v b\\, c\r\n'), ics);

const wiki = { query: { normalized: [{ from: 'a b', to: 'A b' }], redirects: [{ from: 'A b', to: 'A B' }], pages: {
  1: { title: 'A B', description: 'English footballer', thumbnail: { source: 'u' } },
  2: { title: 'C', description: 'American singer', thumbnail: { source: 'v' } } } } };
assert.deepStrictEqual(wikiPhotos(wiki, ['a b', 'C', 'D'], 'soccer'), { 'a b': 'u', C: '', D: '' });
assert(wikiURL(['A', 'B']).includes('titles=A%7CB'));

const get = async path => (await fetch('https://site.api.espn.com/apis' + path)).json();

(async () => {
  const [table] = parseTables(await get('/v2/sports/soccer/eng.1/standings'), 'soccer');
  assert.strictEqual(table.rows.length, 20);
  assert.strictEqual(String(table.rows[0][0]), '1');
  assert(!table.rows[0].includes('-'), 'missing football stat');

  const matches = parseMatches((await get('/site/v2/sports/soccer/eng.1/scoreboard?limit=200&dates=202611')).events);
  assert(matches.some(m => m.state === 'post' && m.teams.every(t => t.score !== '')), 'no final scores');

  assert(matches.some(m => m.teams.some(t => t.reds)), 'no red cards');

  assert(matches.some(m => m.teams.some(t => t.goals.length)), 'no goal scorers');

  const panel = (await get('/site/v2/sports/cricket/scorepanel')).scores;
  assert(parseMatches(panel[0].events).length > 0, 'no cricket matches');
  let cricketTables = 0;
  for (const series of panel) {
    const tables = parseTables(await get(`/v2/sports/cricket/${series.leagues[0].id}/standings`), 'cricket');
    if (!tables.length) continue; // bilateral tours have no points table
    assert(['M', 'W', 'L', 'Pts'].every(c => tables[0].head.includes(c)), 'missing cricket column in ' + series.leagues[0].name);
    cricketTables++;
  }
  const years = { season: { year: 2027 }, seasons: [{ year: 2026 }, { year: 2025 }] };
  assert.deepStrictEqual(await newestSeason(years, async y => (y <= 2026 ? [y] : [])), [2026]);
  assert.deepStrictEqual(await newestSeason(years, async y => [y]), [2027]);

  for (const [id, teams] of [['8048', 10], ['23081', 8]]) {
    const standings = await get(`/v2/sports/cricket/${id}/standings`);
    const [league] = await newestSeason(standings, async year =>
      parseTables(await get(`/v2/sports/cricket/${id}/standings?season=${year}&seasontype=1`), 'cricket'));
    assert.strictEqual(league.rows.length, teams);
    assert(Object.values(league.teams).every(t => t.logo), 'missing logo in ' + id);
    const games = await newestSeason(standings, async year =>
      parseMatches((await get(`/site/v2/sports/cricket/${id}/scoreboard?season=${year}`)).events || []));
    assert(games.length > 30, 'no season matches in ' + id);
  }
  const wtc = await newestSeason(await get('/v2/sports/cricket/19430/standings'), async year =>
    parseTables(await get(`/v2/sports/cricket/19430/standings?season=${year}&seasontype=1`), 'cricket'));
  const ranked = addPercentage(wtc[0]).rows;
  assert.strictEqual(ranked.length, 9);
  assert(ranked.every((row, i) => row[0] === String(i + 1) && row.at(-1) >= 0 && row.at(-1) <= 100), 'bad WTC rank or PCT');
  const sample = { head: ['#', 'Team', 'M', 'Pts'], rows: [['1', 'a', '4', '24'], ['2', 'b', '2', '24']] };
  assert.deepStrictEqual(addPercentage(sample).rows, [['1', 'b', '2', '24', '100.0'], ['2', 'a', '4', '24', '50.0']]);

  const npl = parseTables(await get('/v2/sports/cricket/23081/standings?season=2026&seasontype=1'), 'cricket')[0];
  for (const name of Object.keys(npl.teams)) {
    assert(require('fs').existsSync(`${__dirname}/icons/teams/${name.toLowerCase().replaceAll(' ', '-')}.png`), 'no logo file for ' + name);
  }

  const season = async id => parseMatches((await get(`/site/v2/sports/cricket/${id}/scoreboard?season=2026`)).events);
  assert.strictEqual(championOf(await season('8048')), 'Royal Challengers Bengaluru');
  assert.strictEqual(championOf(await season('23081')), 'Sudur Paschim Royals');
  const worldCup = parseMatches((await get('/site/v2/sports/soccer/fifa.world/scoreboard?limit=200&dates=202607')).events);
  assert.strictEqual(championOf(worldCup), 'Spain');
  const done = [{ head: ['#', 'Team', 'P'], rows: [['1', 'a', '2'], ['2', 'b', '2']] }];
  assert.strictEqual(leagueChampion(done), 'a');
  assert.strictEqual(leagueChampion([table]), undefined);

  assert.deepStrictEqual(seasonOptions({ seasons: [{ year: 2027 }, { year: 2025, displayName: '2025-26 English Premier League' }] }, 2026),
    [['2025', '2025-26']]);
  const past = parseTables(await get('/v2/sports/soccer/eng.1/standings?season=2025&seasontype=1'), 'soccer');
  assert.strictEqual(leagueChampion(past), 'Arsenal');
  const ipl2025 = parseTables(await get('/v2/sports/cricket/8048/standings?season=2025&seasontype=1'), 'cricket');
  assert.strictEqual(ipl2025[0].rows.length, 10);

  const last = matches.find(m => m.state === 'post');
  const pitch = parsePitch(await get('/site/v2/sports/soccer/eng.1/summary?event=401878753'));
  assert.deepStrictEqual(pitch[0].lines.map(l => l.length), [1, 4, 2, 3, 1]);
  assert.deepStrictEqual(pitch[0].lines[1].map(p => p.position), ['LB', 'CD-L', 'CD-R', 'RB']);
  assert(parseDetail(await get(`/site/v2/sports/soccer/eng.1/summary?event=${last.id}`)).length, 'no football events');
  const summary = await get('/site/v2/sports/soccer/eng.1/summary?event=401878753');
  const advanced = await Promise.all(advancedURLs(summary, 'eng.1', '401878753').map(async url => (await fetch(url)).json()));
  const team = Object.fromEntries(parseTeamStats(summary, advanced).map(r => [r.label, [r.home, r.away]]));
  assert.deepStrictEqual(team.Goals, [2, 2]);
  assert.strictEqual(team['Expected goals (xG)'][0], 1.93);
  assert.deepStrictEqual(team['Possession %'], [55.8, 44.2]);
  assert(!parseTeamStats(summary).some(r => /xG/.test(r.label)), 'xG shown without data');
  assert.deepStrictEqual(cricketLeaders([['a', 'X', 10, 0], ['b', 'Y', 30, 0], ['a', 'X', 25, 0], ['b', 'Y', 0, 2]])
    .map(t => t.rows), [[[1, 'a', 'X', 35], [2, 'b', 'Y', 30]], [[1, 'b', 'Y', 2]]]);
  const figures = matchFigures(parseCricket(await get('/site/v2/sports/cricket/8048/summary?event=1535465')));
  assert(figures.length > 20 && figures.every(f => f[0] && f[1]), 'bad match figures');
  const [events] = parseDetail(summary);
  assert(events.rows.some(r => r[1] === 'Erling Haaland\n👟 Josko Gvardiol' && r[2] === '⚽ Goal'), 'no assist on goal');
  assert(events.rows.some(r => r[2] === '🟨 Yellow Card' && !r[1].includes('👟')), 'bad card row');
  const t20 = parseCricket(await get('/site/v2/sports/cricket/8048/summary?event=1535465'));
  assert.strictEqual(t20.innings.length, 2);
  assert(t20.innings[0].batting.every(p => /cricinfo\.com\/cricketers\/[a-z0-9-]+-\d+$/.test(p.link)), 'no profile link');
  assert(t20.lineups.length === 2 && t20.lineups.every(l => l.players.length >= 11), 'no playing XI');
  assert(t20.lineups.every(l => l.players.some(p => p.captain) && !l.players.some(p => p.name.endsWith('(c)'))), 'captain not flagged');
  assert(t20.lineups.every(l => l.players.every(p => p.role)), 'player without role');
  assert(t20.innings.every(i => i.batting.length > 1 && i.bowling.length > 1 && i.fall.length), 'thin scorecard');
  const test = parseCricket(await get('/site/v2/sports/cricket/24469/summary?event=1539443'));
  assert.deepStrictEqual(test.innings.map(i => i.score), ['356', '246', '307/5d', '150/1']);
  assert.strictEqual(test.innings[3].batting[1].runs, '62');
  assert(test.awards.some(a => a.name === 'Rachin Ravindra'), 'no player of the match');
  const leaders = parseLeaders(await get('/site/v2/sports/soccer/eng.1/statistics'));
  assert(leaders.length && leaders[0].rows.length === 10 && leaders[0].rows.every(r => r[1]), 'no scorers');

  assert.deepStrictEqual(parseNews({ articles: [{ headline: 'x', links: { web: { href: 'javascript:1' } } }] }), []);
  for (const path of ['soccer/eng.1', 'cricket/23081']) {
    assert(parseNews(await get(`/site/v2/sports/${path}/news?limit=5`)).length, 'no news for ' + path);
  }

  console.log(`OK: ${matches.length} football matches, ${cricketTables} cricket tables`);
})().catch(err => { console.error(err); process.exit(1); });
