// Server status page, shared by the Twenty One and Tiến Lên servers.
// index.js gathers the numbers (getStatusData) and passes them in with the
// game's details; this file only turns them into HTML.
// Styles come from tannerplayz.com/tp.css so the page matches the main site.

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatUptime(totalSeconds) {
  const d = Math.floor(totalSeconds / 86400);
  const h = Math.floor((totalSeconds % 86400) / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(' ');
}

// game: { name, path, maxPlayers, blurb, tags[] }
// data: { players, rooms: [{ code, players, started }], uptimeSeconds, activity: [{ time, msg }] }
function renderStatusPage(game, data) {
  const roomsHtml = data.rooms.length
    ? data.rooms.map((r, i) => `
          <div class="room${i === data.rooms.length - 1 ? ' last' : ''}">
            <span class="room-code">${escapeHtml(r.code)}</span>
            <span class="pill ${r.started ? 'pill-playing' : 'pill-waiting'}">${r.started ? 'PLAYING' : 'WAITING'}</span>
            <span>${r.players} / ${game.maxPlayers} players</span>
          </div>`).join('')
    : '<p class="empty">No public rooms right now.</p>';

  const activityHtml = data.activity.length
    ? data.activity.map(e => `
          <div class="log"><time datetime="${escapeHtml(e.time)}">--:--</time><span>${escapeHtml(e.msg)}</span></div>`).join('')
    : '<p class="empty">No recent activity.</p>';

  const tagsHtml = game.tags.map(t => `<span class="tp-tag">${escapeHtml(t)}</span>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(game.name)} Server · TannerPlayz</title>
  <meta name="description" content="Live server status for ${escapeHtml(game.name)} on TannerPlayz.">
  <meta name="theme-color" content="#0a0a14">
  <link rel="icon" type="image/svg+xml" href="https://tannerplayz.com/favicon.svg">
  <link rel="icon" type="image/png" sizes="32x32" href="https://tannerplayz.com/favicon-32.png">
  <link rel="apple-touch-icon" href="https://tannerplayz.com/apple-touch-icon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@600;800;900&family=Roboto+Mono:wght@400;500;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://tannerplayz.com/tp.css">
  <style>
    .page { padding-top: 24px; padding-bottom: 72px; display: flex; flex-direction: column; gap: 36px; }
    .back { align-self: flex-start; display: inline-flex; gap: 8px; text-decoration: none; font-size: 12px; letter-spacing: 2px; transition: color .15s, text-shadow .15s; }
    .back .arr { display: inline-block; transition: transform .2s ease; }
    .back:hover { color: #fff; text-shadow: 0 0 12px rgba(129, 140, 248, .9); }
    .back:hover .arr { transform: translateX(-5px); }
    .head { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-end; justify-content: space-between; }
    .head-text { display: flex; flex-direction: column; gap: 14px; }
    .live { display: flex; align-items: center; gap: 10px; font-size: 13px; letter-spacing: 3px; color: var(--tp-green); }
    .dot { width: 10px; height: 10px; border-radius: 50%; background: var(--tp-green); animation: pulse 1.8s ease-out infinite; }
    @keyframes pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(74, 222, 128, .6); } 50% { box-shadow: 0 0 0 7px rgba(74, 222, 128, 0); } }
    h1 { font-weight: 900; font-size: clamp(40px, 5.5vw, 72px); line-height: 1; }
    .chips { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 22px; }
    .chip { background: var(--tp-ivory); color: var(--tp-ink); border-radius: 12px; padding: 16px 20px; box-shadow: 0 10px 22px rgba(0, 0, 0, .5); display: flex; flex-direction: column; gap: 6px; }
    .chip:nth-child(1) { transform: rotate(-1.4deg); }
    .chip:nth-child(2) { transform: rotate(1.2deg); }
    .chip:nth-child(3) { transform: rotate(-.6deg); }
    .chip-label { font-size: 11px; letter-spacing: 2px; color: var(--tp-ink-soft); }
    .chip-value { font-family: var(--tp-font-display); font-weight: 900; font-size: 34px; }
    .cols { display: flex; flex-wrap: wrap; gap: 28px; align-items: flex-start; }
    .main-col { flex: 999 1 560px; min-width: 0; display: flex; flex-direction: column; gap: 24px; }
    .panel { padding: 22px 24px; display: flex; flex-direction: column; gap: 14px; }
    .panel h2 { font-weight: 900; font-size: 18px; }
    .room { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 0; border-bottom: 1px dashed #2f3060; font-size: 13px; }
    .room.last { border-bottom: none; }
    .room-code { font-family: var(--tp-font-display); font-weight: 800; letter-spacing: 3px; color: var(--tp-indigo-pale); }
    .pill { font-size: 10px; font-weight: 700; letter-spacing: 1px; padding: 3px 8px; border-radius: 4px; }
    .pill-playing { background: var(--tp-indigo); color: #fff; }
    .pill-waiting { border: 1.5px solid var(--tp-ivory); color: var(--tp-ivory); padding: 2px 8px; }
    .logs { background: var(--tp-bg-deep); }
    .log-head { display: flex; justify-content: space-between; align-items: baseline; }
    .log-head span { font-size: 11px; color: var(--tp-text-dim); }
    .log { display: flex; gap: 16px; font-size: 12px; padding: 6px 0; }
    .log time { color: var(--tp-indigo-light); flex: none; width: 96px; }
    .empty { font-size: 13px; color: var(--tp-text-dim); }
    .game { flex: 1 1 300px; transform: rotate(1.5deg); }
    .game .tp-card { padding: 38px 28px 26px; display: flex; flex-direction: column; gap: 14px; }
    .game h2 { font-weight: 900; font-size: 24px; }
    .game p { font-size: 13px; line-height: 1.7; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; }
    .game .tp-btn { text-align: center; }
    @media (max-width: 640px) { .page { padding-top: 16px; } .log time { width: 82px; } }
  </style>
</head>
<body>
  <div class="tp-stripe"></div>

  <header class="tp-wrap tp-header">
    <a class="tp-logo" href="https://tannerplayz.com" aria-label="TannerPlayz home">
      <span class="tp-logo-mark" aria-hidden="true">TP</span>
      <span class="tp-logo-word">TANNERPLAYZ</span>
    </a>
    <nav class="tp-nav" aria-label="Main">
      <a href="https://tannerplayz.com/games">GAMES</a>
      <a href="https://tannerplayz.com/about">ABOUT</a>
      <a href="https://servers.tannerplayz.com" aria-current="page">SERVERS</a>
      <a href="https://ko-fi.com/tannerplayz">KO-FI</a>
    </nav>
  </header>

  <main class="tp-wrap page">
    <a class="back" href="https://servers.tannerplayz.com"><span class="arr">←</span> ALL SERVERS</a>

    <div class="head">
      <div class="head-text">
        <div class="live"><span class="dot"></span>ONLINE · ACCEPTING CONNECTIONS</div>
        <h1 class="tp-glow">${escapeHtml(game.name.toUpperCase())}</h1>
        <p>Game server status</p>
      </div>
      <button class="tp-btn tp-btn-outline" type="button" onclick="location.reload()">REFRESH</button>
    </div>

    <div class="chips">
      <div class="chip tp-loose"><span class="chip-label">PUBLIC ROOMS</span><span class="chip-value">${data.rooms.length}</span></div>
      <div class="chip tp-loose"><span class="chip-label">PLAYERS ONLINE</span><span class="chip-value">${data.players}</span></div>
      <div class="chip tp-loose"><span class="chip-label">UPTIME</span><span class="chip-value">${formatUptime(data.uptimeSeconds)}</span></div>
    </div>

    <div class="cols">
      <div class="main-col">
        <section class="tp-panel panel" aria-labelledby="rooms-title">
          <h2 id="rooms-title">PUBLIC ROOMS</h2>
          <div>${roomsHtml}
          </div>
        </section>
        <section class="tp-panel panel logs" aria-labelledby="log-title">
          <div class="log-head"><h2 id="log-title">RECENT ACTIVITY</h2><span>Your local time</span></div>
          <div>${activityHtml}
          </div>
        </section>
      </div>

      <aside class="tp-sticker tp-sticker-hero game">
        <div class="tp-card">
          <h2>${escapeHtml(game.name.toUpperCase())}</h2>
          <p>${escapeHtml(game.blurb)}</p>
          <div class="tags">${tagsHtml}</div>
          <a class="tp-btn tp-btn-primary" href="https://tannerplayz.com/${game.path}">PLAY NOW →</a>
        </div>
        <span class="tp-peel" aria-hidden="true"></span>
      </aside>
    </div>

    <div style="border: 2px dashed var(--tp-line); border-radius: 14px; padding: 26px 30px; display: flex; flex-wrap: wrap; gap: 20px; align-items: center; justify-content: space-between">
      <div style="display: flex; flex-direction: column; gap: 6px">
        <h2 style="font-weight: 800; font-size: 20px">Keep the servers running</h2>
        <p style="font-size: 13px">Servers cost money to run, and every donation helps.</p>
      </div>
      <a class="tp-btn tp-btn-outline-bright" href="https://ko-fi.com/tannerplayz">SUPPORT ON KO-FI</a>
    </div>
  </main>

  <footer class="tp-footer">
    <div class="tp-wrap">
      <span>© ${new Date().getFullYear()} TANNERPLAYZ</span>
      <span>♠ ♥ ♦ ♣ BUILT FROM SCRATCH</span>
    </div>
  </footer>

  <script>
    // Show each log time in the viewer's own time zone.
    document.querySelectorAll('time[datetime]').forEach(function (el) {
      var d = new Date(el.getAttribute('datetime'));
      if (!isNaN(d)) el.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    });
  </script>
</body>
</html>`;
}

module.exports = { renderStatusPage, formatUptime, escapeHtml };
