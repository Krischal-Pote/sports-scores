importScripts('popup.js');

async function updateBadge() {
  const { settings = {} } = await chrome.storage.local.get('settings');
  let live = 0;
  if (settings.badge) {
    const { sport, league = 'eng.1' } = settings;
    try {
      const data = await (await fetch(API + (sport === 'cricket'
        ? '/site/v2/sports/cricket/scorepanel'
        : `/site/v2/sports/soccer/${league}/scoreboard`))).json();
      const events = sport === 'cricket'
        ? data.scores?.find(s => s.leagues[0].id === league)?.events
        : data.events;
      live = parseMatches(events || []).filter(m => m.state === 'in' && !m.pause).length;
    } catch {
      return;
    }
  }
  await chrome.action.setBadgeText({ text: live ? String(live) : '' });
}

chrome.alarms.onAlarm.addListener(updateBadge);
chrome.storage.onChanged.addListener(changes => { if (changes.settings) updateBadge(); });
chrome.alarms.get('badge').then(alarm => alarm || chrome.alarms.create('badge', { periodInMinutes: 1 }));
