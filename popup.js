const API = 'https://site.api.espn.com/apis';

const FOOTBALL = {
  'eng.1': 'England - Premier League', 'esp.1': 'Spain - La Liga', 'ita.1': 'Italy - Serie A',
  'ger.1': 'Germany - Bundesliga', 'fra.1': 'France - Ligue 1', 'uefa.champions': 'Champions League',
  'uefa.europa': 'Europa League', 'fifa.world': 'FIFA World Cup', 'ned.1': 'Netherlands - Eredivisie',
  'por.1': 'Portugal - Primeira Liga', 'usa.1': 'USA - MLS', 'bra.1': 'Brazil - Serie A',
  'arg.1': 'Argentina - Liga', 'ksa.1': 'Saudi Pro League', 'ind.1': 'India - Super League',
  'jpn.1': 'Japan - J League',
};

const WTC = '19430';
const CRICKET_LEAGUES = { [WTC]: 'ICC World Test Championship', 8048: 'Indian Premier League', 23081: 'Nepal Premier League' };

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

function parseMatches(events) {
  const matches = events.map(event => {
    const comp = event.competitions[0];
    const state = event.status.type.state;
    const pause = state === 'in' &&
      /stumps|lunch|tea|dinner|innings break|rain|bad light/i.exec(event.status.type.description || '') ?
      event.status.type.description : '';
    const final = state === 'post' && (comp.description === 'Final' || event.season?.slug === 'final');
    return {
      id: event.id,
      date: event.date,
      state,
      pause,
      status: event.status.summary || comp.status?.summary || event.status.type.shortDetail || '',
      teams: comp.competitors.map(c => ({
        name: teamName(c.team),
        abbr: teamAbbr(c.team),
        logo: c.team.logo || '',
        score: state === 'pre' ? '' : c.score ?? '',
        winner: String(c.winner) === 'true',
        champion: final && String(c.winner) === 'true',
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

// Detail and leader data share one shape: [{ name, head, rows }], column 2 being the text column.
function parseDetail(data, sport) {
  if (sport === 'cricket') {
    const card = (c, name, head, row) => ({ name, head: ['#', ...head], rows: c.playerDetails.map((p, i) => [i + 1, ...row(p)]) });
    return [...(data.matchcards || [])]
      .sort((a, b) => a.inningsNumber - b.inningsNumber || a.headline.localeCompare(b.headline))
      .flatMap(c => {
        if (c.headline === 'Batting') {
          return [card(c, `${c.teamName} batting · ${c.runs ?? ''} ${c.total ?? ''}`, ['Batter', 'R', 'B', '4s', '6s'],
            p => [p.dismissal ? `${p.playerName} · ${p.dismissal}` : p.playerName, p.runs, p.ballsFaced, p.fours, p.sixes])];
        }
        if (c.headline === 'Bowling') {
          return [card(c, `${c.teamName} bowling`, ['Bowler', 'O', 'M', 'R', 'W'],
            p => [p.playerName, p.overs, p.maidens, p.conceded, p.wickets])];
        }
        return [];
      });
  }
  const events = (data.keyEvents || []).filter(e => e.scoringPlay || /card/.test(e.type.type))
    .map(e => [e.clock?.displayValue || '', e.participants?.[0]?.athlete.displayName || e.shortText || '',
      e.type.text, e.team?.displayName || '']);
  const lineups = (data.rosters || []).map(r => ({
    name: `${r.team.displayName} lineup ${r.formation || ''}`,
    head: ['#', 'Player'],
    rows: (r.roster || []).filter(p => p.starter).map(p => [p.jersey || '', p.athlete.displayName]),
  }));
  return [{ name: 'Goals and cards', head: ['Min', 'Player', 'Event', 'Team'], rows: events }, ...lineups]
    .filter(t => t.rows.length);
}

function parseLeaders(data) {
  return (data.stats || []).filter(s => s.leaders?.length).map(s => ({
    name: s.displayName,
    head: ['#', 'Player', 'Team', s.abbreviation || s.displayName],
    rows: s.leaders.slice(0, 10).map((l, i) =>
      [i + 1, l.athlete.displayName, l.athlete.team?.abbreviation || '', l.value]),
  }));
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

if (typeof module !== 'undefined') module.exports = { parseDetail, parseLeaders, calendarFile, favouriteMatches, parseTables, parseMatches, splitScore, pinFavourites, countryFirst, chooseDay, newestSeason, addPercentage, championOf, leagueChampion, seasonOptions };

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const DEFAULTS = { favourites: [], sport: 'soccer', league: 'eng.1', auto: true, every: 1, badge: false, theme: 'dark', tz: '' };
  let settings = { ...DEFAULTS };
  let cache = {};
  let sport, view = 'scores', day, year = '', updatedAt, timer;
  let latest = 0;
  const teamNames = new Set();
  const opened = new Map(); // expanded match id -> last detail nodes, so refreshes keep it open

  const store = globalThis.chrome?.storage?.local || {
    get: async keys => Object.fromEntries(keys.map(k => [k, JSON.parse(localStorage.getItem(k) ?? 'null') ?? undefined])),
    set: async items => Object.entries(items).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))),
  };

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

  async function cached(key, load) {
    try {
      const data = await load();
      cache[key] = { data, at: Date.now() };
      cache = Object.fromEntries(Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 20));
      await store.set({ cache });
      return cache[key];
    } catch (error) {
      if (cache[key]) return { ...cache[key], error };
      throw error;
    }
  }

  const cricketPanel = () => cached('panel', async () => {
    const series = countryFirst((await getJSON('/site/v2/sports/cricket/scorepanel')).scores || [])
      .filter(s => !CRICKET_LEAGUES[s.leagues[0].id]);
    const entry = s => ({ id: s.leagues[0].id, name: s.leagues[0].name, matches: parseMatches(s.events) });
    const countries = series.filter(isCountry).map(entry);
    const leagues = [WTC, '8048', '23081'].map(id => ({ id, name: CRICKET_LEAGUES[id], matches: [] }));
    return [...countries, ...leagues, ...series.filter(s => !isCountry(s)).map(entry)];
  });

  const seasonMatches = async (id, year) =>
    parseMatches((await getJSON(`/site/v2/sports/cricket/${id}/scoreboard?season=${year}`)).events || []);

  const inNewestSeason = async (id, load) =>
    newestSeason(await getJSON(`/v2/sports/cricket/${id}/standings`), load);

  async function leagueOptions(forSport) {
    if (forSport === 'soccer') return Object.entries(FOOTBALL).map(([id, name]) => [id, name.replace(' - ', ' · ')]);
    return (await cricketPanel()).data.map(s => [s.id, s.name]);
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
    // Past days fill the strip from the left; keep the selected day in view.
    const strip = $('dates');
    const anchor = strip.children[Math.max(days.findLastIndex(d => d <= today), 0)];
    const selected = strip.children[days.indexOf(chosen)];
    const edge = b => b.offsetLeft - strip.offsetLeft;
    const left = edge(anchor) + anchor.offsetWidth - strip.clientWidth;
    strip.scrollLeft = Math.max(Math.min(left, edge(selected)), edge(selected) + selected.offsetWidth - strip.clientWidth);
  }

  function teamBadge(team) {
    const badge = el('span', team.abbr.slice(0, 3), 'badge');
    if (team.logo) {
      const img = Object.assign(new Image(), { alt: '', src: team.logo });
      img.onload = () => { badge.classList.add('logo-img'); badge.replaceChildren(img); };
      img.onerror = () => {
        img.onerror = null;
        img.src = `icons/teams/${team.name.toLowerCase().replaceAll(' ', '-')}.png`;
      };
    }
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
      el('span', (settings.favourites.includes(team.name) ? '★ ' : '') + team.name, 'name'));
    if (team.champion) row.append(championMark());
    const [main, note] = splitScore(team.score);
    const score = el('span', main, 'score');
    if (note) score.append(el('small', note));
    row.append(score);
    return row;
  }

  const stateLabel = m => m.pause || (m.state === 'in' ? 'Live' : m.state === 'pre' ? 'Soon' : 'Result');
  const pill = (text, m) => el('span', text, m.state === 'in' && !m.pause ? 'pill live' : 'pill');

  function footballCard(m) {
    const when = box('when', ...(m.state === 'pre' ? [el('strong', time(m.date))] : [pill(m.status, m), el('span', time(m.date))]));
    return matchCard(m, 'soccer', 'match', when, box('teams', ...m.teams.map(t => teamRow(t, m))));
  }

  function dataTable({ head, rows }) {
    const table = el('table');
    [head, ...rows].forEach((row, i) => {
      const tr = table.insertRow();
      tr.append(...row.map(cell => el(i ? 'td' : 'th', cell)));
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

  // sport and league come from the match itself in "My teams", otherwise from the current pickers.
  function matchCard(m, forSport, className, ...content) {
    const card = el('details', '', 'card');
    const summary = el('summary', '', className);
    summary.append(...content);
    const detail = box('detail');
    card.append(summary, detail);
    const league = m.league || $('league').value;
    const key = `${forSport}/${league}/${m.id}`;
    const load = async () => {
      const extra = m.state === 'pre' ? [calendarLink(m, forSport)] : [];
      detail.replaceChildren(...opened.get(key) || [...extra, el('p', 'Loading…')]);
      try {
        const path = `/site/v2/sports/${forSport}/${league}/summary?event=${m.id}`;
        const tables = parseDetail(await getJSON(path), forSport);
        const nodes = [...extra, ...(tables.length ? dataTables(tables) : [el('p', 'No match details yet.')])];
        if (opened.has(key)) opened.set(key, nodes);
        detail.replaceChildren(...nodes);
      } catch (error) {
        detail.replaceChildren(...extra, el('p', `Could not load details (${error.message}). Close and reopen to retry.`));
      }
    };
    card.ontoggle = () => {
      if (!card.open) return opened.delete(key);
      if (!opened.has(key)) opened.set(key, null);
      load();
    };
    card.open = opened.has(key);
    return card;
  }

  function datedCard(m) {
    const forSport = m.sport || 'cricket';
    const football = forSport === 'soccer';
    const when = [format(m.date, { weekday: 'short', day: 'numeric', month: 'short' }), time(m.date), m.leagueName];
    const content = [
      box('meta', el('span', when.filter(Boolean).join(' · ')), pill(football && m.state !== 'pre' ? m.status : stateLabel(m), m)),
      box('teams', ...m.teams.map(t => teamRow(t, m)))];
    if (!football && m.state !== 'pre' && m.status) {
      content.push(el('div', (m.state === 'post' ? '✓ ' : '') + m.status.replace(/\bwkts?\b/, 'wickets'), 'result'));
    }
    return matchCard(m, forSport, '', ...content);
  }

  const heading = (text, aside = '') => box('title', el('span', text), el('small', aside));

  function renderFootball(matches) {
    const first = dayKey(addDays(-14)), last = dayKey(addDays(14));
    const days = [...new Set(matches.map(m => dayKey(m.date)))].filter(d => d >= first && d <= last).sort();
    const chosen = chooseDay(days, day, dayKey(addDays(0)));
    renderDates(days, chosen);
    if (!chosen) return [el('p', 'No matches in the last or next two weeks.')];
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
    return sections.length ? sections : [el('p', 'No matches in this series right now.')];
  }

  function renderMine({ matches, failed }) {
    if (!settings.favourites.length) return [el('p', 'Add favourite teams in Settings to see their matches here.')];
    const nodes = matches.length ? renderSections(matches) : [el('p', 'No matches for your teams in the last week or next two weeks.')];
    return failed ? [el('p', 'Some competitions could not be loaded.'), ...nodes] : nodes;
  }

  const renderLeaders = tables => tables.length ? dataTables(tables) : [el('p', 'No player stats for this competition.')];

  function renderTables({ tables, seasons, year: shown }) {
    $('season').replaceChildren(...seasons.map(([value, label]) => new Option(label, value)));
    $('season').value = shown;
    $('seasonPick').hidden = seasons.length < 2;
    if (!tables.length) return [el('p', 'No points table for this competition.')];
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
    return {
      matches: parseOrder(favouriteMatches(loaded.flatMap(r => r.value), settings.favourites)),
      failed: loaded.length < results.length,
    };
  }

  async function fetchView(id) {
    if (sport === 'mine') {
      if (!settings.favourites.length) return { data: { matches: [] }, at: Date.now() };
      return cached(`mine/${settings.favourites}`, fetchMine);
    }
    if (view === 'leaders') {
      return cached(`leaders/${id}`, async () => parseLeaders(await getJSON(`/site/v2/sports/soccer/${id}/statistics`)));
    }
    if (view === 'table') {
      return cached(`seasons/${sport}/${id}/${year}`, () => fetchTables(id, year));
    }
    if (sport === 'cricket' && CRICKET_LEAGUES[id]) {
      return cached(`season/${id}`, () => inNewestSeason(id, year => seasonMatches(id, year)));
    }
    if (sport === 'cricket') {
      const panel = await cricketPanel();
      return { ...panel, data: panel.data.find(s => s.id === id)?.matches || [] };
    }
    const months = monthsFor([-15, 0, 15]);
    return cached(`scores/${id}/${months}`, () => footballMatches(id, months));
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

  async function show(quiet = false) {
    const request = ++latest;
    const mine = sport === 'mine';
    const id = mine ? 'mine' : $('league').value;
    $('pickers').hidden = mine;
    $('leadersTab').hidden = sport !== 'soccer';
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
      const { data, at, error } = id ? await fetchView(mine ? id : $('league').value) : { data: [], at: Date.now() };
      if (request !== latest) return;
      const render = mine ? renderMine : view === 'table' ? renderTables : view === 'leaders' ? renderLeaders :
        sport === 'soccer' ? renderFootball : renderSections;
      if (!mine && view === 'scores') data.forEach(m => m.teams.forEach(t => teamNames.add(t.name)));
      const top = $('out').scrollTop;
      $('out').replaceChildren(...render(data));
      $('out').scrollTop = quiet ? top : 0;
      updatedAt = at;
      showUpdated();
      showOffline(error, at);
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
    if (sport !== 'soccer' && view === 'leaders') { view = 'scores'; press('view', view); }
    ++latest;
    $('league').replaceChildren();
    try {
      if (sport !== 'mine') await fillLeagues($('league'), sport, league);
    } catch { /* show() retries and reports the error */ }
    await show();
  }

  function apply() {
    document.documentElement.dataset.theme = settings.theme;
    clearInterval(timer);
    if (settings.auto) timer = setInterval(() => show(true), settings.every * 60000);
  }

  async function save(change) {
    Object.assign(settings, change);
    await store.set({ settings });
    apply();
    renderSettings();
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
      const chip = el('button', `★ ${name} ×`, 'chip');
      chip.type = 'button';
      chip.setAttribute('aria-label', `Remove ${name}`);
      chip.onclick = () => save({ favourites: settings.favourites.filter(f => f !== name) });
      return chip;
    }));
    $('teamNames').replaceChildren(...[...teamNames].sort().map(name => new Option(name)));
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
  $('refresh').onclick = $('retry').onclick = () => show();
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
  $('addTeam').onsubmit = e => {
    e.preventDefault();
    const input = e.target.querySelector('input');
    const typed = input.value.trim();
    const name = [...teamNames].find(n => n.toLowerCase() === typed.toLowerCase()) || typed;
    input.value = '';
    if (name && !settings.favourites.includes(name)) save({ favourites: [...settings.favourites, name] });
  };
  setInterval(showUpdated, 30000);
  $('tz').options[0].text = `My time zone (${Intl.DateTimeFormat().resolvedOptions().timeZone})`;

  store.get(['settings', 'cache']).then(saved => {
    settings = { ...DEFAULTS, ...saved.settings };
    cache = saved.cache || {};
    apply();
    press('view', view);
    changeSport(settings.sport, settings.league);
  });
}
