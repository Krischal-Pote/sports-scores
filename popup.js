const API = 'https://site.api.espn.com/apis';

const FOOTBALL = {
  'eng.1': 'England - Premier League', 'esp.1': 'Spain - La Liga', 'ita.1': 'Italy - Serie A',
  'ger.1': 'Germany - Bundesliga', 'fra.1': 'France - Ligue 1', 'uefa.champions': 'Champions League',
  'uefa.europa': 'Europa League', 'fifa.world': 'FIFA World Cup', 'ned.1': 'Netherlands - Eredivisie',
  'por.1': 'Portugal - Primeira Liga', 'usa.1': 'USA - MLS', 'bra.1': 'Brazil - Serie A',
  'arg.1': 'Argentina - Liga', 'ksa.1': 'Saudi Pro League', 'ind.1': 'India - Super League',
  'jpn.1': 'Japan - J League',
  'eng.w.1': 'England - Women’s Super League', 'usa.nwsl': 'USA - NWSL (Women)', 'esp.w.1': 'Spain - Liga F (Women)',
  'uefa.wchampions': 'Women’s Champions League',
};

const WTC = '19430';
const CRICKET_LEAGUES = { [WTC]: 'ICC World Test Championship', 8048: 'Indian Premier League', 23081: 'Nepal Premier League' };

const OTHER_NATIONS = ['Afghanistan', 'Canada', 'Ireland', 'Namibia', 'Nepal', 'Netherlands', 'Oman', 'Scotland',
  'United Arab Emirates', 'United States of America', 'Zimbabwe'];
const NATION_CODES = { Nepal: 'np', Afghanistan: 'af', Canada: 'ca', Ireland: 'ie', Namibia: 'na', Netherlands: 'nl', Oman: 'om',
  Scotland: 'gb-sct', 'United Arab Emirates': 'ae', 'United States of America': 'us', Zimbabwe: 'zw' };
const teamName = team => team.displayName.replace(/ \(NPL\)$/, '');
const teamAbbr = team => team.abbreviation || team.displayName.slice(0, 3).toUpperCase();

async function newestSeason(standings, load) {
  const years = [standings.season?.year, ...(standings.seasons || []).map(s => s.year)].filter(Boolean);
  let result = [];
  for (const year of [...new Set(years)].sort((a, b) => b - a).slice(0, 3)) {
    result = await load(year).catch(error => {
      if (error.message !== 'HTTP 404') throw error;
      return [];
    });
    if (result.length) break;
  }
  return result;
}

const championOf = matches => matches.flatMap(m => m.teams).find(t => t.champion)?.name;

function leagueChampion(tables) {
  if (tables.length !== 1) return;
  const [{ head, rows }] = tables;
  const played = head.indexOf('P');
  return played > 0 && rows.every(row => Number(row[played]) === 2 * (rows.length - 1)) ? rows[0][1] : undefined;
}

function seasonOptions(standings, latest) {
  return (standings.seasons || []).filter(s => s.year <= latest)
    .map(s => [String(s.year), s.displayName?.match(/^\d{4}(-\d{2})?/)?.[0] || String(s.year)]);
}

function addPercentage(table) {
  const column = label => table.head.indexOf(label);
  return {
    ...table,
    head: [...table.head, 'PCT'],
    rows: table.rows
      .map(row => [...row, (row[column('Pts')] / (row[column('M')] * 12) * 100 || 0).toFixed(1)])
      .sort((a, b) => b.at(-1) - a.at(-1))
      .map((row, i) => [String(i + 1), ...row.slice(1)]),
  };
}

const COLUMNS = {
  soccer: { P: 'gamesPlayed', W: 'wins', D: 'ties', L: 'losses', GD: 'pointDifferential', Pts: 'points' },
  cricket: { M: 'matchesPlayed', W: 'matchesWon', L: 'matchesLost', D: 'matchesDraw', NRR: 'netrr', Pts: 'matchPoints' },
};

function parseTables(data, sport) {
  return (data.children || []).filter(g => g.standings?.entries?.length).map(group => {
    const columns = Object.entries(COLUMNS[sport]).filter(([, key]) =>
      group.standings.entries.some(entry => entry.stats.some(s => s.name === key)));
    return {
      name: group.name,
      head: ['#', 'Team', ...columns.map(([label]) => label)],
      teams: Object.fromEntries(group.standings.entries.map(({ team }) =>
        [teamName(team), { abbr: teamAbbr(team), logo: team.logos?.[0]?.href || '' }])),
      rows: group.standings.entries
        .map(entry => {
          const stat = Object.fromEntries(entry.stats.map(s => [s.name, s.displayValue]));
          return [stat.rank ?? '', teamName(entry.team), ...columns.map(([, key]) => stat[key] ?? '-')];
        })
        .sort((a, b) => a[0] - b[0]),
    };
  });
}

function goalLines(details) {
  const scorers = new Map();
  for (const d of details) {
    const name = `${d.athletesInvolved?.[0]?.shortName || 'Goal'}${d.ownGoal ? ' (OG)' : ''}`;
    const minute = `${d.clock?.displayValue || ''}${d.penaltyKick ? ' (P)' : ''}`;
    scorers.set(name, [...scorers.get(name) || [], minute]);
  }
  return [...scorers].map(([name, minutes]) => `${name} ${minutes.join(', ')}`);
}

function ballCount(note) {
  const [, overs, balls = 0, limit] = note.match(/^(\d+)(?:\.(\d))?(?:\/(\d+))? ov/) || [];
  if (overs === undefined) return '';
  const bowled = overs * 6 + Number(balls);
  return limit ? `${bowled} balls, ${limit * 6 - bowled} left` : `${bowled} balls`;
}

const sessionLabel = status => status?.type?.state === 'in' ? (status.session || '').trim().replace(/\s+Session/, ', Session') : '';

function parseMatches(events) {
  const matches = events.map(event => {
    const comp = event.competitions[0];
    const state = event.status.type.state;
    const pause = state === 'in' &&
      /stumps|drinks|lunch|tea|dinner|innings break|rain|bad light/i.exec(event.status.type.description || '') ?
      event.status.type.description : '';
    const final = state === 'post' && (comp.description === 'Final' || event.season?.slug === 'final');
    return {
      id: event.id,
      date: event.date,
      state,
      pause,
      title: comp.description || '',
      city: comp.venue?.address?.city || '',
      session: sessionLabel(event.status),
      status: event.status.summary || comp.status?.summary || event.status.type.shortDetail || '',
      teams: comp.competitors.map(c => ({
        name: teamName(c.team),
        abbr: teamAbbr(c.team),
        logo: c.team.logo || '',
        country: c.team.countryCode || '',
        score: state === 'pre' ? '' : c.score ?? '',
        winner: String(c.winner) === 'true',
        champion: final && String(c.winner) === 'true',
        goals: goalLines((comp.details || []).filter(d => d.scoringPlay && !d.shootout && d.team?.id === c.team.id)),
        reds: (comp.details || []).filter(d => d.redCard && d.team?.id === c.team.id).length,
      })),
    };
  });
  return parseOrder(matches);
}

// Started matches newest first, then upcoming soonest first.
function parseOrder(matches) {
  const upcoming = m => m.state === 'pre';
  return matches.sort((a, b) => upcoming(a) - upcoming(b) ||
    (upcoming(a) ? 1 : -1) * (new Date(a.date) - new Date(b.date)));
}

function splitScore(score) {
  const [, main, note = ''] = String(score).match(/^(.*?)(?:\s*\((.*)\))?$/);
  return [main, note === 'f/o' ? 'follow-on' : note];
}

const isCountry = s => s.events.some(e => Number(e.competitions[0].class?.internationalClassId) > 0);

// "Other OD" is skipped: ESPN uses it for some T20 games too.
const seriesFormat = s => [...new Set(s.events.map(e => e.competitions[0].class?.generalClassCard)
  .filter(f => f && !f.startsWith('Other')))].join(', ');

function countryFirst(series) {
  return [...series].sort((a, b) => isCountry(b) - isCountry(a));
}

function chooseDay(days, picked, today) {
  return days.includes(picked) ? picked : days.findLast(d => d <= today) || days[0];
}

function pinFavourites(matches, favourites) {
  const isFav = m => m.teams.some(t => favourites.includes(t.name));
  return [...matches].sort((a, b) => isFav(b) - isFav(a));
}

// Lines from goalkeeper to forwards, each ordered left to right.
function formationLines(players, formation) {
  const depth = p => p === 'G' ? 0 : /^(CD|SW)/.test(p) ? 1 : /^(LB|RB|LWB|RWB)/.test(p) ? 2 : /^DM/.test(p) ? 3 :
    /^AM/.test(p) ? 5 : /^(F|CF|ST|LF|RF)(-|$)/.test(p) ? 6 : 4;
  const side = p => (/^L/.test(p) ? -2 : /^R/.test(p) ? 2 : 0) + (/-L$/.test(p) ? -1 : /-R$/.test(p) ? 1 : 0);
  const sorted = [...players].sort((a, b) => depth(a.position) - depth(b.position));
  return [1, ...formation.split('-').map(Number)]
    .map(size => sorted.splice(0, size).sort((a, b) => side(a.position) - side(b.position)));
}

function parsePitch(data) {
  const teams = (data.rosters || []).map(r => {
    const players = (r.roster || []).filter(p => p.starter).map(p => {
      const stat = Object.fromEntries((p.stats || []).map(s => [s.name, s.value]));
      return {
        number: p.jersey || '', name: p.athlete.shortName || p.athlete.displayName, fullName: p.athlete.displayName, position: p.position?.abbreviation || '',
        goals: stat.totalGoals || 0, ownGoals: stat.ownGoals || 0, assists: stat.goalAssists || 0,
        yellow: stat.yellowCards > 0, red: stat.redCards > 0, off: Boolean(p.subbedOut),
      };
    });
    const complete = players.length === 11 && r.formation;
    return complete && {
      name: r.team.displayName, color: r.uniform?.color || '888888', formation: r.formation,
      lines: formationLines(players, r.formation),
    };
  });
  return teams.length === 2 && teams.every(Boolean) ? teams : undefined;
}

function parseDetail(data) {
  const abbr = Object.fromEntries((data.rosters || []).map(r => [r.team.displayName, r.team.abbreviation]));
  const events = (data.keyEvents || []).filter(e => e.scoringPlay || /card/.test(e.type.type))
    .map(e => {
      const [player, helper] = (e.participants || []).map(p => p.athlete.displayName);
      // The second participant of a goal from open play is the assist.
      const assist = e.scoringPlay && !/own|penalty/i.test(e.type.text) && helper;
      const icon = e.scoringPlay ? '⚽' : /red/.test(e.type.type) ? '🟥' : '🟨';
      return [e.clock?.displayValue || '', `${player || e.shortText || ''}${assist ? `\n👟 ${assist}` : ''}`,
        `${icon} ${e.type.text}`, abbr[e.team?.displayName] || e.team?.displayName || ''];
    });
  const lineups = parsePitch(data) ? [] : (data.rosters || []).map(r => ({
    name: `${r.team.displayName} lineup ${r.formation || ''}`,
    head: ['#', 'Player'],
    rows: (r.roster || []).filter(p => p.starter).map(p => [p.jersey || '', p.athlete.displayName]),
  }));
  return [{ name: 'Goals and cards', head: ['Min', 'Player', 'Event', 'Team'], rows: events }, ...lineups]
    .filter(t => t.rows.length);
}

const plainText = text => String(text || '').replace(/<[^>]*>/g, '').replaceAll('&dagger;', '†').replaceAll('&amp;', '&').trim();
const statsOf = entry => Object.fromEntries((entry?.statistics?.categories?.[0]?.stats || []).map(s => [s.name, s.displayValue]));
const ordinal = n => `${n}${['st', 'nd', 'rd'][n - 1] || 'th'}`;

const EXTRAS = { wide: 'wd', 'no ball': 'nb', bye: 'b', 'leg bye': 'lb' };

// Wickets are upper case, extras lower case, so 'B' is bowled and 'b' is a bye.
const OUTS = { bowled: 'B', caught: 'C', 'leg before wicket': 'LBW', 'run out': 'RO', stumped: 'ST' };

function ballLabel(play) {
  if (play.dismissal?.dismissal) return OUTS[play.dismissal.type] || 'W';
  const extra = EXTRAS[play.playType?.description];
  return extra ? `${play.scoreValue > 1 ? play.scoreValue : ''}${extra}` : String(play.scoreValue);
}

const rate = (runs, balls, per) => balls ? (runs * per / balls).toFixed(2) : '0.00';

const profile = a => a?.id
  ? `https://www.cricinfo.com/cricketers/${a.displayName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${a.id}` : '';

// Who is batting and bowling now, and the balls of the latest over.
// ESPN's feeds update at different speeds, so every figure comes from the latest ball; rosters only say who has strike.
function parseLive(data, plays) {
  const last = plays.at(-1);
  if (!last) return { batters: [], bowlers: [], over: [] };
  const striker = (data.rosters || []).flatMap(r => r.roster || []).find(p => p.activeName === 'striker')?.athlete.displayName;
  const out = last.dismissal?.dismissal && last.dismissal.batsman?.athlete.displayName;
  const { runs, wickets: down, target, remainingRuns, remainingBalls, ballLimit, runRate } = last.innings;
  const lines = (data.header?.competitions?.[0]?.competitors || []).flatMap(c =>
    (c.linescores || []).filter(l => l.period === last.period).map(line => ({ team: c.team.abbreviation, line })));
  // The unfinished stand is the last one; right after a wicket there is none yet.
  const stand = lines.find(l => l.line.isBatting)?.line.partnerships?.at(-1);
  const afterWicket = plays.slice(plays.findLastIndex(p => p.dismissal?.dismissal) + 1);
  const standBalls = afterWicket.filter(p => !['wide', 'no ball'].includes(p.playType?.description)).length;
  const facts = [
    ...runRate !== undefined ? [['CRR', Number(runRate).toFixed(2)]] : [],
    ...target && remainingRuns > 0 && remainingBalls > 0 ? [['RRR', (remainingRuns * 6 / remainingBalls).toFixed(2)]] : [],
    ...stand && stand.fowType !== 'out'
      ? [['Partnership', `${stand.runs} (${standBalls})`]] : [],
  ];
  const reviews = lines.filter(l => l.line.reviews?.reviewsPermitted).map(l => `${l.team} ${l.line.reviews.remaining}`);
  if (reviews.length) facts.push(['Reviews left', reviews.join(' · ')]);
  const fallen = (data.rosters || []).flatMap(r => r.roster || []).flatMap(p => {
    const line = p.linescores?.find(l => l.period === last.period && l.statistics?.categories);
    const out = line?.linescores?.[0]?.statistics?.batting?.outDetails;
    return out?.details?.innings ? [{ name: p.athlete.displayName, stat: statsOf(line), out }] : [];
  }).sort((a, b) => a.out.details.innings.wickets - b.out.details.innings.wickets).at(-1);
  if (fallen) {
    const { name, stat, out: { shortText, details: { innings, over } } } = fallen;
    facts.push(['Last bat', `${name} ${stat.runs} (${stat.ballsFaced}b) · ${plainText(shortText)}`],
      ['FOW', `${innings.runs}/${innings.wickets} (${over?.overs} ov)`]);
  }
  const bowled = last.over.complete ? last.over.number : last.over.overs;
  const note = [`${bowled}${ballLimit ? `/${ballLimit / 6}` : ''} ov`, ...runRate !== undefined ? [`CRR ${Number(runRate).toFixed(2)}`] : [],
    ...target ? [`target ${target}`] : []].join(', ');
  const roster = (data.rosters || []).flatMap(r => r.roster || []);
  const people = Object.fromEntries([last.batsman, last.otherBatsman, last.bowler, last.otherBowler]
    .filter(p => p?.athlete?.id)
    .map(({ athlete }) => [`${athlete.displayName}${athlete.displayName === striker ? ' 🏏' : ''}`, {
      name: athlete.displayName, link: profile(athlete),
      photo: roster.find(r => r.athlete.id === athlete.id)?.athlete.headshot?.href || '',
    }]));
  const drinks = (data.notes || []).some(n => {
    const [, team, at] = n.text?.match(/^Drinks: (.+?) - .* in ([\d.]+) overs/) || [];
    return team === last.team.displayName && Number(at) === Number(bowled);
  });
  return {
    pause: drinks ? 'Drinks' : '',
    session: sessionLabel(data.header?.competitions?.[0]?.status),
    people,
    batters: [last.batsman, last.otherBatsman].filter(b => b?.athlete && b.athlete.displayName !== out)
      .map(b => [`${b.athlete.displayName}${b.athlete.displayName === striker ? ' 🏏' : ''}`, b.totalRuns, b.faced, b.fours || 0, b.sixes || 0, rate(b.totalRuns, b.faced, 100)]),
    bowlers: [last.bowler, last.otherBowler].filter(b => b?.athlete?.displayName)
      .map(b => [b.athlete.displayName, b.overs, b.maidens || 0, b.conceded, b.wickets, rate(b.conceded, b.balls, 6)]),
    over: plays.filter(p => p.period === last.period && p.over.number === last.over.number).map(ballLabel),
    facts,
    team: last.team.displayName,
    score: `${runs}/${down} (${note})`,
    need: target && remainingRuns > 0 ? `${last.team.abbreviation} require ${remainingRuns} runs` : '',
  };
}

function parseCommentary(plays) {
  return plays.map(p => ({
    innings: p.periodText || '', over: p.over?.overs ?? '', ball: ballLabel(p), title: p.shortText || '',
    text: [p.preText, p.text, p.postText].map(plainText).filter(Boolean).join(' '),
  })).reverse();
}

function parseCricket(data) {
  const competition = data.header?.competitions?.[0];
  const competitors = competition?.competitors || [];
  const person = a => ({ name: a.displayName, photo: a.headshot?.href || '', link: profile(a) });
  const players = teamId => (data.rosters || []).find(r => r.team.id === teamId)?.roster || [];
  const innings = competitors.flatMap(c => (c.linescores || []).filter(l => l.isBatting).map(total => ({ c, total })))
    .sort((a, b) => a.total.period - b.total.period)
    .map(({ c, total }, i, all) => {
      const entries = teamId => players(teamId).flatMap(p => {
        const line = p.linescores?.find(l => l.period === total.period && l.statistics?.categories);
        return line ? [{ ...person(p.athlete), captain: p.captain, line, stat: statsOf(line) }] : [];
      });
      const squad = entries(c.team.id);
      const out = b => b.line.linescores?.[0]?.statistics?.batting?.outDetails;
      const batting = squad.filter(b => b.stat.batted === '1').sort((a, b) => a.stat.battingPosition - b.stat.battingPosition)
        .map(b => ({
          name: b.name, photo: b.photo, link: b.link, how: plainText(out(b)?.shortText) || 'not out',
          runs: b.stat.runs, balls: b.stat.ballsFaced, fours: b.stat.fours, sixes: b.stat.sixes, rate: b.stat.strikeRate,
        }));
      const bowling = competitors.filter(o => o !== c).flatMap(o => entries(o.team.id))
        .filter(b => Number(b.stat.overs) > 0).sort((a, b) => a.stat.bowlingPosition - b.stat.bowlingPosition)
        .map(b => ({
          name: b.name, photo: b.photo, link: b.link, overs: b.stat.overs, maidens: b.stat.maidens, runs: b.stat.conceded,
          wickets: b.stat.wickets, economy: Number(b.stat.economyRate).toFixed(2),
        }));
      const extra = statsOf(total);
      const fall = squad.flatMap(b => {
        const at = out(b)?.details?.innings;
        return at ? [{ ...at, name: b.name, over: out(b).details.over?.overs }] : [];
      }).sort((a, b) => a.wickets - b.wickets).map(f => `${f.runs}/${f.wickets} (${f.name}, ${f.over} ov)`);
      return {
        team: c.team.displayName || c.team.name, abbr: c.team.abbreviation || '',
        fieldingAbbr: competitors.find(o => o !== c)?.team.abbreviation || '',
        number: all.slice(0, i + 1).filter(x => x.c === c).length,
        score: splitScore(total.score || `${total.runs}/${total.wickets}`)[0],
        total: `${total.runs} (${total.wickets} wkts, ${total.overs} ov)`,
        extras: `${extra.extras || 0} (b ${extra.byes || 0}, lb ${extra.legbyes || 0}, w ${extra.wides || 0}, nb ${extra.noballs || 0})`,
        yetToBat: squad.filter(b => b.stat.batted === '0').map(b => b.captain ? `${b.name} (c)` : b.name),
        batting, bowling, fall,
      };
    })
    .filter(i => i.batting.length);
  const awards = (competition?.status?.featuredAthletes || []).filter(f => /^playerOfThe/.test(f.name) && f.athlete)
    .map(f => ({ ...person(f.athlete), title: f.displayName, team: f.team?.name || '' }));
  const lineups = competitors.map(c => ({
    team: c.team.displayName || c.team.name,
    players: players(c.team.id).filter(p => p.starter).map(p => ({
      ...person(p.athlete),
      captain: !!p.captain,
      role: [p.position, p.athlete.position].map(x => x?.name).find(n => n && n !== 'Unknown') || '',
    })),
  })).filter(l => l.players.length);
  return { innings, awards, lineups };
}

function parseTeamStats(data, advanced = []) {
  const teams = [...(data.boxscore?.teams || [])].sort((a, b) => (b.homeAway === 'home') - (a.homeAway === 'home'));
  if (teams.length !== 2) return [];
  const competitors = data.header?.competitions?.[0]?.competitors || [];
  const stats = teams.map((t, i) => {
    const s = Object.fromEntries([
      ...(t.statistics || []).map(s => [s.name, Number(s.displayValue)]),
      ...(advanced[i]?.splits?.categories || []).flatMap(c => c.stats.map(s => [s.name, Number(s.value)])),
    ]);
    const score = competitors.find(c => c.team?.id === t.team?.id)?.score;
    if (score !== undefined) s.goals = Number(score);
    if (s.totalPasses) s.passAccuracy = Math.round(s.accuratePasses / s.totalPasses * 100);
    if (s.totalShots) s.conversion = Math.round(s.goals / s.totalShots * 100);
    return s;
  });
  const tracked = stats.some(s => s.expectedGoals > 0);
  return [['goals', 'Goals'], ['expectedGoals', 'Expected goals (xG)', true], ['expectedGoalsOnTarget', 'xG on target', true],
    ['expectedAssists', 'Expected assists (xA)', true], ['bigChanceCreated', 'Big chances', true],
    ['bigChanceMissed', 'Big chances missed', true], ['goalsPrevented', 'Goals prevented', true],
    ['possessionPct', 'Possession %'], ['totalShots', 'Shots'], ['shotsOnTarget', 'Shots on target'],
    ['conversion', 'Shot conversion %'], ['wonCorners', 'Corners'], ['totalPasses', 'Passes'],
    ['passAccuracy', 'Pass accuracy %'], ['effectiveTackles', 'Tackles won'], ['interceptions', 'Interceptions'],
    ['foulsCommitted', 'Fouls'], ['offsides', 'Offsides'], ['saves', 'Saves'], ['yellowCards', 'Yellow cards'],
    ['redCards', 'Red cards']]
    .filter(([key, , needsTracking]) => (!needsTracking || tracked) && stats.every(s => Number.isFinite(s[key])))
    .map(([key, label]) => ({ label, home: Math.round(stats[0][key] * 100) / 100, away: Math.round(stats[1][key] * 100) / 100 }));
}

const advancedURLs = (data, league, event) => [...(data.boxscore?.teams || [])]
  .sort((a, b) => (b.homeAway === 'home') - (a.homeAway === 'home'))
  .map(t => `https://sports.core.api.espn.com/v2/sports/soccer/leagues/${league}/events/${event}/competitions/${event}/competitors/${t.team.id}/statistics`);

function matchFigures({ innings }) {
  return innings.flatMap(i => [
    ...i.batting.map(p => [p.name, i.abbr, Number(p.runs) || 0, 0]),
    ...i.bowling.map(p => [p.name, i.fieldingAbbr, 0, Number(p.wickets) || 0]),
  ]);
}

function cricketLeaders(figures) {
  const players = new Map();
  for (const [name, team, runs, wickets] of figures) {
    const total = players.get(name) || { name, team, runs: 0, wickets: 0 };
    total.runs += runs;
    total.wickets += wickets;
    players.set(name, total);
  }
  return [['Most runs', 'runs', 'R'], ['Most wickets', 'wickets', 'W']].map(([title, key, head]) => ({
    name: title,
    head: ['#', 'Player', 'Team', head],
    rows: [...players.values()].filter(p => p[key]).sort((a, b) => b[key] - a[key]).slice(0, 10)
      .map((p, i) => [i + 1, p.name, p.team, p[key]]),
  })).filter(t => t.rows.length);
}

function wikiURL(names) {
  return `https://en.wikipedia.org/w/api.php?${new URLSearchParams({
    action: 'query', format: 'json', origin: '*', redirects: 1, prop: 'pageimages|description',
    piprop: 'thumbnail', pithumbsize: 96, pilimit: 50, titles: names.join('|'),
  })}`;
}

function wikiPhotos({ query = {} }, names, sport) {
  const renamed = list => Object.fromEntries((list || []).map(r => [r.from, r.to]));
  const normalized = renamed(query.normalized), redirects = renamed(query.redirects);
  const pages = Object.fromEntries(Object.values(query.pages || {}).map(p => [p.title, p]));
  const role = sport === 'cricket' ? /cricket/i : /football|soccer/i;
  return Object.fromEntries(names.map(name => {
    const title = normalized[name] || name;
    const page = pages[redirects[title] || title];
    return [name, role.test(page?.description) ? page.thumbnail?.source || '' : ''];
  }));
}

function parseLeaders(data) {
  return (data.stats || []).filter(s => s.leaders?.length).map(s => ({
    name: s.displayName,
    head: ['#', 'Player', 'Team', s.abbreviation || s.displayName],
    rows: s.leaders.slice(0, 10).map((l, i) =>
      [i + 1, l.athlete.displayName, l.athlete.team?.abbreviation || '', l.value]),
  }));
}

function parseNews(data) {
  return (data.articles || []).map(a => ({
    title: a.headline || '', date: a.published || '', link: a.links?.web?.href || '', image: a.images?.[0]?.url || '',
  })).filter(a => a.title && /^https?:/.test(a.link));
}

function calendarFile(match, sport) {
  const stamp = date => new Date(date).toISOString().replace(/[-:]|\.\d{3}/g, '');
  const title = match.teams.map(t => t.name).join(' v ').replace(/[\;,]/g, '\\$&').replace(/[\r\n]+/g, ' ');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Scores extension//EN', 'BEGIN:VEVENT',
    `UID:${match.id}@scores-extension`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(match.date)}`,
    `DURATION:PT${sport === 'cricket' ? 4 : 2}H`, `SUMMARY:${title}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}

// Live matches, plus favourites' matches from a week back to two weeks ahead.
function favouriteMatches(matches, favourites, now = Date.now()) {
  const days = m => (new Date(m.date) - now) / 86400000;
  return matches.filter(m => m.teams.some(t => favourites.includes(t.name)) &&
    (m.state === 'in' || (days(m) >= -7 && days(m) <= 14)));
}

if (typeof module !== 'undefined') module.exports = { advancedURLs, wikiURL, wikiPhotos, parseTeamStats, matchFigures, cricketLeaders, parseDetail, parsePitch, parseCricket, parseLeaders, parseNews, parseCommentary, calendarFile, favouriteMatches, parseTables, parseMatches, splitScore, pinFavourites, countryFirst, chooseDay, newestSeason, addPercentage, championOf, leagueChampion, seasonOptions, seriesFormat, goalLines, ballCount, parseLive };

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const DEFAULTS = { favourites: [], sport: 'soccer', league: 'eng.1', auto: true, every: 1, badge: false, theme: 'dark', tz: '' };
  let settings = { ...DEFAULTS };
  let cache = {};
  let figures = {};
  let photos = {};
  let sport, view = 'scores', day, year = '', updatedAt, timer;
  let latest = 0;
  const teamNames = new Set();

  const store = globalThis.chrome?.storage?.local || {
    get: async keys => Object.fromEntries(keys.map(k => [k, JSON.parse(localStorage.getItem(k) ?? 'null') ?? undefined])),
    set: async items => Object.entries(items).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))),
  };

  const HEART = `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z"/></svg>`;
  const el = (tag, text = '', className = '') =>
    Object.assign(document.createElement(tag), { textContent: text, className });
  const box = (className, ...children) => {
    const node = el('div', '', className);
    node.append(...children);
    return node;
  };
  const press = (group, value) => $(group).querySelectorAll('button').forEach(b =>
    b.setAttribute('aria-pressed', b.dataset.value === String(value)));
  const onPick = (group, fn) => $(group).onclick = e => {
    const button = e.target.closest('button');
    if (button) fn(button.dataset.value);
  };

  const format = (date, options) =>
    new Date(date).toLocaleString('en-GB', { ...options, timeZone: settings.tz || undefined });
  const time = date => format(date, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  const dayKey = date => new Date(date).toLocaleDateString('en-CA', { timeZone: settings.tz || undefined }).replaceAll('-', '');
  const addDays = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return d; };

  async function getJSON(path) {
    let res = await fetch(API + path);
    if (res.status >= 500) res = await fetch(API + path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  // A saved copy younger than maxAge is returned without touching the network.
  async function cached(key, load, maxAge = 0) {
    if (cache[key] && Date.now() - cache[key].at < maxAge) return cache[key];
    try {
      const data = await load();
      cache[key] = { data, at: Date.now() };
      cache = Object.fromEntries(Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 40));
      await store.set({ cache });
      return cache[key];
    } catch (error) {
      if (cache[key]) return { ...cache[key], error };
      throw error;
    }
  }

  const cricketPanel = maxAge => cached('panel', async () => {
    const results = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => i - 7).map(async n =>
      (await getJSON(`/site/v2/sports/cricket/scorepanel?dates=${dayKey(addDays(n))}`)).scores || []));
    if (results[7].status === 'rejected') throw results[7].reason;
    const days = results.filter(r => r.status === 'fulfilled').map(r => r.value);
    const merged = new Map();
    for (const s of days.flat()) {
      const id = s.leagues[0].id, seen = merged.get(id);
      if (!seen) merged.set(id, { ...s, events: [...s.events] });
      else for (const e of s.events) if (!seen.events.some(x => x.id === e.id)) seen.events.push(e);
    }
    const series = countryFirst([...merged.values()]).filter(s => !CRICKET_LEAGUES[s.leagues[0].id]);
    const entry = s => ({ id: s.leagues[0].id, name: s.leagues[0].name, format: seriesFormat(s), matches: parseMatches(s.events) });
    const countries = series.filter(isCountry).map(entry);
    const leagues = [WTC, '8048', '23081'].map(id => ({ id, name: CRICKET_LEAGUES[id], format: id === WTC ? 'Test' : 'T20', matches: [] }));
    return [...countries, ...leagues, ...series.filter(s => !isCountry(s)).map(entry)];
  }, maxAge);

  const seasonMatches = async (id, year) =>
    parseMatches((await getJSON(`/site/v2/sports/cricket/${id}/scoreboard?season=${year}`)).events || []);

  const inNewestSeason = async (id, load) =>
    newestSeason(await getJSON(`/v2/sports/cricket/${id}/standings`), load);

  async function leagueOptions(forSport) {
    if (forSport === 'soccer') return Object.entries(FOOTBALL).map(([id, name]) => [id, name.replace(' - ', ' · ')]);
    return (await cricketPanel(3600000)).data.map(s => [s.id, s.format ? `${s.name} · ${s.format}` : s.name]);
  }

  async function fillLeagues(select, forSport, selected) {
    const options = await leagueOptions(forSport);
    select.replaceChildren(...options.map(([value, name]) => new Option(name, value)));
    if (options.some(([value]) => value === selected)) select.value = selected;
  }

  const keyDate = key => new Date(+key.slice(0, 4), key.slice(4, 6) - 1, +key.slice(6), 12);

  function renderDates(days, chosen) {
    const today = dayKey(addDays(0));
    $('dates').replaceChildren(...days.map(key => {
      const date = keyDate(key);
      const button = el('button', key === today ? 'Today' : format(date, { weekday: 'short' }));
      button.append(el('b', format(date, { day: 'numeric' })));
      button.setAttribute('aria-pressed', key === chosen);
      button.setAttribute('aria-label', format(date, { dateStyle: 'full' }));
      button.onclick = () => { day = key; show(true); };
      return button;
    }));
    if (!days.length) return;
    const strip = $('dates');
    const selected = strip.children[days.indexOf(chosen)];
    strip.scrollLeft = selected.offsetLeft - strip.offsetLeft - (strip.clientWidth - selected.offsetWidth) / 2;
  }

  function teamBadge(team) {
    const badge = el('span', team.abbr.slice(0, 3), 'badge');
    badge.team = team;
    const img = new Image();
    img.alt = '';
    const show = () => { badge.classList.add('logo-img'); badge.replaceChildren(img); };
    img.onload = show;
    const next = [
      () => { img.src = `icons/teams/${team.name.toLowerCase().replaceAll(' ', '-')}.png`; },
      async () => {
        const national = / (A|Women|U19|U-19|Emerging|XI)$/i.test(team.name);
        const code = team.country || NATION_CODES[team.name.replace(/ (A|Women|U19|U-19|Emerging|XI)$/i, '')];
        if (national && code) { img.src = `https://flagcdn.com/w80/${code.toLowerCase()}.png`; return; }
        try {
          const url = await wikiLogo(team.name);
          if (url) img.src = url;
        } catch { /* initials stay */ }
      },
    ];
    img.onerror = () => { img.onerror = next.length > 1 ? img.onerror : null; next.shift()?.(); };
    if (team.logo) {
      img.src = team.logo;
      // Already cached: show at once, so live refreshes do not flash the initials.
      if (img.complete && img.naturalWidth) show();
    } else img.onerror();
    return badge;
  }

  function championMark() {
    const mark = el('span', 'C', 'champion');
    mark.title = 'Champions';
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', 'Champions');
    return mark;
  }

  function teamRow(team, match) {
    const lost = match.state === 'post' && match.teams.some(t => t.winner) && !team.winner;
    const row = box(lost ? 'team lost' : 'team', teamBadge(team),
      el('span', team.name, 'name'));
    if (settings.favourites.includes(team.name)) row.children[1].prepend(Object.assign(el('span', '', 'fav-heart'), { innerHTML: HEART }));
    for (let i = 0; i < team.reds; i++) {
      const card = el('i', '', 'redcard');
      card.title = 'Red card';
      card.setAttribute('role', 'img');
      card.setAttribute('aria-label', 'Red card');
      row.append(card);
    }
    if (team.champion) row.append(championMark());
    const [main, note] = splitScore(team.score);
    const score = el('span', main, 'score');
    if (note) score.append(el('small', note));
    const balls = match.state === 'in' ? ballCount(note) : '';
    if (balls) score.append(el('small', balls));
    row.append(score);
    return row;
  }

  const stateLabel = m => m.pause || (m.state === 'in' ? 'Live' : m.state === 'pre' ? 'Soon' : 'Result');
  const pill = (text, m) => el('span', text, m.state === 'in' && !m.pause ? 'pill live' : 'pill');

  const teamsBox = m => box('teams', ...m.teams.flatMap(t =>
    [teamRow(t, m), ...t.goals?.length ? [el('small', `⚽ ${t.goals.join(' · ')}`, 'goals')] : []]));

  function footballCard(m) {
    const when = box('when', ...(m.state === 'pre' ? [el('strong', time(m.date))] : [pill(m.status, m), el('span', time(m.date))]));
    return matchCard(m, 'soccer', 'match', when, teamsBox(m));
  }

  function dataTable({ head, rows }) {
    const table = el('table');
    [head, ...rows].forEach((row, i) => {
      const tr = table.insertRow();
      tr.append(...row.map(cell => {
        const td = el(i ? 'td' : 'th');
        td.append(cell);
        return td;
      }));
    });
    return box('card', table);
  }

  const dataTables = tables => tables.flatMap(t => [heading(t.name), dataTable(t)]);

  function calendarLink(m, sport) {
    const link = el('a', '📅 Add to calendar', 'calendar');
    link.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(calendarFile(m, sport))}`;
    link.download = `${m.teams.map(t => t.abbr).join('-v-')}.ics`;
    return link;
  }

  let current;
  const summaries = new Map();
  let listTop = 0;

  function matchCard(m, forSport, className, ...content) {
    const card = el('button', '', `card open ${className}`);
    card.append(...content);
    const match = { m, sport: forSport, league: m.league || $('league').value };
    card.dataset.key = `${forSport}/${match.league}/${m.id}`;
    card.onclick = () => openMatch({ ...match, key: card.dataset.key }, card);
    return card;
  }

  function showSummary(card) {
    const copy = box(card.className.replace(' open', ''), ...card.cloneNode(true).childNodes);
    // A clone drops the image load handlers, so a logo still loading would stay as initials.
    const badges = card.querySelectorAll('.badge');
    copy.querySelectorAll('.badge').forEach((badge, i) => badge.replaceWith(teamBadge(badges[i].team)));
    $('matchSummary').replaceChildren(copy);
  }

  function photo(player) {
    const face = el('span', player.name.split(' ').map(w => w[0]).slice(0, 2).join(''), 'face');
    if (player.photo) {
      const img = Object.assign(new Image(), { alt: '', src: player.photo });
      img.onload = () => face.replaceChildren(img);
    } else face.dataset.player = player.name;
    return face;
  }

  async function addPhotos(forSport) {
    const slots = [...$('matchDetail').querySelectorAll('[data-player]')];
    const key = name => `${forSport}/${name}`;
    const missing = [...new Set(slots.map(s => s.dataset.player))].filter(name => photos[key(name)] === undefined);
    try {
      for (let i = 0; i < missing.length; i += 50) {
        const names = missing.slice(i, i + 50);
        const res = await fetch(wikiURL(names));
        if (!res.ok) break;
        for (const [name, url] of Object.entries(wikiPhotos(await res.json(), names, forSport))) photos[key(name)] = url;
      }
      if (missing.length) await store.set({ photos });
    } catch { /* photos are optional */ }
    for (const slot of slots) {
      const url = photos[key(slot.dataset.player)];
      if (!url) continue;
      const img = Object.assign(new Image(), { alt: '', src: url });
      img.onload = () => {
        slot.dataset.wiki = '1';
        slot.classList.add('has-photo');
        slot.replaceChildren(img);
      };
    }
  }

  const photoCredit = () => {
    const link = el('a', 'Photos: Wikipedia / Wikimedia Commons, ESPN', 'credit');
    link.href = 'https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia';
    link.target = '_blank';
    return link;
  };

  const playerName = (text, url) => {
    if (!url) return el('span', text);
    const link = el('a', text, 'profile');
    link.href = url;
    link.target = '_blank';
    return link;
  };

  const playerCell = (p, note) => {
    const name = box('', playerName(p.name, p.link));
    if (p.captain) name.append(Object.assign(el('abbr', 'C', 'captain'), { title: 'Captain' }));
    if (note) name.append(el('small', note));
    return box('player', photo(p), name);
  };

  const textOn = hex => {
    const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
    return r * .3 + g * .6 + b * .1 > 150 ? '#111' : '#fff';
  };

  function pitchView(teams) {
    const marks = p => [
      p.yellow && ['yellow', '', 'Yellow card'], p.red && ['red', '', 'Red card'],
      p.goals && ['', `⚽${p.goals > 1 ? p.goals : ''}`, `Goals: ${p.goals}`],
      p.ownGoals && ['', 'OG', 'Own goal'], p.assists && ['', `👟${p.assists > 1 ? p.assists : ''}`, `Assists: ${p.assists}`],
      p.off && ['off', '↓', 'Substituted off'],
    ].filter(Boolean).map(([kind, text, label]) => {
      const mark = el('i', text, kind);
      mark.title = label;
      mark.setAttribute('aria-label', label);
      return mark;
    });
    const half = (team, away) => {
      const lines = team.lines.map(line => {
        const row = box('line', ...(away ? line : [...line].reverse()).map(p => {
          const shirt = el('b', p.number, 'shirt');
          shirt.style.background = `#${team.color}`;
          shirt.style.color = textOn(team.color);
          shirt.dataset.player = p.fullName;
          return box('spot', box('kit', shirt, box('marks', ...marks(p))), el('span', `${p.number} ${p.name}`));
        }));
        return row;
      });
      const title = box('side', el('span', team.name), el('span', team.formation));
      return away ? box('half', ...lines.reverse(), title) : box('half', title, ...lines);
    };
    return box('pitch', half(teams[0], false), half(teams[1], true));
  }

  const choices = (label, options, picked, pick) => {
    const group = box('seg', ...options.map((text, i) => {
      const button = el('button', text);
      button.setAttribute('aria-pressed', i === picked);
      button.onclick = () => pick(i);
      return button;
    }));
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    return group;
  };

  function cricketSummary({ innings, awards }) {
    const figures = (p, ...lines) => box('player', photo(p), box('', playerName(p.name, p.link), ...lines.map(line => el('small', line))));
    return [
      ...awards.map(a => box('card award', box('', el('small', a.title), playerName(a.name, a.link), el('small', a.team)), photo(a))),
      ...innings.flatMap(i => [
        heading(`${i.team} · ${i.score}`, `${ordinal(i.number)} innings`),
        box('card best',
          box('', ...[...i.batting].sort((a, b) => b.runs - a.runs).slice(0, 2).map(p => figures(p, `${p.runs} (${p.balls}) · ${p.how}`, `SR ${p.rate} · 4s ${p.fours} · 6s ${p.sixes}`))),
          box('', ...[...i.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs).slice(0, 2)
            .map(p => figures(p, `${p.wickets}/${p.runs} (${p.overs})`, `Econ ${p.economy}`)))),
      ]),
    ];
  }

  function scorecard(i) {
    const table = (head, rows) => {
      const card = dataTable({ head, rows });
      card.classList.add('scorecard');
      return card;
    };
    const note = (title, text) => box('card note', el('strong', title), el('span', text));
    return [
      table(['Batting', 'R', 'B', '4s', '6s', 'S/R'],
        i.batting.map(p => [playerCell(p, p.how), p.runs, p.balls, p.fours, p.sixes, p.rate])),
      note('Extras', i.extras),
      note('Total', i.total),
      ...i.yetToBat.length ? [note('Did not bat', i.yetToBat.join(' · '))] : [],
      ...i.fall.length ? [note('Fall of wickets', i.fall.join(' · '))] : [],
      table(['Bowling', 'O', 'M', 'R', 'W', 'Econ'],
        i.bowling.map(p => [playerCell(p), p.overs, p.maidens, p.runs, p.wickets, p.economy])),
    ];
  }

  const playingXI = lineups => lineups.flatMap(l => {
    const card = dataTable({ head: [l.team], rows: l.players.map(p => [playerCell(p, p.role)]) });
    card.classList.add('scorecard');
    return [card];
  });

  const LOWER_IS_BETTER = ['Big chances missed', 'Fouls', 'Offsides', 'Yellow cards', 'Red cards'];

  // The better side of each row gets a pill in its team colour.
  function statsView(rows, { data, m }) {
    const colors = [...data.boxscore.teams].sort((a, b) => (b.homeAway === 'home') - (a.homeAway === 'home'))
      .map(t => t.team.color || '888888');
    const value = (row, side) => {
      const [own, other] = side ? [row.away, row.home] : [row.home, row.away];
      const cell = el('b', row.label.endsWith('%') ? `${own}%` : own);
      if (own !== other && own < other === LOWER_IS_BETTER.includes(row.label)) {
        cell.style.background = `#${colors[side]}`;
        cell.style.color = textOn(colors[side]);
      }
      return cell;
    };
    return box('card stats',
      box('values', teamBadge(m.teams[0]), el('strong', 'Team stats'), teamBadge(m.teams[1])),
      ...rows.map(row => box('values', value(row, 0), el('span', row.label.replace(/ %$/, '')), value(row, 1))));
  }

  function redraw(match, change) {
    Object.assign(match, change);
    $('matchDetail').replaceChildren(...match.sport === 'cricket' ? cricketNodes(match) : footballNodes(match));
    $('matchDetail').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
    addPhotos(match.sport);
  }

  function footballNodes(match) {
    const { data, m } = match;
    const teams = parsePitch(data);
    const details = [...teams ? [pitchView(teams), photoCredit()] : [], ...dataTables(parseDetail(data))];
    const stats = m.state === 'pre' ? [] : parseTeamStats(data, data.advanced);
    if (!stats.length) return details.length ? details : [el('p', 'Nothing here yet. Check back once the match gets going.')];
    const tab = match.tab || 0;
    return [choices('Match view', ['Lineups', 'Stats'], tab, i => redraw(match, { tab: i })),
      ...tab ? [statsView(stats, match)] : details];
  }

  const ballMark = ball => el('b', ball, /^[A-Z]/.test(ball) ? 'wicket' : /^[46]$/.test(ball) ? 'boundary' : '');

  function commentaryView(plays = []) {
    const balls = parseCommentary(plays);
    if (!balls.length) return [el('p', 'No commentary for this match.')];
    return balls.flatMap((b, i) => [
      ...b.innings !== balls[i - 1]?.innings ? [heading(b.innings)] : [],
      box('card ball', box('over', el('span', String(b.over)), ballMark(b.ball)),
        box('', el('strong', b.title), el('span', b.text))),
    ]);
  }

  function liveView({ batters, bowlers, over, facts = [], people = {} }) {
    if (!batters.length && !bowlers.length && !over.length) return [];
    const cell = (label, ball = '') => box('player', ...people[label] ? [photo(people[label])] : [],
      box('', ball, playerName(label, people[label]?.link)));
    const table = (head, rows) => {
      if (!rows.length) return [];
      const card = dataTable({ head, rows });
      card.classList.add('scorecard');
      return [card];
    };
    const balls = box('over', el('span', 'This over'),
      ...over.map(ballMark));
    const extra = facts.map(([label, value]) => box('over', el('span', label), el('span', value)));
    return [
      ...table(['Batters', 'R', 'B', '4s', '6s', 'SR'], batters.map(([name, ...rest]) => [cell(name), ...rest])),
      ...table(['Bowlers', 'O', 'M', 'R', 'W', 'Econ'], bowlers.map(([name, ...rest], i) => [cell(name, i ? '' : '⚾ '), ...rest])),
      box('card stats', ...over.length ? [balls] : [], ...extra),
    ];
  }

  // ESPN pages ball-by-ball oldest first, so an over can straddle the last two pages.
  async function recentPlays(league, id) {
    const page = async n => (await getJSON(`/site/v2/sports/cricket/${league}/playbyplay?event=${id}&page=${n}`)).commentary;
    const first = await page(1);
    const count = first?.pageCount || 1;
    const pages = await Promise.all([count - 1, count].filter(n => n > 0).map(n => n === 1 ? first : page(n)));
    return pages.flatMap(p => p?.items || []);
  }

  function cricketNodes(match) {
    const { parsed } = match;
    const live = match.live ? liveView(match.live) : [];
    const xi = playingXI(parsed.lineups);
    if (!parsed.innings.length) {
      const early = [...live, ...xi.length ? [photoCredit(), ...xi] : []];
      return early.length ? early : [el('p', 'Nothing here yet. Check back once the match gets going.')];
    }
    const tab = match.tab || 0;
    const nodes = [...live, choices('Match view', ['Summary', 'Scorecard', 'Playing XI', 'Commentary'], tab, i => redraw(match, { tab: i })), photoCredit()];
    if (tab === 3) return [...nodes, ...commentaryView(match.plays)];
    if (!tab) return [...nodes, ...cricketSummary(parsed)];
    if (tab === 2) return [...nodes, ...xi.length ? xi : [el('p', 'Line-ups aren\'t out yet.')]];
    const picked = Math.min(match.innings ?? parsed.innings.length - 1, parsed.innings.length - 1);
    const labels = parsed.innings.map(i => `${i.team}${parsed.innings.length > 2 ? ` ${ordinal(i.number)}` : ''}`);
    const inningsPick = choices('Innings', labels, picked, i => redraw(match, { innings: i }));
    inningsPick.classList.add('innings');
    return [...nodes, inningsPick, ...scorecard(parsed.innings[picked])];
  }

  function updateSummary({ m, sport: forSport, league, live: { team, score, need, pause, session } }) {
    const teams = m.teams.map(t => t.name === teamName({ displayName: team }) ? { ...t, score } : t);
    showSummary(datedCard({ ...m, sport: forSport, league, teams, status: need || m.status, pause: pause || m.pause, session: session || m.session }));
  }

  let liveTimer;
  function pollMatch(match) {
    clearTimeout(liveTimer);
    if (current === match && match.live && settings.auto) liveTimer = setTimeout(loadMatch, 5000);
  }

  async function loadMatch() {
    clearTimeout(liveTimer);
    const match = current;
    const { m, sport: forSport, league, key } = match;
    const extra = m.state === 'pre' ? [calendarLink(m, forSport)] : [];
    try {
      const data = summaries.get(key) || await getJSON(`/site/v2/sports/${forSport}/${league}/summary?event=${m.id}`);
      if (forSport === 'soccer' && m.state !== 'pre' && !data.advanced) {
        data.advanced = await Promise.all(advancedURLs(data, league, m.id).map(async url => {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.json();
        })).catch(() => undefined);
        if (current !== match) return;
      }
      if (m.state === 'post' && (forSport !== 'soccer' || data.advanced)) summaries.set(key, data);
      if (current !== match) return;
      let nodes;
      if (forSport === 'cricket') {
        match.parsed = parseCricket(data);
        const live = data.header?.competitions?.[0]?.status?.type?.state === 'in';
        match.plays = m.state === 'pre' ? [] : await recentPlays(league, m.id).catch(() => match.plays || []);
        match.live = live ? parseLive(data, match.plays) : undefined;
        if (current !== match) return;
        if (match.live?.score) updateSummary(match);
        nodes = cricketNodes(match);
      } else {
        match.data = data;
        nodes = footballNodes(match);
      }
      const focused = $('matchDetail').contains(document.activeElement) && document.activeElement.textContent;
      $('matchDetail').replaceChildren(...extra, ...nodes);
      if (focused) [...$('matchDetail').querySelectorAll('button')].find(b => b.textContent === focused)?.focus({ preventScroll: true });
      addPhotos(forSport);
      pollMatch(match);
    } catch (error) {
      if (current !== match) return;
      if (match.live) return pollMatch(match);
      $('matchDetail').replaceChildren(...extra, el('p', `Couldn\'t load this match (${error.message}). Go back and try again.`));
    }
  }

  function openMatch(match, card) {
    current = match;
    listTop = $('out').scrollTop;
    showSummary(card);
    $('matchDetail').replaceChildren(el('div', '', 'skeleton'), el('div', '', 'skeleton'));
    $('main').hidden = true;
    $('matchPage').hidden = false;
    $('matchDetail').parentElement.scrollTop = 0;
    $('matchBack').focus();
    loadMatch();
  }

  function closeMatch() {
    const { key } = current;
    clearTimeout(liveTimer);
    current = undefined;
    $('matchPage').hidden = true;
    $('main').hidden = false;
    $('out').scrollTop = listTop;
    $('out').querySelector(`[data-key="${key}"]`)?.focus({ preventScroll: true });
  }

  function datedCard(m) {
    const forSport = m.sport || 'cricket';
    const football = forSport === 'soccer';
    const date = format(m.date, { weekday: 'short', day: 'numeric', month: 'short' });
    const teams = teamsBox(m);
    if (football) {
      const when = [date, time(m.date), m.leagueName].filter(Boolean).join(' · ');
      return matchCard(m, forSport, '',
        box('meta', el('span', when), pill(m.state !== 'pre' ? m.status : stateLabel(m), m)), teams);
    }
    const upcoming = m.state === 'pre';
    const day = dayKey(m.date) === dayKey(addDays(0)) ? 'Today' : date;
    const content = [
      box('meta', pill(upcoming ? 'Upcoming' : stateLabel(m), m),
        el('span', [m.leagueName, m.title, m.city, m.session || !upcoming && date].filter(Boolean).join(' • '))),
      upcoming ? box('fixture', teams, box('start', el('span', day), el('strong', time(m.date)))) : teams];
    // Before the start, "Starts at 09:30 local time" would only compete with the viewer's own time.
    if (m.status && !(m.state !== 'post' && /^(starts|match starts|scheduled)/i.test(m.status))) {
      content.push(el('div', m.status.replace(/\bwkts?\b/, 'wickets'), 'result'));
    }
    return matchCard(m, forSport, '', ...content);
  }

  const heading = (text, aside = '') => box('title', el('span', text), el('small', aside));

  function renderFootball(matches) {
    const first = dayKey(addDays(-14)), last = dayKey(addDays(14));
    const days = [...new Set(matches.map(m => dayKey(m.date)))].filter(d => d >= first && d <= last).sort();
    const chosen = chooseDay(days, day, dayKey(addDays(0)));
    renderDates(days, chosen);
    if (!chosen) return [el('p', 'Quiet stretch: no games in the last two weeks or the next two.')];
    const onDay = matches.filter(m => dayKey(m.date) === chosen);
    const live = onDay.filter(m => m.state === 'in').length;
    const summary = [`${onDay.length} match${onDay.length > 1 ? 'es' : ''}`];
    if (live) summary.push(`${live} live`);
    else if (onDay.every(m => m.status === 'FT')) summary.push('all full time');
    return [heading(format(keyDate(chosen), { weekday: 'long', day: 'numeric', month: 'short' }), summary.join(' · ')),
      ...pinFavourites(onDay, settings.favourites).map(footballCard)];
  }

  function renderSections(matches) {
    const sections = [['in', 'In progress'], ['post', 'Recent results'], ['pre', 'Upcoming']].flatMap(([state, title]) => {
      const group = pinFavourites(matches.filter(m => m.state === state), settings.favourites);
      return group.length ? [heading(title), ...group.map(datedCard)] : [];
    });
    return sections.length ? sections : [el('p', 'No games in this series right now.')];
  }

  function renderMine({ matches, failed }) {
    if (!settings.favourites.length) return [el('p', 'Pick your favourite teams in Settings and their games will show up here.')];
    const nodes = matches.length ? renderSections(matches) : [el('p', 'Your teams have no games coming up or played recently.')];
    return failed ? [el('p', 'A few competitions didn\'t load.'), ...nodes] : nodes;
  }

  function renderLeaders({ tables, note }) {
    const nodes = tables.length ? dataTables(tables) : [el('p', 'No player stats for this competition yet.')];
    return note ? [el('p', note), ...nodes] : nodes;
  }

  function renderNews(articles) {
    if (!articles.length) return [el('p', 'No news for this competition right now.')];
    return articles.map(a => {
      const link = el('a', '', 'card story');
      link.href = a.link;
      link.target = '_blank';
      if (a.image) link.append(Object.assign(new Image(), { alt: '', src: a.image, loading: 'lazy' }));
      link.append(box('', el('strong', a.title),
        el('small', a.date && format(a.date, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))));
      return link;
    });
  }

  // ESPN has no cricket leaders feed, so add up every scorecard of the season.
  async function fetchCricketLeaders(id) {
    const played = (await inNewestSeason(id, year => seasonMatches(id, year))).filter(m => m.state !== 'pre');
    const all = [];
    let failed = 0;
    for (let i = 0; i < played.length; i += 6) {
      await Promise.all(played.slice(i, i + 6).map(async m => {
        try {
          const rows = figures[m.id] || matchFigures(parseCricket(
            await getJSON(`/site/v2/sports/cricket/${id}/summary?event=${m.id}`)));
          if (m.state === 'post' && rows.length) figures[m.id] = rows;
          all.push(...rows);
        } catch { failed++; }
      }));
    }
    if (failed && failed === played.length) throw new Error('scorecards unavailable');
    await store.set({ figures });
    return {
      tables: cricketLeaders(all),
      note: failed ? `${failed} of ${played.length} scorecards could not be loaded, so totals are incomplete.` : '',
    };
  }

  function renderTables({ tables, seasons, year: shown }) {
    $('season').replaceChildren(...seasons.map(([value, label]) => new Option(label, value)));
    $('season').value = shown;
    $('seasonPick').hidden = seasons.length < 2;
    if (!tables.length) return [el('p', 'This competition doesn\'t have a points table.')];
    return tables.flatMap(t => {
      const table = el('table');
      [t.head, ...t.rows].forEach((row, i) => {
        const tr = table.insertRow();
        if (settings.favourites.includes(row[1])) tr.className = 'fav';
        tr.append(...row.map(cell => el(i ? 'td' : 'th', cell)));
        const team = i && t.teams?.[row[1]] && { ...t.teams[row[1]], name: row[1] };
        if (team) tr.cells[1].replaceChildren(box('cell-team', teamBadge(team), el('span', row[1])));
        if (i && row[1] === t.champion) tr.cells[1].firstElementChild?.append(championMark());
      });
      return [heading(t.name || $('league').selectedOptions[0]?.text), box('card', table)];
    });
  }

  async function fetchTables(id, picked) {
    const path = `/v2/sports/${sport}/${id}/standings`;
    const table = async y => parseTables(await getJSON(`${path}?season=${y}&seasontype=1`), sport);
    const info = await getJSON(path);
    const pinned = Boolean(CRICKET_LEAGUES[id]); // their default response can be an empty future season
    let latest = info.season?.year;
    let tables = pinned ? await newestSeason(info, y => table(latest = y)) : parseTables(info, sport);
    const shown = Number(picked) || latest;
    if (shown !== latest) tables = await table(shown);

    // WTC cycles before 2021 used a different points system, so keep ESPN's table for those.
    if (id === WTC && shown >= 2021) tables = tables.map(addPercentage);
    const champion = pinned ? await seasonMatches(id, shown).then(championOf, () => undefined)
      : sport === 'soccer' ? leagueChampion(tables) : undefined;
    return { tables: tables.map(t => ({ ...t, champion })), seasons: seasonOptions(info, latest), year: String(shown) };
  }

  const monthsFor = offsets => [...new Set(offsets.map(n => dayKey(addDays(n)).slice(0, 6)))];
  const footballMatches = async (id, months) => parseMatches((await Promise.all(months.map(month =>
    getJSON(`/site/v2/sports/soccer/${id}/scoreboard?limit=200&dates=${month}`)))).flatMap(d => d.events || []));

  async function fetchMine() {
    const tag = (sport, league, leagueName) => matches => matches.map(m => ({ ...m, sport, league, leagueName }));
    const months = monthsFor([-7, 0, 14]);
    const results = await Promise.allSettled([
      ...Object.entries(FOOTBALL).map(([id, name]) => footballMatches(id, months).then(tag('soccer', id, name.split(' - ').at(-1)))),
      ...Object.entries(CRICKET_LEAGUES).map(([id, name]) =>
        inNewestSeason(id, year => seasonMatches(id, year)).then(tag('cricket', id, name))),
      cricketPanel().then(panel => panel.data.flatMap(s => tag('cricket', s.id, s.name)(s.matches))),
    ]);
    const loaded = results.filter(r => r.status === 'fulfilled');
    if (!loaded.length) throw results[0].reason;
    // A match can be listed by both its tour and a competition such as the WTC.
    const unique = [...new Map(loaded.flatMap(r => r.value).map(m => [m.id, m])).values()];
    return {
      matches: parseOrder(favouriteMatches(unique, settings.favourites)),
      failed: loaded.length < results.length,
    };
  }

  async function fetchView(id, maxAge) {
    if (sport === 'mine') {
      if (!settings.favourites.length) return { data: { matches: [] }, at: Date.now() };
      return cached(`mine/${settings.favourites}`, fetchMine, maxAge);
    }
    if (view === 'news') {
      return cached(`news/${sport}/${id}`, async () => parseNews(await getJSON(`/site/v2/sports/${sport}/${id}/news?limit=20`)), maxAge);
    }
    if (view === 'leaders') {
      return cached(`stats/${sport}/${id}`, sport === 'cricket' ? () => fetchCricketLeaders(id)
        : async () => ({ tables: parseLeaders(await getJSON(`/site/v2/sports/soccer/${id}/statistics`)) }), maxAge);
    }
    if (view === 'table') {
      return cached(`seasons/${sport}/${id}/${year}`, () => fetchTables(id, year), maxAge);
    }
    if (sport === 'cricket' && CRICKET_LEAGUES[id]) {
      return cached(`season/${id}`, () => inNewestSeason(id, year => seasonMatches(id, year)), maxAge);
    }
    if (sport === 'cricket') {
      const panel = await cricketPanel(maxAge);
      return { ...panel, data: panel.data.find(s => s.id === id)?.matches || [] };
    }
    const months = monthsFor([-15, 0, 15]);
    return cached(`scores/${id}/${months}`, () => footballMatches(id, months), maxAge);
  }

  function showUpdated() {
    if (!updatedAt) return;
    const minutes = Math.floor((Date.now() - updatedAt) / 60000);
    $('updated').textContent = `Updated ${minutes < 1 ? 'just now' : `${minutes} min ago`}`;
  }

  function showOffline(error, savedAt) {
    $('offline').hidden = !error;
    if (!error) return;
    $('offlineTitle').textContent = navigator.onLine ? `Could not load data (${error.message})` : 'You’re offline';
    $('offlineText').textContent = savedAt ? `Showing scores saved at ${time(savedAt)}` : 'No saved scores for this selection.';
  }

  async function wikiLogo(name) {
    const key = `league/${name}`;
    if (photos[key] === undefined) {
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name.replaceAll(' ', '_'))}`);
      if (!res.ok) return '';
      const page = await res.json();
      photos[key] = /cricket/i.test(page.description) ? page.thumbnail?.source || '' : '';
      await store.set({ photos });
    }
    return photos[key];
  }

  async function showLogo() {
    const img = $('leagueLogo'), id = $('league').value;
    img.hidden = true;
    if (!id || sport === 'mine') return;
    try {
      let href;
      if (sport === 'cricket') {
        href = CRICKET_LEAGUES[id] ? `https://a.espncdn.com/i/leaguelogos/cricket/500/${id}.png`
          : await wikiLogo($('league').selectedOptions[0].text.split(' · ')[0]);
      } else {
        const logos = (await cached(`logo:${id}`, async () => (await getJSON(`/site/v2/sports/soccer/${id}/scoreboard`)).leagues[0].logos, 2592000000)).data;
        const light = settings.theme === 'light' || (settings.theme === 'auto' && !matchMedia('(prefers-color-scheme: dark)').matches);
        href = ((light ? logos.find(l => !l.href.includes('-dark')) : logos.find(l => l.href.includes('-dark'))) || logos[0]).href;
      }
      if (id !== $('league').value || !href) return;
      img.onload = () => { img.hidden = false; };
      img.src = href;
    } catch {}
  }

  async function show(quiet = false, maxAge = Infinity) {
    const request = ++latest;
    showLogo();
    const mine = sport === 'mine';
    const id = mine ? 'mine' : $('league').value;
    $('pickers').hidden = mine;
    const hasStats = sport === 'soccer' || Boolean(CRICKET_LEAGUES[id]);
    $('leadersTab').hidden = !hasStats;
    if (view === 'leaders' && !hasStats && id) { view = 'scores'; press('view', view); }
    $('dates').hidden = !(sport === 'soccer' && view === 'scores');
    $('seasonPick').hidden = mine || view !== 'table' || $('season').options.length < 2;
    if (!quiet) $('out').replaceChildren(...Array.from({ length: 4 }, () => el('div', '', 'skeleton')));
    $('updated').textContent = 'Refreshing…';
    try {
      if (!id) {
        await fillLeagues($('league'), sport, settings.league);
        if (request !== latest) return;
        if ($('league').value) return show();
      }
      const read = age => id ? fetchView(mine ? id : $('league').value, age) : { data: [], at: Date.now() };
      const draw = ({ data, at, error }, keepScroll) => {
        const render = mine ? renderMine : view === 'table' ? renderTables : view === 'leaders' ? renderLeaders : view === 'news' ? renderNews :
          sport === 'soccer' ? renderFootball : renderSections;
        if (!mine && view === 'scores') data.forEach(m => m.teams.forEach(t => teamNames.add(t.name)));
        const top = $('out').scrollTop;
        $('out').replaceChildren(...render(data));
        $('out').scrollTop = keepScroll ? top : 0;
        if (current) {
          const card = $('out').querySelector(`[data-key="${current.key}"]`);
          if (card) showSummary(card);
          loadMatch();
        }
        updatedAt = at;
        remember();
        showUpdated();
        showOffline(error, at);
      };
      let result = await read(maxAge);
      if (request !== latest) return;
      draw(result, quiet);
      if (maxAge && !result.error && Date.now() - result.at > 30000) {
        $('updated').textContent = 'Refreshing…';
        result = await read(0);
        if (request !== latest) return;
        draw(result, true);
      }
    } catch (error) {
      if (request !== latest) return;
      $('out').replaceChildren();
      $('dates').replaceChildren();
      $('updated').textContent = 'Not updated';
      showOffline(error);
    }
  }

  async function changeSport(value, league) {
    sport = value;
    year = '';
    $('season').replaceChildren();
    press('sport', sport);
    ++latest;
    $('league').replaceChildren();
    try {
      if (sport !== 'mine') await fillLeagues($('league'), sport, league);
    } catch { /* show() retries and reports the error */ }
    await show();
  }

  // localStorage, because it is written at once: the popup can close at any moment.
  function remember() {
    localStorage.setItem('last', JSON.stringify({
      sport, view, day, league: $('league').value, today: dayKey(addDays(0)),
      scroll: current ? listTop : $('out').scrollTop,
      match: current && { key: current.key, tab: current.tab, innings: current.innings },
    }));
  }

  async function restore(last) {
    // A day, scroll position or open match from an earlier day is stale.
    const fresh = last.today === dayKey(addDays(0));
    view = last.view || view;
    if (fresh) day = last.day;
    press('view', view);
    await changeSport(last.sport || settings.sport, last.sport ? last.league : settings.league);
    if (!fresh || current) return;
    $('out').scrollTop = last.scroll;
    if (!last.match) return;
    $('out').querySelector(`[data-key="${last.match.key}"]`)?.click();
    if (current) Object.assign(current, { tab: last.match.tab, innings: last.match.innings });
    remember();
  }

  function apply() {
    document.documentElement.dataset.theme = settings.theme;
    clearInterval(timer);
    if (settings.auto) timer = setInterval(() => show(true, 0), settings.every * 60000);
  }

  async function save(change) {
    Object.assign(settings, change);
    await store.set({ settings });
    apply();
    renderSettings();
  }

  async function allTeams() {
    if (cache.teams && Date.now() - cache.teams.at < 7 * 86400000) return cache.teams.data;
    const results = await Promise.allSettled([
      ...Object.entries(CRICKET_LEAGUES).map(async ([id, league]) => {
        const path = `/v2/sports/cricket/${id}/standings`;
        const [table] = await newestSeason(await getJSON(path), async year =>
          parseTables(await getJSON(`${path}?season=${year}&seasontype=1`), 'cricket'));
        return Object.keys(table?.teams || {}).map(name => [name, `Cricket · ${id === WTC ? 'International' : league}`]);
      }),
      ...Object.entries(FOOTBALL).map(async ([id, league]) =>
        (await getJSON(`/site/v2/sports/soccer/${id}/teams`)).sports[0].leagues[0].teams
          .map(({ team }) => [teamName(team), `Football · ${league.split(' - ').at(-1)}`])),
    ]);
    const teams = [...results.flatMap(r => r.value || []), ...OTHER_NATIONS.map(name => [name, 'Cricket · International'])];
    // A partial list is shown but not saved, so the next visit tries again.
    if (results.every(r => r.status === 'fulfilled')) {
      cache.teams = { data: teams, at: Date.now() };
      await store.set({ cache });
    }
    return teams;
  }

  const teamLeague = new Map();
  function suggestTeams() {
    const q = $('addTeam').querySelector('input').value.trim().toLowerCase();
    const found = !q ? [] : [...teamLeague].filter(([name]) => !settings.favourites.includes(name) && name.toLowerCase().includes(q))
      .sort(([a], [b]) => a.localeCompare(b)).slice(0, 8);
    $('teamSuggest').hidden = !found.length;
    $('teamSuggest').replaceChildren(...found.map(([name, league]) => {
      const b = box('', el('span', name), el('small', league));
      const button = el('button');
      button.type = 'button';
      button.append(...b.childNodes);
      button.onclick = () => { $('addTeam').querySelector('input').value = name; addTeam(); };
      return button;
    }));
  }

  async function fillTeamNames() {
    for (const name of teamNames) teamLeague.set(name, '');
    for (const [name, league] of await allTeams()) {
      teamNames.add(name);
      if (!teamLeague.get(name)) teamLeague.set(name, league);
    }
    suggestTeams();
  }

  async function renderSettings() {
    press('every', settings.every);
    press('theme', settings.theme);
    $('auto').checked = settings.auto;
    $('badge').checked = settings.badge;
    $('every').hidden = !settings.auto;
    $('openSport').value = settings.sport;
    $('tz').value = settings.tz;
    $('favs').replaceChildren(...settings.favourites.map(name => {
      const chip = el('button', `${name} ×`, 'chip');
      chip.prepend(Object.assign(el('span', '', 'fav-heart'), { innerHTML: HEART }));
      chip.type = 'button';
      chip.setAttribute('aria-label', `Remove ${name}`);
      chip.onclick = () => save({ favourites: settings.favourites.filter(f => f !== name) });
      return chip;
    }));
    fillTeamNames().catch(() => {});
    try {
      await fillLeagues($('openLeague'), settings.sport, settings.league);
    } catch { $('openLeague').replaceChildren(); }
  }

  const openSettings = open => {
    $('main').hidden = open;
    $('settings').hidden = !open;
    if (open) renderSettings();
    else show();
  };

  $('openSettings').onclick = () => openSettings(true);
  $('back').onclick = () => openSettings(false);
  $('matchBack').onclick = closeMatch;
  $('refresh').onclick = $('retry').onclick = () => show(false, 0);
  const resetSeason = () => { year = ''; $('season').replaceChildren(); };
  $('league').onchange = () => { resetSeason(); show(); };
  $('season').onchange = e => { year = e.target.value; show(); };
  onPick('sport', value => changeSport(value));
  onPick('view', value => { view = value; press('view', view); show(); });
  onPick('every', value => save({ every: Number(value) }));
  onPick('theme', value => save({ theme: value }));
  $('auto').onchange = e => save({ auto: e.target.checked });
  $('badge').onchange = e => save({ badge: e.target.checked });
  $('tz').onchange = async e => { await save({ tz: e.target.value }); day = undefined; };
  $('openLeague').onchange = e => save({ league: e.target.value });
  $('openSport').onchange = async e => {
    const options = await leagueOptions(e.target.value).catch(() => []);
    save({ sport: e.target.value, league: options[0]?.[0] || '' });
  };
  const addTeam = () => {
    const input = $('addTeam').querySelector('input');
    const typed = input.value.trim();
    const name = [...teamNames].find(n => n.toLowerCase() === typed.toLowerCase()) || typed;
    input.value = '';
    suggestTeams();
    if (name && !settings.favourites.includes(name)) save({ favourites: [...settings.favourites, name] });
  };
  $('addTeam').oninput = suggestTeams;
  $('addTeam').onsubmit = e => { e.preventDefault(); addTeam(); };
  setInterval(showUpdated, 30000);
  // Runs after the control's own handler, so it sees the new state.
  for (const type of ['click', 'change']) document.addEventListener(type, () => sport && remember());
  $('out').addEventListener('scroll', () => sport && !current && remember());
  $('tz').options[0].text = `My time zone (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;

  const last = JSON.parse(localStorage.getItem('last') || '{}');
  store.get(['settings', 'cache', 'figures', 'photos']).then(saved => {
    photos = saved.photos || {};
    figures = saved.figures || {};
    settings = { ...DEFAULTS, ...saved.settings };
    cache = saved.cache || {};
    apply();
    restore(last);
  });
}
