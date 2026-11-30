// ponytail: ESPN's public JSON is unofficial (no key, no guarantee). If it breaks,
// switch to football-data.org (football) and cricketdata.org (cricket).
const API = 'https://site.api.espn.com/apis';

// Add more leagues here using ESPN's league codes.
const FOOTBALL = {
  'eng.1': 'England - Premier League', 'esp.1': 'Spain - La Liga', 'ita.1': 'Italy - Serie A',
  'ger.1': 'Germany - Bundesliga', 'fra.1': 'France - Ligue 1', 'uefa.champions': 'Champions League',
  'uefa.europa': 'Europa League', 'fifa.world': 'FIFA World Cup', 'ned.1': 'Netherlands - Eredivisie',
  'por.1': 'Portugal - Primeira Liga', 'usa.1': 'USA - MLS', 'bra.1': 'Brazil - Serie A',
  'arg.1': 'Argentina - Liga', 'ksa.1': 'Saudi Pro League', 'ind.1': 'India - Super League',
  'jpn.1': 'Japan - J League',
};

const COLUMNS = {
  soccer: { P: 'gamesPlayed', W: 'wins', D: 'ties', L: 'losses', GD: 'pointDifferential', Pts: 'points' },
  cricket: { M: 'matchesPlayed', W: 'matchesWon', L: 'matchesLost', D: 'matchesDraw', NRR: 'netrr', Pts: 'matchPoints' },
};

function parseTables(data, sport) {
  return (data.children || []).filter(g => g.standings?.entries?.length).map(group => {
    // T20 tables have net run rate, first-class tables have draws: show what exists.
    const columns = Object.entries(COLUMNS[sport]).filter(([, key]) =>
      group.standings.entries.some(entry => entry.stats.some(s => s.name === key)));
    return {
      name: group.name,
      head: ['#', 'Team', ...columns.map(([label]) => label)],
      rows: group.standings.entries
        .map(entry => {
          const stat = Object.fromEntries(entry.stats.map(s => [s.name, s.displayValue]));
          return [stat.rank ?? '', entry.team.displayName, ...columns.map(([, key]) => stat[key] ?? '-')];
        })
        .sort((a, b) => a[0] - b[0]),
    };
  });
}

// Results and live matches first (newest first), then fixtures (soonest first).
function parseMatches(events) {
  const matches = events.map(event => {
    const comp = event.competitions[0];
    const state = event.status.type.state; // pre | in | post
    return {
      date: event.date,
      state,
      status: event.status.summary || comp.status?.summary || event.status.type.shortDetail || '',
      teams: comp.competitors.map(c => ({
        name: c.team.displayName,
        score: state === 'pre' ? '' : c.score ?? '',
      })),
    };
  });
  const upcoming = m => m.state === 'pre';
  return matches.sort((a, b) => upcoming(a) - upcoming(b) ||
    (upcoming(a) ? 1 : -1) * (new Date(a.date) - new Date(b.date)));
}

if (typeof module !== 'undefined') module.exports = { parseTables, parseMatches };

if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  let cricket = []; // current cricket series from the score panel
  let latest = 0;   // ignores responses from an older selection

  const el = (tag, text = '', className = '') =>
    Object.assign(document.createElement(tag), { textContent: text, className });

  async function getJSON(path) {
    const res = await fetch(API + path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function loadLeagues() {
    let options;
    if ($('sport').value === 'soccer') {
      options = Object.entries(FOOTBALL);
    } else {
      const data = await getJSON('/site/v2/sports/cricket/scorepanel');
      cricket = data.scores || [];
      options = cricket.map(s => [s.leagues[0].id, s.leagues[0].name]);
    }
    $('league').replaceChildren(...options.map(([value, name]) => new Option(name, value)));
  }

  function renderTables(tables) {
    return tables.flatMap(t => {
      const table = el('table');
      [t.head, ...t.rows].forEach((row, i) => {
        const tr = table.insertRow();
        tr.append(...row.map(cell => el(i ? 'td' : 'th', cell)));
      });
      return [el('h3', t.name), table];
    });
  }

  function renderMatches(matches) {
    return matches.map(m => {
      const box = el('div', '', 'match');
      box.append(el('small', `${new Date(m.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} · ${m.status}`));
      for (const team of m.teams) {
        const line = el('div', '', 'team');
        line.append(el('span', team.name), el('strong', team.score));
        box.append(line);
      }
      return box;
    });
  }

  async function show() {
    const request = ++latest;
    const sport = $('sport').value;
    const id = $('league').value;
    const view = $('view').value;
    $('month').hidden = !(sport === 'soccer' && view === 'scores');
    $('out').textContent = 'Loading…';
    try {
      let nodes;
      if (!id) {
        nodes = [];
      } else if (view === 'table') {
        nodes = renderTables(parseTables(await getJSON(`/v2/sports/${sport}/${id}/standings`), sport));
      } else if (sport === 'soccer') {
        const month = $('month').value.replace('-', '');
        const data = await getJSON(`/site/v2/sports/soccer/${id}/scoreboard?limit=200&dates=${month}`);
        nodes = renderMatches(parseMatches(data.events || []));
      } else {
        const data = await getJSON('/site/v2/sports/cricket/scorepanel');
        const series = (data.scores || []).find(s => s.leagues[0].id === id);
        nodes = renderMatches(parseMatches(series?.events || []));
      }
      if (request !== latest) return;
      $('out').replaceChildren(...(nodes.length ? nodes : [el('p', 'Nothing to show for this selection.')]));
    } catch (err) {
      if (request === latest) $('out').textContent = `Could not load data (${err.message}).`;
    }
  }

  async function changeSport() {
    ++latest;
    $('league').replaceChildren();
    $('out').textContent = 'Loading…';
    try {
      await loadLeagues();
      await show();
    } catch (err) {
      $('out').textContent = `Could not load data (${err.message}).`;
    }
  }

  const now = new Date();
  $('month').value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  $('sport').onchange = changeSport;
  $('league').onchange = $('view').onchange = $('month').onchange = $('refresh').onclick = show;
  changeSport();
}
