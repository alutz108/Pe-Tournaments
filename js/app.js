/* PE Tournaments — rosters, random teams and tournament brackets. Data saves in this browser. */
(function () {
  'use strict';

  const B = window.Bracket;
  const BYE = B.BYE;
  const STORE_KEY = 'peTournaments.v1';
  const COLORS = ['#e63946', '#1d4ed8', '#16a34a', '#eab308', '#7c3aed', '#0d9488', '#db2777', '#65a30d', '#ea580c', '#1e3a8a', '#92400e', '#475569'];
  const TEAM_NAMES = ['Red Rockets', 'Blue Blazers', 'Green Gators', 'Gold Gophers', 'Purple Panthers', 'Teal Tigers', 'Pink Pythons', 'Lime Lightning', 'Orange Owls', 'Navy Knights', 'Brown Bears', 'Gray Wolves'];
  const TYPE_LABEL = { single: 'Single Elimination', double: 'Double Elimination', rr: 'Round Robin', pools: 'Pool Play + Bracket', season: 'Season', koc: 'King of the Court' };
  const TROPHY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/></svg>';

  /* ---------- Storage ---------- */
  function blank() { return { version: 1, classes: [], tournaments: [], lastClassId: null }; }
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && Array.isArray(s.classes) && Array.isArray(s.tournaments)) return s;
      }
    } catch (e) { /* fall through */ }
    return blank();
  }
  let state = load();
  const ui = { classId: state.lastClassId, sel: null, newT: null, showNew: false, lastKey: '' };

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      const el = document.getElementById('saved');
      if (el) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
    } catch (e) {
      toast('Could not save in this browser. Use Backup → Export so you don’t lose anything.');
    }
  }
  function commit() { save(); render(); }

  /* ---------- Helpers ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  const getClass = id => state.classes.find(c => c.id === id);
  const getTour = id => state.tournaments.find(t => t.id === id);
  const today = () => new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const isoDate = () => new Date().toISOString().slice(0, 10);
  const fmtDate = ts => new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  function defaultTeam(i) {
    return { name: TEAM_NAMES[i % TEAM_NAMES.length] + (i >= TEAM_NAMES.length ? ' ' + (Math.floor(i / TEAM_NAMES.length) + 1) : ''), color: COLORS[i % COLORS.length] };
  }
  function ensureClass(c) {
    c.students = c.students || [];
    c.absent = c.absent || [];
    c.teams = c.teams || [];
    c.tm = c.tm || { mode: 'count', value: 4 };
    return c;
  }
  function currentClass() {
    let c = getClass(ui.classId) || state.classes[0];
    if (c) { ui.classId = c.id; ensureClass(c); }
    return c;
  }
  // Typed-in player list for Team Maker (no class roster needed).
  function quickList() {
    if (!state.quick) state.quick = { id: 'quick', name: 'Typed names', text: '', students: [], tm: { mode: 'count', value: 2 } };
    return ensureClass(state.quick);
  }
  const tmSource = () => state.tmSource || 'quick';
  function tmClass() { return tmSource() === 'quick' ? quickList() : currentClass(); }
  function parseNames(text) {
    const seen = new Set();
    const names = [];
    let dup = 0;
    text.split(/\r?\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).forEach(n => {
      if (seen.has(n.toLowerCase())) dup++;
      else { seen.add(n.toLowerCase()); names.push(n); }
    });
    return { names, dup };
  }
  function countText(text) {
    const { names, dup } = parseNames(text);
    return `<strong>${plural(names.length, 'name')}</strong>${dup ? ` · ${plural(dup, 'duplicate')} will be skipped` : ''}`;
  }
  function gutterText(text) {
    let n = 0;
    const seen = new Set();
    return text.split('\n').map(l => {
      const name = l.replace(/\s+/g, ' ').trim().toLowerCase();
      if (!name) return '';
      if (seen.has(name)) return '–'; // duplicate, not counted
      seen.add(name);
      return ++n;
    }).join('\n') || ' ';
  }
  // Textarea with line numbers on the left and a live name count underneath.
  function numberedBox(id, value, rows, placeholder) {
    return `
      <div class="numbox" style="--rows:${rows}">
        <pre class="gutter" aria-hidden="true">${gutterText(value)}</pre>
        <textarea id="${id}" class="numbered" wrap="off" rows="${rows}" placeholder="${placeholder}" spellcheck="false">${esc(value)}</textarea>
      </div>
      <div class="numcount" id="${id}Count">${countText(value)}</div>`;
  }
  function updateNumbered(el) {
    const box = el.closest('.numbox');
    box.querySelector('.gutter').textContent = gutterText(el.value);
    box.querySelector('.gutter').scrollTop = el.scrollTop;
    const cnt = document.getElementById(el.id + 'Count');
    if (cnt) cnt.innerHTML = countText(el.value);
  }
  function previewText(n, tm) {
    const k = teamCount(n, tm.mode, tm.value);
    if (!k) return '';
    const lo = Math.floor(n / k), hi = Math.ceil(n / k);
    return `→ ${plural(k, 'team')} of ${lo === hi ? lo : lo + '–' + hi}`;
  }

  // Team name made from players' first names, e.g. "Jordan/Bustin".
  function playerTeamName(members, all) {
    const first = n => n.split(' ')[0];
    const counts = {};
    all.forEach(n => { const f = first(n).toLowerCase(); counts[f] = (counts[f] || 0) + 1; });
    const short = n => {
      const parts = n.split(' ');
      if (counts[parts[0].toLowerCase()] > 1 && parts.length > 1) return parts[0] + ' ' + parts[parts.length - 1][0] + '.';
      return parts[0];
    };
    const names = members.map(short);
    return names.length <= 3 ? names.join('/') : names.slice(0, 3).join('/') + ` +${names.length - 3}`;
  }
  function applyNaming(c) {
    c.teams.forEach((t, i) => {
      if (c.tm.naming === 'players') t.name = t.members.length ? playerTeamName(t.members, c.students) : defaultTeam(i).name;
    });
  }

  function pageHead(title, sub, right) {
    return `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${right || ''}</div>`;
  }
  function emptyState(title, text, btn) {
    return `<div class="empty"><h3>${title}</h3><p>${text}</p>${btn || ''}</div>`;
  }
  const pill = (team, extra) => team ? `<span class="pill" style="--c:${team.color}"><i></i>${esc(team.name)}${extra || ''}</span>` : '';

  let toastTimer;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }
  function celebrate(colors) {
    const pal = colors && colors.length ? colors.concat(['#fbbf24', '#ffffff', '#e85d04']) : COLORS;
    for (let i = 0; i < 120; i++) {
      const p = document.createElement('span');
      p.className = 'confetti';
      p.style.left = Math.random() * 100 + 'vw';
      p.style.background = pal[i % pal.length];
      p.style.animationDuration = 2.2 + Math.random() * 2 + 's';
      p.style.animationDelay = Math.random() * 0.6 + 's';
      p.style.transform = `rotate(${Math.random() * 360}deg)`;
      document.body.appendChild(p);
      setTimeout(() => p.remove(), 5000);
    }
  }
  function download(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  /* ---------- Routing ---------- */
  function parseHash() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    return { view: parts[0] || '', id: decodeURIComponent(parts[1] || '') };
  }
  function go(h) { if (location.hash === h) render(); else location.hash = h; }

  function render() {
    const { view, id } = parseHash();
    let v = view || (state.tournaments.length ? 'play' : 'classes');
    const main = document.getElementById('main');
    const key = v + '/' + id;
    const scrolls = key === ui.lastKey ? [...main.querySelectorAll('.bracket-scroll')].map(e => e.scrollLeft) : [];
    ui.lastKey = key;
    if (v !== 't') document.body.classList.remove('present');

    let html;
    if (v === 'classes') html = viewClasses();
    else if (v === 'teams') html = viewTeams();
    else if (v === 't') html = viewTournament(id);
    else if (v === 'backup') html = viewBackup();
    else { v = 'play'; html = viewPlay(); }
    main.innerHTML = html;

    document.querySelectorAll('.nav a').forEach(a => a.classList.toggle('active', a.dataset.view === (v === 't' ? 'play' : v)));
    main.querySelectorAll('.bracket-scroll').forEach((e, i) => { if (scrolls[i]) e.scrollLeft = scrolls[i]; });
    fitBrackets();
  }

  // Shrink a wide bracket so the whole thing fits on screen (when "Fit to screen" is on).
  function fitBrackets() {
    const t = parseHash().view === 't' ? curTour() : null;
    const on = t && t.type !== 'rr' && t.fit !== false;
    document.querySelectorAll('.bracket-scroll').forEach(sc => {
      const br = sc.querySelector('.bracket');
      if (!br) return;
      br.style.zoom = '';
      if (!on) return;
      const scale = Math.min(1, (sc.clientWidth - 8) / br.scrollWidth);
      if (scale < 1) br.style.zoom = Math.max(0.45, scale).toFixed(3);
    });
  }
  window.addEventListener('resize', () => fitBrackets());
  document.addEventListener('fullscreenchange', () => setTimeout(fitBrackets, 100));

  /* ---------- Classes view ---------- */
  function viewClasses() {
    const c = currentClass();
    const list = state.classes.map(k => `
      <button class="list-item ${k === c ? 'active' : ''}" data-act="pickClass" data-id="${k.id}">
        <span>${esc(k.name)}</span><small>${plural(k.students.length, 'student')}</small>
      </button>`).join('');
    const steps = !state.classes.length ? `
      <div class="steps">
        <div class="step"><b>1</b><strong>Add a class</strong><span>Like “Period 3” or “Block B”.</span></div>
        <div class="step"><b>2</b><strong>Paste your roster</strong><span>One student per line.</span></div>
        <div class="step"><b>3</b><strong>Make teams</strong><span>Random teams in one tap.</span></div>
        <div class="step"><b>4</b><strong>Run the tournament</strong><span>It saves as you go.</span></div>
      </div>` : '';
    return pageHead('Classes & Rosters', 'Add a class, then paste in your students. You can copy a column of names straight from a spreadsheet.') + steps + `
      <div class="split">
        <aside class="panel">
          <h2>Your classes</h2>
          <div class="list">${list || '<p class="muted">No classes yet.</p>'}</div>
          <label class="label" for="newClassName">New class</label>
          <div class="add-row">
            <input id="newClassName" placeholder="e.g. Period 3" data-enter="addClass" maxlength="40" autocomplete="off">
            <button class="btn primary" data-act="addClass">Add</button>
          </div>
        </aside>
        <section class="panel">${c ? classEditor(c) : emptyState('Add your first class', 'Type a class name on the left, like “Period 3”, then press Add.')}</section>
      </div>`;
  }
  function classEditor(c) {
    const chips = c.students.map((s, i) => `<span class="chip"><b class="num">${i + 1}</b>${esc(s)}<button class="x" title="Remove" aria-label="Remove ${esc(s)}" data-act="removeStudent" data-i="${i}">×</button></span>`).join('');
    return `
      <div class="editor-head">
        <input class="title-input" value="${esc(c.name)}" data-change="renameClass" aria-label="Class name" maxlength="40">
        <span class="count">${plural(c.students.length, 'student')}</span>
      </div>
      <label class="label" for="namesBox">Add students — one name per line</label>
      ${numberedBox('namesBox', '', 6, 'Jordan Smith&#10;Avery Lee&#10;Sam Patel')}
      <div class="row wrap">
        <button class="btn primary" data-act="addStudents">Add students</button>
        <span class="hint">Names already on the roster are skipped automatically.</span>
      </div>
      <div class="chips">${chips || '<p class="muted">No students yet.</p>'}</div>
      <div class="row wrap" style="margin-top:22px">
        ${c.students.length ? '<a class="btn" href="#/teams">Make teams →</a>' : ''}
        ${c.students.length > 1 ? '<button class="btn ghost" data-act="sortStudents">Sort A–Z</button>' : ''}
        <span class="spacer"></span>
        ${c.students.length ? '<button class="btn danger" data-act="clearStudents">Clear roster</button>' : ''}
        <button class="btn danger" data-act="deleteClass">Delete class</button>
      </div>`;
  }

  /* ---------- Team Maker ---------- */
  function teamCount(n, mode, value) {
    if (!n) return 0;
    if (mode === 'count') return Math.max(1, Math.min(value, n));
    return Math.max(1, Math.round(n / value));
  }
  function viewTeams() {
    const quick = tmSource() === 'quick';
    const sourceToggle = `
      <div class="seg" role="group" aria-label="Where the players come from">
        <button class="${quick ? 'on' : ''}" data-act="tmSource" data-v="quick">Type names</button>
        <button class="${!quick ? 'on' : ''}" data-act="tmSource" data-v="class">From a class roster</button>
      </div>`;
    if (!quick && !state.classes.length) {
      return pageHead('Team Maker', 'Make random teams from a class roster or from names you type in.', sourceToggle) + `<section class="panel">${emptyState('No classes yet', 'Add a class and its roster first, or switch to “Type names” to just type in who’s playing.', '<a class="btn primary" href="#/classes">Go to Classes</a> <button class="btn ghost" data-act="tmSource" data-v="quick">Type names instead</button>')}</section>`;
    }
    const c = tmClass();
    const absent = new Set(c.absent);
    const present = c.students.filter(s => !absent.has(s));
    const onTeam = new Set(c.teams.flatMap(t => t.members));
    const pool = c.teams.length ? present.filter(s => !onTeam.has(s)) : [];
    const sel = ui.sel;
    const previewTxt = previewText(present.length, c.tm);

    const classOpts = state.classes.map(k2 => `<option value="${k2.id}" ${k2 === c ? 'selected' : ''}>${esc(k2.name)}</option>`).join('');
    const att = c.students.map(s => `<button class="att ${absent.has(s) ? 'out' : ''}" data-act="toggleAbsent" data-name="${esc(s)}" title="Tap to mark ${absent.has(s) ? 'here' : 'absent'}">${esc(s)}</button>`).join('');

    const teams = c.teams.map((t, i) => `
      <div class="team-card ${ui.fresh ? 'fresh' : ''}" style="--c:${t.color};animation-delay:${i * 50}ms">
        <div class="team-top">
          <button class="swatch" data-act="cycleColor" data-ti="${i}" title="Change color" aria-label="Change color"></button>
          <input value="${esc(t.name)}" data-change="renameTeam" data-ti="${i}" maxlength="30" aria-label="Team name">
          <span class="count">${c.tm.balance ? `<span class="skill" title="Team skill total">★ ${t.members.reduce((a, m) => a + rating(c, m), 0)}</span> ` : ''}${t.members.length}</span>
        </div>
        <div class="members">${t.members.map(m => `<button class="member ${sel && sel.name === m ? 'sel' : ''}" data-act="selectPlayer" data-ti="${i}" data-name="${esc(m)}">${esc(m)}</button>`).join('') || '<span class="hint">No players</span>'}</div>
        ${sel && String(sel.ti) !== String(i) ? `<button class="btn ghost small move" data-act="movePlayer" data-ti="${i}">Move ${esc(sel.name)} here</button>` : ''}
      </div>`).join('');

    const poolHtml = c.teams.length && (pool.length || (sel && sel.ti !== 'pool')) ? `
      <div class="pool">
        <h3>Not on a team${pool.length ? ` (${pool.length})` : ''}</h3>
        <div class="members">${pool.map(m => `<button class="member ${sel && sel.name === m ? 'sel' : ''}" data-act="selectPlayer" data-ti="pool" data-name="${esc(m)}">${esc(m)}</button>`).join('')}</div>
        ${sel && sel.ti !== 'pool' ? `<button class="btn ghost small move" data-act="movePlayer" data-ti="pool">Take ${esc(sel.name)} off their team</button>` : ''}
        ${pool.length ? '<p class="hint">Late arrival? Tap their name, then tap “Move here” on a team.</p>' : ''}
      </div>` : '';

    const playersPanel = quick ? `
        <section class="panel">
          <h2>Who’s playing? <small>type one name per line</small></h2>
          ${numberedBox('quickNames', c.text || '', 10, 'Jordan&#10;Avery&#10;Sam&#10;Riley')}
          ${c.text ? '<div class="row"><button class="btn ghost small" data-act="clearQuick">Clear names</button></div>' : ''}
        </section>` : !c.students.length
      ? `<section class="panel">${emptyState('This class has no students', 'Add a roster first.', '<a class="btn primary" href="#/classes">Add students</a>')}</section>`
      : `
        <section class="panel">
          <h2>Who’s here today? <small>${present.length} here${absent.size ? `, ${absent.size} absent` : ''} · tap a name to mark absent</small></h2>
          <div class="att-grid">${att}</div>
          ${absent.size ? '<div class="row"><button class="btn ghost small" data-act="allPresent">Everyone’s here</button></div>' : ''}
        </section>`;

    return pageHead('Team Maker', quick ? 'Type in who’s playing, choose how to split them up, and make random teams.' : 'Mark who’s here, choose how to split them up, and make random teams.', `
        <div class="row wrap" style="margin:0">${sourceToggle}${quick ? '' : `<select data-change="pickClassSel" aria-label="Class" style="width:auto;min-width:200px">${classOpts}</select>`}</div>`) + `
      <div class="stack">
        ${playersPanel}
        ${!quick && !c.students.length ? '' : `
        <section class="panel">
          <h2>Build teams</h2>
          <div class="tm-controls">
            <div class="seg" role="group" aria-label="Split by">
              <button class="${c.tm.mode === 'count' ? 'on' : ''}" data-act="tmMode" data-mode="count">Number of teams</button>
              <button class="${c.tm.mode === 'size' ? 'on' : ''}" data-act="tmMode" data-mode="size">Players per team</button>
            </div>
            <div class="stepper">
              <button data-act="tmStep" data-d="-1" aria-label="Fewer">−</button>
              <output>${c.tm.value}</output>
              <button data-act="tmStep" data-d="1" aria-label="More">+</button>
            </div>
            <span class="preview" id="tmPreview">${previewTxt}</span>
          </div>
          <div class="tm-controls" style="margin-top:14px">
            <span class="tools-label">Team names</span>
            <div class="seg small" role="group" aria-label="Team names">
              <button class="${c.tm.naming !== 'players' ? 'on' : ''}" data-act="tmNaming" data-v="mascot">Fun names</button>
              <button class="${c.tm.naming === 'players' ? 'on' : ''}" data-act="tmNaming" data-v="players">Player names</button>
            </div>
            <span class="hint" style="margin:0">${c.tm.naming === 'players' ? 'Teams are named after their players, like “Jordan/Bustin”.' : 'Teams get names like “Red Rockets”.'}</span>
          </div>
          <div class="tm-controls" style="margin-top:14px">
            <label class="check-row" style="margin:0"><input type="checkbox" data-change="tmBalance" ${c.tm.balance ? 'checked' : ''}> Balance teams by skill</label>
            <span class="spacer"></span>
            <button class="btn primary big" data-act="generate" ${!quick && present.length < 2 ? 'disabled' : ''}>${c.teams.length ? '🎲 Reshuffle teams' : '🎲 Make random teams'}</button>
          </div>
          ${c.tm.balance ? `
            <div class="ratings">
              <h3>Rate players <small>1 = still learning · 2 = average · 3 = strong · everyone starts at 2</small></h3>
              ${present.length ? `<div class="rate-grid">${present.map(p => `
                <div class="rate-row"><span class="rname">${esc(p)}</span><span class="rate">${[1, 2, 3].map(n => `<button class="r${n} ${rating(c, p) === n ? 'on' : ''}" data-act="rate" data-name="${esc(p)}" data-v="${n}" aria-label="Rate ${esc(p)} ${n}">${n}</button>`).join('')}</span></div>`).join('')}</div>` : '<p class="hint">Add players above, then rate them here.</p>'}
              <p class="hint">Ratings are saved${quick ? '' : ' with this class'}, so you only need to set them once.</p>
            </div>` : ''}
        </section>
        ${c.teams.length ? `
          <div class="team-grid">${teams}</div>
          ${poolHtml}
          <p class="hint">Tap a team’s color dot to change it, or tap its name to rename. To swap someone, tap their name and then “Move here” on another team.</p>
          <div class="row wrap">
            <button class="btn primary big" data-act="startFromTeams" ${c.teams.length < 2 ? 'disabled' : ''}>Start a tournament with these teams →</button>
            <button class="btn ghost" data-act="clearTeams">Clear teams</button>
          </div>` : ''}
        `}
      </div>`;
  }

  /* ---------- Tournaments list + new form ---------- */
  function newDefaults() {
    return { name: '', type: 'single', typed: '', random: true, courts: state.lastCourts != null ? state.lastCourts : 2, pools: 2, advance: 2, ptype: 'single', twice: false, kocMax: 0, kocFlow: 'free' };
  }
  function defaultNewT() {
    const q = state.quick;
    if (tmSource() === 'quick' && q && q.teams && q.teams.length >= 2) {
      return Object.assign(newDefaults(), { classId: '', source: 'quick' });
    }
    const c = getClass(ui.classId) || state.classes[0];
    return Object.assign(newDefaults(), { classId: c ? c.id : '', source: 'auto' });
  }
  function newTeamsSource(nt) {
    const q = state.quick;
    if (nt.source === 'quick' && q && q.teams && q.teams.length >= 2) {
      return { kind: 'quick', c: null, teams: q.teams.map(t => ({ name: t.name, color: t.color, members: t.members.slice() })) };
    }
    const c = getClass(nt.classId);
    const useClass = nt.source !== 'typed' && c && c.teams && c.teams.length >= 2;
    if (useClass) return { kind: 'class', c, teams: c.teams.map(t => ({ name: t.name, color: t.color, members: t.members.slice() })) };
    const names = nt.typed.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    return { kind: 'typed', c, teams: names.map((name, i) => ({ name, color: COLORS[i % COLORS.length], members: [] })) };
  }
  const rrGames = n => (n * (n - 1)) / 2;
  function poolSizes(n, P) { return Array.from({ length: P }, (_, i) => Math.floor(n / P) + (i < n % P ? 1 : 0)); }
  function gamesText(type, n, nt) {
    if (n < 2) return '';
    if (type === 'single') return `${plural(n - 1, 'game')}`;
    if (type === 'double') return `${2 * n - 2}–${2 * n - 1} games`;
    if (type === 'pools') {
      const P = Math.max(1, Math.min(nt.pools, Math.floor(n / 2)));
      return `${poolSizes(n, P).reduce((a, k) => a + rrGames(k), 0)} pool games + playoffs`;
    }
    if (type === 'season') return `${rrGames(n) * (nt.twice ? 2 : 1)} season games + playoffs`;
    if (type === 'koc') return 'play as many games as you have time for';
    return `${plural(rrGames(n), 'game')}`;
  }
  function stepper(act, key, value, label) {
    return `<div class="stepper small"><button data-act="${act}" data-k="${key}" data-d="-1" aria-label="Fewer ${label}">−</button><output>${value}</output><button data-act="${act}" data-k="${key}" data-d="1" aria-label="More ${label}">+</button></div>`;
  }
  function formatOptions(nt, n) {
    const seg = (key, opts) => `<div class="seg small">${opts.map(([v, l]) => `<button class="${String(nt[key]) === String(v) ? 'on' : ''}" data-act="ntSet" data-k="${key}" data-v="${v}">${l}</button>`).join('')}</div>`;
    let html = '';
    if (nt.type === 'pools') {
      const P = Math.max(1, Math.min(nt.pools, Math.floor(n / 2)));
      const sizes = n >= 2 ? poolSizes(n, P) : [];
      html = `
        <div class="opt"><span class="tools-label">Pools</span>${stepper('ntStep', 'pools', nt.pools, 'pools')}<span class="hint">${sizes.length ? `${P} pools of ${Math.min(...sizes) === Math.max(...sizes) ? sizes[0] : Math.min(...sizes) + '–' + Math.max(...sizes)} teams` : ''}</span></div>
        <div class="opt"><span class="tools-label">Teams that advance from each pool</span>${stepper('ntStep', 'advance', nt.advance, 'teams advancing')}</div>
        <div class="opt"><span class="tools-label">Playoff bracket</span>${seg('ptype', [['single', 'Single elimination'], ['double', 'Double elimination']])}</div>
        <p class="hint">You can change how many advance before the playoffs start.</p>`;
    } else if (nt.type === 'season') {
      html = `
        <div class="opt"><span class="tools-label">Each team plays the others</span>${seg('twice', [[false, 'Once'], [true, 'Twice']])}</div>
        <p class="hint">Play the season over as many classes as you like. When you’re ready, pick how many teams make the playoffs.</p>`;
    } else if (nt.type === 'koc') {
      const free = (nt.kocFlow || 'free') === 'free';
      html = `
        <div class="opt"><span class="tools-label">How teams move</span>${seg('kocFlow', [['free', 'Free flow: challengers pick any court'], ['line', 'Take turns in one line']])}</div>
        <p class="hint">${free ? 'Each court has a king. Everyone else goes to whatever court they want and challenges. Every win counts, and you can seed a playoff from the leaderboard.' : 'Winners stay on, losers go to the back of one shared line, and the next team in line comes on.'}</p>
        <div class="opt"><span class="tools-label">Max wins in a row</span>${seg('kocMax', [[0, 'No limit'], [3, '3'], [5, '5'], [7, '7']])}</div>`;
    }
    return html ? `<div class="format-opts">${html}</div>` : '';
  }
  function newTournamentForm() {
    const nt = ui.newT || (ui.newT = defaultNewT());
    const src = newTeamsSource(nt);
    const n = src.teams.length;
    const c = src.c;
    const classOpts = state.classes.map(k => `<option value="${k.id}" ${k.id === nt.classId ? 'selected' : ''}>${esc(k.name)}</option>`).join('');
    let teamsHtml;
    const q = state.quick;
    const quickHasTeams = q && q.teams && q.teams.length >= 2;
    if (src.kind === 'class' || src.kind === 'quick') {
      teamsHtml = `
        <div class="team-preview">${src.teams.map(t => pill(t, ` <small>${t.members.length}</small>`)).join('')}</div>
        <p class="hint">These are the teams from Team Maker. <a href="#/teams">Change them</a> · <button class="link-btn" data-act="setSource" data-v="typed">type team names instead</button></p>`;
    } else {
      const classHasTeams = c && c.teams && c.teams.length >= 2;
      teamsHtml = `
        ${!c && quickHasTeams ? `<p class="hint" style="margin:0 0 8px"><button class="link-btn" data-act="setSource" data-v="quick">Use your Team Maker teams (${q.teams.length})</button> or type team names below.</p>` : ''}
        ${c && !classHasTeams ? `<p class="hint" style="margin:0 0 8px">${esc(c.name)} doesn’t have teams yet. <a href="#/teams">Make random teams</a> or type team names below.</p>` : ''}
        <textarea rows="5" data-bind="typed" data-rerender placeholder="One team per line, e.g.&#10;Red Rockets&#10;Blue Blazers&#10;Green Gators">${esc(nt.typed)}</textarea>
        ${classHasTeams ? `<p class="hint"><button class="link-btn" data-act="setSource" data-v="auto">Use the teams from Team Maker instead</button></p>` : ''}`;
    }
    const types = [
      ['single', 'Single Elimination', 'Lose once and you’re out. Fastest option.'],
      ['double', 'Double Elimination', 'Lose twice to be out. A losers bracket gives everyone a second chance.'],
      ['rr', 'Round Robin', 'Everyone plays everyone. Standings decide the winner. Best for 3–8 teams.'],
      ['pools', 'Pool Play + Bracket', 'Small round robin groups first, then the top teams play a playoff bracket.'],
      ['season', 'Season', 'A schedule played over several classes with standings, then playoffs.'],
      ['koc', 'King of the Court', 'Kings hold each court, challengers move court to court. Count wins, then seed a playoff.'],
    ].map(([v, title, d]) => `
      <button class="type-card ${nt.type === v ? 'on' : ''}" data-act="setType" data-v="${v}">
        <strong>${title}</strong><span>${d}</span>${n >= 2 ? `<em>${plural(n, 'team')} → ${gamesText(v, n, nt)}</em>` : ''}
      </button>`).join('');

    return `
      <section class="panel" style="margin-bottom:24px">
        <h2>New tournament</h2>
        <div class="form-grid">
          <div>
            <label class="label" for="ntName">Name</label>
            <input id="ntName" data-bind="name" value="${esc(nt.name)}" placeholder="${esc((c ? c.name + ' – ' : '') + today())}" maxlength="60">
          </div>
          <div>
            <label class="label" for="ntClass">Class</label>
            <select id="ntClass" data-bind="classId" data-rerender>
              ${classOpts}
              <option value="" ${!nt.classId ? 'selected' : ''}>No class — just type team names</option>
            </select>
          </div>
        </div>
        <label class="label">Teams ${n ? `<span class="muted">(${n})</span>` : ''}</label>
        ${teamsHtml}
        <label class="label">Format</label>
        <div class="type-grid">${types}</div>
        ${formatOptions(nt, n)}
        <div class="opt" style="margin-top:16px"><span class="tools-label">Courts</span>${stepper('ntStep', 'courts', nt.courts || (nt.type === 'koc' ? 1 : 'Off'), 'courts')}
          <span class="hint">${nt.type === 'koc' ? 'How many courts are running King of the Court at once.' : nt.courts ? 'Each game that’s ready gets a court. When a game ends, the next game moves onto that court.' : 'Turn on to have games assigned to courts.'}</span></div>
        <label class="check-row"><input type="checkbox" data-bind="random" ${nt.random ? 'checked' : ''}> Random seeding (shuffle who plays who)</label>
        <div class="row wrap" style="margin-top:20px">
          <button class="btn primary big" data-act="createTournament" ${n < 2 ? 'disabled' : ''}>Create tournament</button>
          ${state.tournaments.length ? '<button class="btn ghost" data-act="cancelNew">Cancel</button>' : ''}
          ${n < 2 ? '<span class="hint">You need at least 2 teams.</span>' : ''}
        </div>
      </section>`;
  }
  function summarize(t) {
    if (t.type === 'koc' && !t.playoff) {
      const board = kocBoard(t);
      const n = t.koc.games.length;
      return { res: {}, total: n, done: n, champ: t.koc.ended && board.length && board[0].w ? board[0].team.id : null };
    }
    const list = allMatches(t);
    const res = B.resolve(list);
    let total = 0, done = 0;
    list.forEach(m => {
      const r = res[m.id];
      if (m.bye || r.status === 'skipped') return;
      if (m.reset && r.status === 'waiting') return;
      total++;
      if (r.status === 'done') done++;
    });
    let champ = null;
    if (t.type === 'rr') { if (total && done === total) champ = standings(t, res)[0].team.id; }
    else if (t.type === 'pools' || t.type === 'season' || t.type === 'koc') champ = t.playoff ? B.champion(t.playoff.type, t.playoff.matches, res) : null;
    else champ = B.champion(t.type, t.matches, res);
    return { res, total, done, champ };
  }
  function viewPlay() {
    const showForm = ui.showNew || !state.tournaments.length;
    const sorted = state.tournaments.slice().sort((a, b) => b.updatedAt - a.updatedAt);
    const items = sorted.map(t => ({ t, s: summarize(t) }));
    const card = ({ t, s }) => {
      const champ = s.champ ? t.teams.find(x => x.id === s.champ) : null;
      const c = getClass(t.classId);
      const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
      return `
        <a class="tour-card" href="#/t/${t.id}">
          <div><span class="badge ${champ ? 'done' : ''}">${TYPE_LABEL[t.type]}</span></div>
          <h3>${esc(t.name)}</h3>
          <div class="meta">${c ? esc(c.name) + ' · ' : ''}${plural(t.teams.length, 'team')} · updated ${fmtDate(t.updatedAt)}</div>
          ${t.type === 'koc' ? '' : `<div class="progress ${champ ? 'full' : ''}"><span style="width:${champ ? 100 : pct}%"></span></div>`}
          <div class="foot">
            <span>${champ ? `${t.type === 'koc' ? '👑' : '🏆'} ${esc(champ.name)}` : t.type === 'koc' ? `${plural(s.done, 'game')} played` : `${s.done} of ${s.total} games played${t.playoff ? ' · playoffs' : ''}`}</span>
            <button class="link-btn" data-act="deleteTour" data-id="${t.id}">Delete</button>
          </div>
        </a>`;
    };
    const active = items.filter(x => !x.s.champ);
    const finished = items.filter(x => x.s.champ);
    let lists = '';
    if (active.length) lists += `<h2 class="group-title">In progress</h2><div class="tour-grid">${active.map(card).join('')}</div>`;
    if (finished.length) lists += `<h2 class="group-title">Finished</h2><div class="tour-grid">${finished.map(card).join('')}</div>`;
    return pageHead('Tournaments', state.tournaments.length ? 'Pick up where you left off, or start a new one.' : 'Set up your first tournament. Everything saves automatically.',
      !showForm ? '<button class="btn primary big" data-act="showNew">+ New tournament</button>' : '') +
      (showForm ? newTournamentForm() : '') + lists;
  }

  /* ---------- Shared helpers for every format ---------- */
  // Pool play / season tournaments keep their pool games in t.matches and the playoff bracket in t.playoff.
  function allMatches(t) { return t.playoff ? t.matches.concat(t.playoff.matches) : (t.matches || []); }
  function stageView(t, kind) {
    if (kind === 'playoff') return Object.assign({}, t, { type: t.playoff.type, matches: t.playoff.matches });
    return Object.assign({}, t, { type: 'rr' });
  }
  function viewFor(t, m) {
    if (t.playoff && t.playoff.matches.includes(m)) return stageView(t, 'playoff');
    if (t.type === 'pools' || t.type === 'season') return stageView(t, 'pool');
    return t;
  }
  function findMatch(t, id) { return allMatches(t).find(x => x.id === id); }

  /* Courts: each game that's ready to play gets a court; when it finishes, the next ready game takes that court. */
  const courtCount = t => t.courts || 0;
  function assignCourts(t) {
    if (t.type === 'koc' && !t.playoff) return;
    const C = courtCount(t);
    const list = allMatches(t);
    const res = B.resolve(list);
    const busy = new Set();
    list.forEach(m => {
      const st = res[m.id].status;
      if (st === 'done') return; // finished games remember where they were played
      if (C && st === 'ready' && m.court && m.court <= C && !busy.has(m.court)) busy.add(m.court);
      else delete m.court;
    });
    if (!C) return;
    list.forEach(m => {
      if (res[m.id].status !== 'ready' || m.court) return;
      for (let c = 1; c <= C; c++) if (!busy.has(c)) { m.court = c; busy.add(c); return; }
    });
  }

  /* Balanced teams: players rated 1–3 (default 2). */
  const rating = (c, name) => (c.ratings && c.ratings[name]) || 2;
  function makeTeams(c, present, k) {
    const teams = Array.from({ length: k }, () => ({ members: [], total: 0 }));
    if (!c.tm.balance) {
      shuffle(present.slice()).forEach((s, i) => { teams[i % k].members.push(s); teams[i % k].total += rating(c, s); });
      return teams;
    }
    // Strongest players first; each goes to the smallest team with the lowest skill total.
    const sorted = shuffle(present.slice()).sort((a, b) => rating(c, b) - rating(c, a));
    sorted.forEach(s => {
      const minCount = Math.min(...teams.map(t => t.members.length));
      const cands = teams.filter(t => t.members.length === minCount);
      const minTotal = Math.min(...cands.map(t => t.total));
      const pick = shuffle(cands.filter(t => t.total === minTotal))[0];
      pick.members.push(s);
      pick.total += rating(c, s);
    });
    return shuffle(teams);
  }

  /* King of the Court: winners stay, losers go to the back of the line. */
  function kocCourts(t) { return Math.max(1, Math.min(t.courts || 1, Math.floor(t.teams.length / 2))); }
  const kocFree = t => !!(t.koc && t.koc.flow === 'free');
  function kocInit(t, ids, maxStreak, flow) {
    t.koc = { flow: flow || 'free', queue: ids.slice(), on: [], games: [], streak: {}, best: {}, maxStreak: maxStreak || 0, ended: false };
    if (kocFree(t)) {
      // Free flow: start with random kings on each court; everyone else picks a court to challenge.
      const C = kocCourts(t);
      t.koc.on = ids.slice(0, C).map(id => [id, null]);
      t.koc.queue = [];
    }
    kocFill(t);
  }
  function kocFill(t) {
    const k = t.koc;
    const C = kocCourts(t);
    if (kocFree(t)) {
      while (k.on.length > C) k.on.pop();
      while (k.on.length < C) k.on.push([null, null]);
      return;
    }
    while (k.on.length > C) { const g = k.on.pop(); k.queue.unshift(...g.filter(Boolean)); }
    while (k.on.length < C) k.on.push([null, null]);
    k.on.forEach(g => { for (let s = 0; s < 2; s++) if (!g[s] && k.queue.length) g[s] = k.queue.shift(); });
  }
  function kocBoard(t) {
    const k = t.koc;
    const rows = new Map(t.teams.map(team => [team.id, { team, w: 0, l: 0, best: k.best[team.id] || 0 }]));
    rows.forEach(r => (r.gp = 0));
    k.games.forEach(g => { [g.a, g.b].forEach(id => { if (rows.get(id)) rows.get(id).gp++; }); });
    k.games.forEach(g => {
      const loser = g.w === g.a ? g.b : g.a;
      if (rows.get(g.w)) rows.get(g.w).w++;
      if (rows.get(loser)) rows.get(loser).l++;
    });
    return [...rows.values()].sort((x, y) => y.w - x.w || x.l - y.l || y.best - x.best || x.team.name.localeCompare(y.team.name));
  }

  // Pool games in play order: round 1 of every pool, then round 2 of every pool, and so on.
  function sortPoolGames(t) {
    t.matches.sort((a, b) => a.round - b.round || (a.pool || '').localeCompare(b.pool || '') || a.index - b.index);
  }

  /* ---------- Tournament view ---------- */
  function standings(t, res) { return standingsFor(t.teams, t.matches, res); }
  function standingsFor(teams, matches, res) {
    const rows = new Map(teams.map(team => [team.id, { team, p: 0, w: 0, l: 0, ti: 0, pf: 0, pa: 0 }]));
    matches.forEach(m => {
      const r = res[m.id];
      if (r.status !== 'done') return;
      const A = rows.get(r.a), Bq = rows.get(r.b);
      if (!A || !Bq) return;
      A.p++; Bq.p++;
      if (m.win === 'T') { A.ti++; Bq.ti++; }
      else { const W = m.win ? Bq : A, L = m.win ? A : Bq; W.w++; L.l++; }
      const sa = parseFloat(m.scores[0]), sb = parseFloat(m.scores[1]);
      if (!isNaN(sa) && !isNaN(sb)) { A.pf += sa; A.pa += sb; Bq.pf += sb; Bq.pa += sa; }
    });
    return [...rows.values()].map(r => Object.assign(r, { pts: r.w * 3 + r.ti, diff: r.pf - r.pa }))
      .sort((x, y) => y.pts - x.pts || y.diff - x.diff || y.w - x.w || x.team.name.localeCompare(y.team.name));
  }
  function structByeSrc(t, s) {
    if (!s) return false;
    if (s.t === 'bye') return true;
    if (s.t === 'team') return false;
    const m = t.matches.find(x => x.id === s.m);
    if (!m || !m.bye) return false;
    if (s.t === 'L') return true;
    return structByeSrc(t, m.src[0]) && structByeSrc(t, m.src[1]);
  }
  function srcLabel(t, s) {
    if (!s) return 'TBD';
    if (s.t === 'bye') return 'BYE';
    if (s.t === 'team') { const tm = t.teams.find(x => x.id === s.id); return tm ? tm.name : 'TBD'; }
    const m = t.matches.find(x => x.id === s.m);
    if (!m) return 'TBD';
    if (m.bye) {
      const real = m.src.find(x => !structByeSrc(t, x));
      return real ? srcLabel(t, real) : 'TBD';
    }
    return (s.t === 'W' ? 'Winner of Game ' : 'Loser of Game ') + m.num;
  }
  function roundTitle(t, br, round, maxR) {
    if (br === 'W' && round < 1) return 'Play-in';
    if (br === 'W') {
      const fromEnd = maxR - round;
      if (t.type === 'single') return fromEnd === 0 ? 'Final' : fromEnd === 1 ? 'Semifinals' : fromEnd === 2 ? 'Quarterfinals' : 'Round ' + round;
      return fromEnd === 0 ? 'Winners Final' : fromEnd === 1 ? 'Winners Semis' : 'Winners Round ' + round;
    }
    if (br === 'L') return round === maxR ? 'Losers Final' : 'Losers Round ' + round;
    if (br === 'GF') return round === 1 ? 'Championship' : 'Rematch (if needed)';
    return 'Round ' + round;
  }
  function matchCard(t, m, res, tm) {
    const r = res[m.id];
    const st = r.status;
    if (st === 'skipped') {
      return `<div class="match skipped"><div class="mhead"><span>Game ${m.num}</span></div><div class="skip-msg">Not needed. The undefeated team won the championship game.</div></div>`;
    }
    const playable = st === 'ready' || st === 'done';
    const rr = m.bracket === 'RR';
    const row = side => {
      const tid = side ? r.b : r.a;
      if (tid === undefined || tid === BYE || !tm[tid]) {
        return `<div class="slot empty"><span class="tname">${esc(tid === BYE ? 'BYE' : srcLabel(t, m.src[side]))}</span></div>`;
      }
      const team = tm[tid];
      const won = st === 'done' && m.win === side;
      const lost = st === 'done' && m.win !== side && m.win !== 'T';
      return `
        <div class="slot ${won ? 'win' : ''} ${lost ? 'lose' : ''}" style="--c:${team.color}">
          <button class="pick" data-act="pick" data-mid="${m.id}" data-side="${side}" ${playable ? '' : 'disabled'} title="${playable ? 'Tap if ' + esc(team.name) + ' won' : ''}">
            <span class="tname">${esc(team.name)}</span>${won ? '<span class="check">✓</span>' : ''}
          </button>
          <input class="score" inputmode="numeric" placeholder="–" value="${esc(m.scores[side])}" data-change="score" data-mid="${m.id}" data-side="${side}" aria-label="${esc(team.name)} score" ${playable ? '' : 'disabled'}>
        </div>`;
    };
    const tie = rr ? `<button class="tie ${m.win === 'T' ? 'on' : ''}" data-act="pick" data-mid="${m.id}" data-side="T">${m.win === 'T' ? 'Tie ✓' : 'Tie'}</button>` : '';
    const right = st === 'done' ? `<button class="undo" data-act="clearResult" data-mid="${m.id}" title="Clear this game">Clear</button>`
      : st === 'ready' ? (m.court ? `<span class="court-tag">Court ${m.court}</span>` : '<span class="ready-tag">Ready</span>') : '';
    return `<div class="match ${st}"><div class="mhead"><span>Game ${m.num}${m.playin ? ' · Play-in' : m.late ? ' · Late team' : ''}</span>${right}</div>${row(0)}${tie}${row(1)}</div>`;
  }
  const layoutOf = t => t.layout || 'mirror';
  function elimView(t, s, tm) {
    if (t.type === 'double' && layoutOf(t) === 'mirror') {
      // Winners bracket flows left → right, losers bracket flows right → left, championship in the middle.
      const g1 = t.matches.find(m => m.bracket === 'GF' && m.round === 1);
      const g2 = t.matches.find(m => m.bracket === 'GF' && m.round === 2);
      const center = `
        <div class="round center">
          <div class="round-title">🏆 Championship</div>
          <div class="round-body">
            <div>${matchCard(t, g1, s.res, tm)}
              <div class="ifneeded">Rematch if the losers bracket team wins</div>
              ${matchCard(t, g2, s.res, tm)}
            </div>
          </div>
        </div>`;
      const w = bracketCols(t, s, tm, 'W', 'win-col');
      const l = bracketCols(t, s, tm, 'L', 'lose-col').reverse();
      return `
        <section class="bracket-section">
          <div class="mirror-labels"><span>Winners Bracket →</span><span>← Losers Bracket</span></div>
          <div class="bracket-scroll"><div class="bracket mirror">${w.join('')}${center}${l.join('')}</div></div>
        </section>`;
    }
    const sections = t.type === 'single' ? [['W', '']] : [['W', 'Winners Bracket'], ['L', 'Losers Bracket'], ['GF', 'Championship']];
    return sections.map(([br, title]) => {
      const cols = bracketCols(t, s, tm, br, '');
      if (!cols.length) return '';
      return `<section class="bracket-section">${title ? `<h2 class="section-title">${title}</h2>` : ''}<div class="bracket-scroll"><div class="bracket">${cols.join('')}</div></div></section>`;
    }).join('');
  }
  function bracketCols(t, s, tm, br, cls) {
    {
      const ms = t.matches.filter(m => m.bracket === br);
      if (!ms.length) return [];
      const maxR = Math.max(...ms.map(m => m.round));
      const cols = [];
      // Losers bracket rounds that are all byes are hidden, so number the visible ones 1, 2, 3...
      const lbVisible = [];
      const roundsList = [...new Set(ms.map(m => m.round))].sort((a, b) => a - b);
      roundsList.forEach(r => { if (ms.some(m => m.round === r && !m.bye)) lbVisible.push(r); });
      for (const r of roundsList) {
        const rm = ms.filter(m => m.round === r).sort((a, b) => a.index - b.index);
        const vis = rm.filter(m => !m.bye);
        let extra = '';
        if (br === 'W' && r === 1) {
          const byes = rm.filter(m => m.bye).map(m => s.res[m.id].winner).filter(x => x && x !== BYE && tm[x]);
          if (byes.length) extra = `<div class="bye-note"><strong>Byes</strong>${byes.map(id => pill(tm[id])).join('')}<small>These teams skip to the next round.</small></div>`;
        }
        if (!vis.length && !extra) continue;
        const title = br === 'L' ? roundTitle(t, br, lbVisible.indexOf(r) + 1, lbVisible.length) : roundTitle(t, br, r, maxR);
        cols.push(`<div class="round ${cls}"><div class="round-title">${title}</div><div class="round-body">${vis.map(m => matchCard(t, m, s.res, tm)).join('')}${extra}</div></div>`);
      }
      return cols;
    }
  }
  function rrView(t, s, tm, opts) {
    opts = opts || {};
    const table = standings(t, s.res);
    const hasScores = t.matches.some(m => m.scores[0] !== '' || m.scores[1] !== '');
    const rows = table.map((r, i) => `
      <tr class="${i === 0 && r.p ? 'lead' : ''} ${opts.advance && i < opts.advance ? 'adv' : ''} ${opts.advance && i === opts.advance - 1 ? 'cutline' : ''}">
        <td class="rank">${i + 1}</td><td class="tn">${pill(r.team)}</td>
        <td>${r.w}</td><td>${r.l}</td><td>${r.ti}</td>${hasScores ? `<td>${r.diff > 0 ? '+' : ''}${r.diff}</td>` : ''}<td class="pts">${r.pts}</td>
      </tr>`).join('');
    const maxR = Math.max(0, ...t.matches.map(m => m.round));
    let rounds = '';
    for (let r = 1; r <= maxR; r++) {
      const ms = t.matches.filter(m => m.round === r);
      const playing = new Set(ms.flatMap(m => [m.src[0].id, m.src[1].id]));
      const out = t.teams.filter(x => !playing.has(x.id));
      rounds += `<div class="rr-round"><div class="round-title">${ms.some(m => m.catchup) ? 'Catch-up games' : 'Round ' + r}</div>${ms.map(m => matchCard(t, m, s.res, tm)).join('')}${out.length ? `<div class="sitout">Sitting out: ${out.map(x => esc(x.name)).join(', ')}</div>` : ''}</div>`;
    }
    return `
      ${opts.title ? `<h2 class="section-title big">${opts.title}</h2>` : ''}
      <div class="rr-layout">
        <section class="panel standings">
          <h2>Standings</h2>
          <table>
            <thead><tr><th></th><th style="text-align:left">Team</th><th>W</th><th>L</th><th>T</th>${hasScores ? '<th>+/−</th>' : ''}<th>Pts</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
          ${opts.advance ? `<p class="hint"><span class="adv-key"></span> ${opts.advanceText || `Top ${opts.advance} make the playoffs.`}</p>` : ''}
          <p class="hint">Win = 3 pts, tie = 1 pt. Ties in points are broken by score difference.</p>
        </section>
        <div class="rr-rounds">${rounds}</div>
      </div>`;
  }
  function courtsStrip(t, s, tm) {
    const C = courtCount(t);
    const list = allMatches(t);
    const ready = list.filter(m => s.res[m.id].status === 'ready');
    if (!ready.length) return '';
    const nm = id => (tm[id] ? esc(tm[id].name) : '?');
    const chip = m => `<span class="game-chip"><b>G${m.num}</b>${nm(s.res[m.id].a)} vs ${nm(s.res[m.id].b)}${m.pool ? ` <small>Pool ${m.pool}</small>` : ''}</span>`;
    if (!C) {
      if (t.type === 'rr' || ((t.type === 'pools' || t.type === 'season') && !t.playoff)) return '';
      return `<div class="upnext"><span class="lbl">Ready to play:</span>${ready.slice(0, 6).map(chip).join('')}${ready.length > 6 ? `<span class="hint">+${ready.length - 6} more</span>` : ''}</div>`;
    }
    const courts = [];
    for (let c = 1; c <= C; c++) {
      const m = ready.find(x => x.court === c);
      courts.push(m ? `
        <div class="court-card">
          <div class="court-name">Court ${c} <small>Game ${m.num}${m.pool ? ' · Pool ' + m.pool : ''}</small></div>
          <div class="court-teams"><span style="--c:${tm[s.res[m.id].a].color}">${nm(s.res[m.id].a)}</span><em>vs</em><span style="--c:${tm[s.res[m.id].b].color}">${nm(s.res[m.id].b)}</span></div>
        </div>` : `<div class="court-card open"><div class="court-name">Court ${c}</div><div class="court-teams muted">Open — waiting for the next game</div></div>`);
    }
    const waiting = ready.filter(m => !m.court);
    return `
      <div class="courts">${courts.join('')}</div>
      ${waiting.length ? `<div class="upnext"><span class="lbl">Up next:</span>${waiting.slice(0, 6).map(chip).join('')}${waiting.length > 6 ? `<span class="hint">+${waiting.length - 6} more</span>` : ''}</div>` : ''}`;
  }

  function poolsView(t, s, tm) {
    let html = '';
    if (t.type === 'season') {
      html += rrView(stageView(t, 'pool'), s, tm, { title: 'Season standings & schedule', advance: t.playoff ? 0 : t.advance, advanceText: `Top ${t.advance} make the playoffs (change below).` });
      html += seasonDays(t, s, tm);
    } else {
      t.pools.forEach(p => {
        const V = Object.assign({}, t, { type: 'rr', teams: t.teams.filter(x => p.teamIds.includes(x.id)), matches: t.matches.filter(m => m.pool === p.name) });
        html += `<div class="pool-block">${rrView(V, s, tm, { title: 'Pool ' + p.name, advance: t.playoff ? 0 : t.advance, advanceText: `Top ${t.advance} advance to the playoffs.` })}</div>`;
      });
    }
    return playoffSection(t, s, tm) + html;
  }
  function seasonDays(t, s, tm) {
    const played = allMatches(t).filter(m => s.res[m.id] && s.res[m.id].status === 'done' && m.playedAt).sort((a, b) => b.playedAt - a.playedAt);
    if (!played.length) return '';
    const days = new Map();
    played.forEach(m => { const d = fmtDate(m.playedAt); if (!days.has(d)) days.set(d, []); days.get(d).push(m); });
    const line = m => {
      const r = s.res[m.id];
      const sc = m.scores[0] !== '' && m.scores[1] !== '' ? ` <small>${esc(m.scores[m.win === 1 ? 1 : 0])}–${esc(m.scores[m.win === 1 ? 0 : 1])}</small>` : '';
      if (m.win === 'T') return `<li>${esc(tm[r.a].name)} tied ${esc(tm[r.b].name)}${sc}</li>`;
      return `<li><strong>${esc(tm[r.winner].name)}</strong> beat ${esc(tm[r.loser].name)}${sc}</li>`;
    };
    return `
      <details class="panel no-present" data-remember="daysOpen" ${ui.daysOpen ? 'open' : ''} style="margin-top:22px">
        <summary>Results by class day (${days.size})</summary>
        <div class="days">${[...days.entries()].map(([d, ms]) => `<div class="day"><h3>${d} <small>${plural(ms.length, 'game')}</small></h3><ul>${ms.map(line).join('')}</ul></div>`).join('')}</div>
      </details>`;
  }
  function playoffSection(t, s, tm) {
    if (t.playoff) {
      const V = stageView(t, 'playoff');
      const started = t.playoff.matches.some(m => m.win !== null);
      return `
        <div class="playoff-head">
          <h2 class="section-title big">🏆 Playoffs <span class="badge">${TYPE_LABEL[t.playoff.type]}</span></h2>
          <div class="row wrap no-present" style="margin:0">
            ${t.playoff.type === 'double' ? `<div class="seg small"><button class="${layoutOf(t) === 'mirror' ? 'on' : ''}" data-act="setLayout" data-v="mirror">Side by side</button><button class="${layoutOf(t) === 'stacked' ? 'on' : ''}" data-act="setLayout" data-v="stacked">Stacked</button></div>` : ''}
            ${!started ? '<button class="btn ghost small" data-act="cancelPlayoffs">Change playoff setup</button>' : ''}
          </div>
        </div>
        ${elimView(V, s, tm)}
        <h2 class="group-title">${t.type === 'season' ? 'Regular season' : t.type === 'koc' ? 'King of the Court results' : 'Pool play'}</h2>`;
    }
    const koc = t.type === 'koc';
    if (koc && !t.advance) t.advance = Math.min(4, t.teams.length);
    const whole = t.type === 'season' || koc;
    const left = koc ? 0 : t.matches.filter(m => s.res[m.id].status !== 'done').length;
    const maxAdv = whole ? t.teams.length : Math.min(...t.pools.map(p => p.teamIds.length));
    const total = whole ? t.advance : t.advance * t.pools.length;
    return `
      <section class="panel playoff-setup no-present">
        <h2>Playoffs</h2>
        ${koc ? '<p class="hint" style="margin:0 0 12px">Seed a playoff bracket from the leaderboard: most wins is the #1 seed (ties go to fewer losses).</p>' : ''}
        <div class="opt"><span class="tools-label">${whole ? 'Teams that make the playoffs' : 'Teams that advance from each pool'}</span>
          <div class="stepper small"><button data-act="advStep" data-d="-1" aria-label="Fewer">−</button><output>${t.advance}</output><button data-act="advStep" data-d="1" aria-label="More">+</button></div>
          <span class="hint">${plural(total, 'team')} in the playoff bracket${t.advance >= maxAdv && t.type !== 'season' ? ' (everyone)' : ''}</span></div>
        <div class="opt"><span class="tools-label">Bracket</span>
          <div class="seg small"><button class="${t.playoffType !== 'double' ? 'on' : ''}" data-act="setPtype" data-v="single">Single elimination</button><button class="${t.playoffType === 'double' ? 'on' : ''}" data-act="setPtype" data-v="double">Double elimination</button></div></div>
        <div class="row wrap">
          <button class="btn primary" data-act="startPlayoffs">Start playoffs</button>
          <span class="hint" style="margin:0">${koc ? 'King of the Court stops when the playoffs start.' : left ? `${plural(left, 'game')} still to play${t.type === 'season' ? ' in the season' : ' in pool play'}.` : 'All games played. Ready for the playoffs!'}</span>
        </div>
      </section>`;
  }

  function kocFreeCourt(t, tm, g, i, kings) {
    const k = t.koc;
    const king = g[0] && tm[g[0]];
    const locked = k.ended || t.playoff;
    const pick = ui.kocPick && ui.kocPick.court === i && tm[ui.kocPick.team] ? tm[ui.kocPick.team] : null;
    const chipBtn = (team, act, extra) => `<button class="chal" style="--c:${team.color}" data-act="${act}" data-court="${i}" data-team="${team.id}" ${extra || ''}>${esc(team.name)}</button>`;
    let body;
    if (!king) {
      body = `<p class="court-prompt">No king yet. Tap a team to put them on this court.</p>
        <div class="chal-grid">${t.teams.filter(x => !kings.has(x.id)).map(x => chipBtn(x, 'kocSetKing')).join('')}</div>`;
    } else if (pick) {
      body = `<p class="court-prompt">Who won?</p>
        <div class="koc-match">
          <button class="koc-team" style="--c:${king.color}" data-act="kocResult" data-court="${i}" data-side="0"><span class="kname">${esc(king.name)}</span><span class="streak">👑 King</span></button>
          <div class="vs">VS</div>
          <button class="koc-team" style="--c:${pick.color}" data-act="kocResult" data-court="${i}" data-side="1"><span class="kname">${esc(pick.name)}</span><span class="streak">Challenger</span></button>
        </div>
        <div class="row"><button class="btn ghost small light" data-act="kocPickCancel">Cancel</button></div>`;
    } else {
      const st = k.streak[king.id] || 0;
      body = `
        <div class="king" style="--c:${king.color}">
          <span class="crown">👑</span><span class="kname">${esc(king.name)}</span>
          <span class="streak">${st ? `${st >= 2 ? '🔥 ' : ''}${st} win${st === 1 ? '' : 's'} in a row` : 'New king'}</span>
        </div>
        ${locked ? '' : `<p class="court-prompt">Who’s challenging?</p>
        <div class="chal-grid">${t.teams.filter(x => !kings.has(x.id)).map(x => chipBtn(x, 'kocPick')).join('')}</div>
        <div class="row"><button class="link-btn light" data-act="kocClearKing" data-court="${i}">Change king</button></div>`}`;
    }
    return `<div class="koc-court"><div class="court-name">Court ${i + 1}</div>${body}</div>`;
  }

  function kocView(t, s, tm) {
    const k = t.koc;
    const board = kocBoard(t);
    const free = kocFree(t);
    const kings = new Set(k.on.map(g => g[0]).filter(Boolean));
    if (free) {
      const rows = board.map((r, i) => `<tr class="${i === 0 && r.w ? 'lead' : ''} ${!t.playoff && t.advance && i < t.advance ? 'adv' : ''} ${!t.playoff && t.advance && i === t.advance - 1 ? 'cutline' : ''}"><td class="rank">${i + 1}</td><td class="tn">${pill(r.team)}${kings.has(r.team.id) && !t.playoff ? ' 👑' : ''}</td><td class="pts">${r.w}</td><td>${r.l}</td><td>${r.gp}</td><td>${r.best ? '🔥 ' + r.best : '–'}</td></tr>`).join('');
      const recent = k.games.slice(-10).reverse().map(g => {
        const loser = g.w === g.a ? g.b : g.a;
        return `<li><strong>${esc(tm[g.w] ? tm[g.w].name : '?')}</strong> beat ${esc(tm[loser] ? tm[loser].name : '?')} <small>Court ${g.court}</small></li>`;
      }).join('');
      return `
        ${t.playoff ? playoffSection(t, s, tm) : ''}
        ${!k.ended && !t.playoff ? `<p class="hint koc-help">Kids pick any court to challenge. Tap the challenging team, then tap who won. The winner is king of that court and gets a win.${k.maxStreak ? ` A king who wins ${k.maxStreak} in a row steps off so a new king can take over.` : ''}</p>` : ''}
        ${t.playoff ? '' : `<div class="koc-courts">${k.on.map((g, i) => kocFreeCourt(t, tm, g, i, kings)).join('')}</div>`}
        <div class="koc-grid two">
          <section class="panel standings"><h2>Leaderboard</h2>
            <table><thead><tr><th></th><th style="text-align:left">Team</th><th>Wins</th><th>Losses</th><th>Games</th><th>Best streak</th></tr></thead><tbody>${rows}</tbody></table>
            ${!t.playoff && t.advance ? `<p class="hint"><span class="adv-key"></span> Top ${t.advance} make the playoffs.</p>` : ''}
          </section>
          <section class="panel"><h2>Recent games</h2>${recent ? `<ul class="log">${recent}</ul>` : '<p class="muted">No games yet.</p>'}</section>
        </div>
        ${t.playoff ? '' : `
        <div class="row wrap no-present" style="margin-top:18px">
          <span class="tools-label">Max wins in a row</span>
          <div class="seg small">${[[0, 'No limit'], [3, '3'], [5, '5'], [7, '7']].map(([v, l]) => `<button class="${(k.maxStreak || 0) === v ? 'on' : ''}" data-act="kocMax" data-v="${v}">${l}</button>`).join('')}</div>
          <span class="spacer"></span>
          ${k.ended ? '<button class="btn ghost" data-act="kocEnd" data-v="0">Keep playing</button>' : '<button class="btn ghost" data-act="kocEnd" data-v="1">End without playoffs (most wins is champion)</button>'}
        </div>
        ${playoffSection(t, s, tm)}`}`;
    }
    const courts = k.on.map((g, i) => {
      const side = sd => {
        const team = tm[g[sd]];
        const st = k.streak[g[sd]] || 0;
        return `<button class="koc-team" style="--c:${team.color}" data-act="kocWin" data-court="${i}" data-side="${sd}" ${k.ended || t.playoff ? 'disabled' : ''}>
          <span class="kname">${esc(team.name)}</span>
          ${st ? `<span class="streak">${st >= 2 ? '🔥 ' : ''}${st} win${st === 1 ? '' : 's'} in a row</span>` : '<span class="streak muted">Challenger</span>'}
        </button>`;
      };
      return `
        <div class="koc-court">
          <div class="court-name">Court ${i + 1}</div>
          ${g[0] && g[1] ? `<div class="koc-match">${side(0)}<div class="vs">VS</div>${side(1)}</div>` : '<p class="muted">Waiting for teams</p>'}
        </div>`;
    }).join('');
    const queue = k.queue.length ? `<ol class="queue">${k.queue.map(id => `<li>${pill(tm[id])}</li>`).join('')}</ol>` : '<p class="muted">Nobody waiting.</p>';
    const rows = board.map((r, i) => `<tr class="${i === 0 && r.w ? 'lead' : ''}"><td class="rank">${i + 1}</td><td class="tn">${pill(r.team)}</td><td class="pts">${r.w}</td><td>${r.l}</td><td>${r.best ? '🔥 ' + r.best : '–'}</td></tr>`).join('');
    const recent = k.games.slice(-8).reverse().map(g => {
      const loser = g.w === g.a ? g.b : g.a;
      return `<li><strong>${esc(tm[g.w] ? tm[g.w].name : '?')}</strong> beat ${esc(tm[loser] ? tm[loser].name : '?')} <small>Court ${g.court}</small></li>`;
    }).join('');
    return `
      ${t.playoff ? playoffSection(t, s, tm) : ''}
      ${!k.ended && !t.playoff ? `<p class="hint koc-help">Tap the team that won. The winner stays on and the loser goes to the back of the line.${k.maxStreak ? ` After ${k.maxStreak} wins in a row, a team goes to the back of the line too.` : ''}</p>` : ''}
      ${t.playoff ? '' : `<div class="koc-courts">${courts}</div>`}
      <div class="koc-grid">
        <section class="panel"><h2>Next in line</h2>${queue}</section>
        <section class="panel standings"><h2>Leaderboard</h2>
          <table><thead><tr><th></th><th style="text-align:left">Team</th><th>Wins</th><th>Losses</th><th>Best streak</th></tr></thead><tbody>${rows}</tbody></table>
        </section>
        <section class="panel"><h2>Recent games</h2>${recent ? `<ul class="log">${recent}</ul>` : '<p class="muted">No games yet.</p>'}</section>
      </div>
      ${t.playoff ? '' : `
      <div class="row wrap no-present" style="margin-top:18px">
        ${k.ended ? '<button class="btn" data-act="kocEnd" data-v="0">Keep playing</button>' : '<button class="btn" data-act="kocEnd" data-v="1">End session &amp; crown the champion</button>'}
        <span class="tools-label" style="margin-left:10px">Max wins in a row</span>
        <div class="seg small">${[[0, 'No limit'], [2, '2'], [3, '3'], [4, '4'], [5, '5']].map(([v, l]) => `<button class="${(k.maxStreak || 0) === v ? 'on' : ''}" data-act="kocMax" data-v="${v}">${l}</button>`).join('')}</div>
      </div>
      ${playoffSection(t, s, tm)}`}`;
  }

  function viewTournament(id) {
    const t = getTour(id);
    if (!t) return pageHead('Tournament not found') + `<section class="panel">${emptyState('Not found', 'This tournament may have been deleted.', '<a class="btn" href="#/play">All tournaments</a>')}</section>`;
    const s = summarize(t);
    const tm = Object.fromEntries(t.teams.map(x => [x.id, x]));
    const c = getClass(t.classId);
    const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
    const champ = s.champ ? tm[s.champ] : null;

    const upnext = !champ && (t.type !== 'koc' || t.playoff) ? courtsStrip(t, s, tm) : '';

    const banner = champ ? `
      <div class="champ" style="--c:${champ.color}">${TROPHY}
        <div><small>${t.type === 'koc' && !t.playoff ? 'King of the Court · most wins' : 'Champion' + (t.type === 'rr' ? ' · best record' : '')}</small><strong>${esc(champ.name)}</strong>${champ.members.length ? `<span>${champ.members.map(esc).join(', ')}</span>` : ''}</div>
      </div>` : '';

    const rosters = `
      <details class="panel no-present" data-remember="rosterOpen" ${ui.rosterOpen ? 'open' : ''}>
        <summary>Teams &amp; players (${t.teams.length})</summary>
        <div class="roster-grid">
          ${t.teams.map(x => `<div class="roster" style="--c:${x.color}"><input value="${esc(x.name)}" data-change="renameTourTeam" data-team="${x.id}" maxlength="30" aria-label="Team name"><p>${x.members.length ? x.members.map(esc).join(', ') : 'No player list'}</p></div>`).join('')}
        </div>
      </details>`;

    return `
      <a href="#/play" class="back no-present">← All tournaments</a>
      <div class="t-head">
        <div class="t-title">
          <input class="title-input" value="${esc(t.name)}" data-change="renameTour" aria-label="Tournament name" maxlength="60">
          <span class="badge">${TYPE_LABEL[t.type]}</span>${c ? `<span class="badge soft">${esc(c.name)}</span>` : ''}
        </div>
        <div class="row wrap no-present" style="margin:0">
          <button class="btn" data-act="present">Present mode</button>
          <button class="btn ghost" data-act="exportTour">Export</button>
        </div>
      </div>
      ${t.type === 'koc' && !t.playoff ? `<div class="t-progress"><span>${plural(s.done, 'game')} played</span></div>` : `<div class="t-progress"><div class="progress ${champ ? 'full' : ''}"><span style="width:${champ ? 100 : pct}%"></span></div><span>${s.done} of ${s.total} games played${(t.type === 'pools' || t.type === 'season') && !t.playoff ? (t.type === 'season' ? ' this season' : ' in pool play') : ''}</span></div>`}
      <div class="t-tools">
        <button class="btn undo-last" data-act="undoLast" ${(t.history || []).length ? '' : 'disabled'} title="Take back the last result you entered">↶ Undo last pick</button>
        ${t.type === 'double' ? `
          <span class="tools-label">Layout</span>
          <div class="seg small" role="group" aria-label="Bracket layout">
            <button class="${layoutOf(t) === 'mirror' ? 'on' : ''}" data-act="setLayout" data-v="mirror">Side by side</button>
            <button class="${layoutOf(t) === 'stacked' ? 'on' : ''}" data-act="setLayout" data-v="stacked">Stacked</button>
          </div>` : ''}
        ${['single', 'double'].includes(t.type) || t.playoff ? `<label class="check-row" style="margin:0"><input type="checkbox" data-change="toggleFit" ${t.fit !== false ? 'checked' : ''}> Fit to screen</label>` : ''}
        <span class="tools-label">Courts</span>
        <div class="stepper small"><button data-act="courtStep" data-d="-1" aria-label="Fewer courts">−</button><output>${t.type === 'koc' && !t.playoff ? kocCourts(t) : courtCount(t) || 'Off'}</output><button data-act="courtStep" data-d="1" aria-label="More courts">+</button></div>
        ${!champ ? '<button class="btn primary" data-act="toggleAddTeam">+ Add late team</button>' : ''}
        <span class="hint" style="margin:0">${t.type === 'koc' && !t.playoff ? 'Picked the wrong team? Press Undo last pick.' : 'Picked the wrong team? Tap the other team to switch the winner, or press Undo last pick.'}</span>
      </div>
      ${ui.addTeam === t.id && !champ ? addTeamPanel(t) : ''}
      ${banner}
      ${upnext}
      ${t.type === 'koc' ? kocView(t, s, tm) : t.type === 'rr' ? rrView(t, s, tm) : (t.type === 'pools' || t.type === 'season') ? poolsView(t, s, tm) : elimView(t, s, tm)}
      ${t.type !== 'koc' || t.playoff ? '<p class="hint no-present" style="margin-top:4px">Tap the winning team. Scores are optional — enter both and the higher score wins automatically.</p>' : ''}
      ${rosters}`;
  }

  function addTeamPanel(t) {
    const d = defaultTeam(t.teams.length);
    let how;
    if (t.type === 'koc' && !t.playoff) how = kocFree(t) ? 'They can start challenging any court right away.' : 'They join the back of the line and play when it’s their turn.';
    else if ((t.type === 'pools' || t.type === 'season') && !t.playoff) how = t.type === 'pools' ? 'They join the smallest pool and get games against every team in it.' : 'They get a game against every team in the season.';
    else if (t.type === 'rr') how = 'They’ll play the team sitting out in each round, plus catch-up games for anyone else, so they still play everyone.';
    else if (t.type === 'single') how = 'They take an open spot (a bye) if there is one. Otherwise they play a play-in game against a team that’s waiting for its next game, and the winner takes that spot.';
    else how = 'They take an open spot (a bye) if there is one. Otherwise they play a play-in game against a team that’s waiting, and the loser of the play-in still drops to the losers bracket, so nobody is out after one loss.';
    return `
      <section class="panel add-team no-present">
        <h2>Add a late team</h2>
        <p class="hint" style="margin:0 0 12px">${how} Games already played aren’t changed.</p>
        <div class="form-grid">
          <div>
            <label class="label" for="lateName">Team name</label>
            <input id="lateName" placeholder="${esc(d.name)}" maxlength="30">
            <p class="hint">Leave blank to use “${esc(d.name)}”, or to name it after the players.</p>
          </div>
          <div>
            <label class="label" for="latePlayers">Players (optional)</label>
            ${numberedBox('latePlayers', '', 4, 'One name per line')}
          </div>
        </div>
        <div class="row wrap">
          <button class="btn primary" data-act="addLateTeam">Add team to tournament</button>
          <button class="btn ghost" data-act="toggleAddTeam">Cancel</button>
        </div>
      </section>`;
  }

  /* ---------- Backup view ---------- */
  function viewBackup() {
    return pageHead('Backup & Sharing', 'Keep a copy of your data, move it to another computer, or share a tournament with another teacher.') + `
      <div class="stack">
        <section class="panel">
          <h2>How saving works</h2>
          <p>Everything saves automatically in <strong>this browser on this device</strong>. Open the site on the same computer and browser next class and it will be right where you left it.</p>
          <p class="muted">Clearing your browser history, using a private/incognito window, or switching computers won’t carry your data over. Use Export to keep a copy, then Import it on the other device.</p>
          <p class="muted">Right now this device has ${plural(state.classes.length, 'class')} and ${plural(state.tournaments.length, 'tournament')} saved.</p>
        </section>
        <section class="panel">
          <h2>Export</h2>
          <p class="muted" style="margin-top:0">Downloads one file with every class, roster, team and tournament. (To share just one tournament, open it and press Export.)</p>
          <button class="btn primary" data-act="exportAll">Export everything</button>
        </section>
        <section class="panel">
          <h2>Import</h2>
          <p class="muted" style="margin-top:0">Choose a file you exported. Its classes and tournaments are added here. If something is already here, it’s replaced with the version from the file.</p>
          <input type="file" accept=".json,application/json" data-change="importFile" style="max-width:420px">
        </section>
        <section class="panel">
          <h2>Start over</h2>
          <p class="muted" style="margin-top:0">Erase every class and tournament from this device. Export first if you might want them back.</p>
          <button class="btn danger" data-act="resetAll">Erase all data on this device</button>
        </section>
      </div>`;
  }

  /* ---------- Actions ---------- */
  function curTour() { return getTour(parseHash().id); }
  function touchTour(t) { t.updatedAt = Date.now(); assignCourts(t); commit(); }

  // Remember every game's result before a change, so "Undo last pick" can put it back.
  function snapshot(t) {
    t.history = t.history || [];
    if (t.type === 'koc') t.history.push({ koc: JSON.stringify(t.koc) });
    else t.history.push(allMatches(t).map(m => [m.id, m.win, m.scores.slice(), m.court, m.playedAt]));
    if (t.history.length > 40) t.history.shift();
  }
  // Set a game's result. Clears any later results that depended on it (after asking).
  function applyWin(t, m, side) {
    if (m.win === side) return false;
    const before = summarize(t).champ;
    const V = viewFor(t, m);
    if (m.bracket !== 'RR') {
      const r = B.resolve(V.matches)[m.id];
      if (r.status !== 'ready' && r.status !== 'done') return false;
      const ds = B.downstream(V.matches, m.id).filter(d => d.win !== null);
      if (ds.length && !confirm(`Changing this result will clear ${plural(ds.length, 'later game result')} that depended on it. Continue?`)) return false;
      snapshot(t);
      ds.forEach(d => { d.win = null; d.scores = ['', '']; });
    } else snapshot(t);
    m.win = side;
    m.playedAt = Date.now();
    const after = summarize(t).champ;
    if (after && after !== before) {
      const team = t.teams.find(x => x.id === after);
      setTimeout(() => { celebrate(team ? [team.color] : null); toast(`🏆 ${team ? team.name : 'We have a champion'} wins it all!`); }, 50);
    }
    return true;
  }

  const actions = {
    /* classes */
    addClass() {
      const inp = document.getElementById('newClassName');
      const name = inp.value.trim();
      if (!name) { inp.focus(); return; }
      const c = ensureClass({ id: uid('c'), name });
      state.classes.push(c);
      ui.classId = state.lastClassId = c.id;
      commit();
      setTimeout(() => { const box = document.getElementById('namesBox'); if (box) box.focus(); }, 0);
    },
    pickClass(el) { ui.classId = state.lastClassId = el.dataset.id; ui.sel = null; commit(); },
    addStudents() {
      const c = currentClass();
      const box = document.getElementById('namesBox');
      const names = box.value.split(/\r?\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
      if (!names.length) { box.focus(); return; }
      const have = new Set(c.students.map(s => s.toLowerCase()));
      let added = 0, dup = 0;
      names.forEach(n => {
        if (have.has(n.toLowerCase())) dup++;
        else { c.students.push(n); have.add(n.toLowerCase()); added++; }
      });
      commit();
      toast(`Added ${plural(added, 'student')}${dup ? ` (skipped ${plural(dup, 'duplicate')})` : ''}.`);
    },
    removeStudent(el) {
      const c = currentClass();
      const name = c.students[+el.dataset.i];
      c.students.splice(+el.dataset.i, 1);
      c.absent = c.absent.filter(n => n !== name);
      c.teams.forEach(t => (t.members = t.members.filter(n => n !== name)));
      commit();
    },
    sortStudents() { const c = currentClass(); c.students.sort((a, b) => a.localeCompare(b)); commit(); },
    clearStudents() {
      const c = currentClass();
      if (!confirm(`Remove all ${c.students.length} students from ${c.name}?`)) return;
      c.students = []; c.absent = []; c.teams = [];
      commit();
    },
    deleteClass() {
      const c = currentClass();
      if (!confirm(`Delete ${c.name} and its roster? Tournaments already created stay saved.`)) return;
      state.classes = state.classes.filter(k => k !== c);
      ui.classId = state.lastClassId = state.classes[0] ? state.classes[0].id : null;
      commit();
    },

    /* team maker */
    toggleAbsent(el) {
      const c = tmClass();
      const name = el.dataset.name;
      if (c.absent.includes(name)) c.absent = c.absent.filter(n => n !== name);
      else {
        c.absent.push(name);
        c.teams.forEach(t => (t.members = t.members.filter(n => n !== name)));
        if (ui.sel && ui.sel.name === name) ui.sel = null;
      }
      applyNaming(c);
      commit();
    },
    tmSource(el) { state.tmSource = el.dataset.v; ui.sel = null; commit(); },
    clearQuick() {
      const q = quickList();
      if (!confirm('Clear all typed names and teams?')) return;
      q.text = ''; q.students = []; q.teams = [];
      ui.sel = null;
      commit();
    },
    tmNaming(el) {
      const c = tmClass();
      c.tm.naming = el.dataset.v;
      if (el.dataset.v === 'players') applyNaming(c);
      else c.teams.forEach((t, i) => (t.name = defaultTeam(i).name));
      commit();
    },
    allPresent() { tmClass().absent = []; commit(); },
    rate(el) {
      const c = tmClass();
      c.ratings = c.ratings || {};
      c.ratings[el.dataset.name] = Number(el.dataset.v);
      commit();
    },
    tmMode(el) {
      const c = tmClass();
      if (c.tm.mode === el.dataset.mode) return;
      c.tm = { mode: el.dataset.mode, value: el.dataset.mode === 'count' ? 4 : 5, naming: c.tm.naming };
      commit();
    },
    tmStep(el) {
      const c = tmClass();
      const min = c.tm.mode === 'count' ? 2 : 1;
      c.tm.value = Math.max(min, Math.min(40, c.tm.value + Number(el.dataset.d)));
      commit();
    },
    generate() {
      const c = tmClass();
      const absent = new Set(c.absent);
      const present = shuffle(c.students.filter(s => !absent.has(s)));
      if (present.length < 2) { toast('Need at least 2 students here to make teams.'); return; }
      const k = teamCount(present.length, c.tm.mode, c.tm.value);
      const old = c.teams;
      const made = makeTeams(c, present, k);
      c.teams = made.map((m, i) => {
        const d = defaultTeam(i);
        return { name: old[i] ? old[i].name : d.name, color: old[i] ? old[i].color : d.color, members: m.members };
      });
      applyNaming(c);
      ui.sel = null;
      ui.fresh = true;
      commit();
      ui.fresh = false;
    },
    selectPlayer(el) {
      const ti = el.dataset.ti === 'pool' ? 'pool' : +el.dataset.ti;
      const name = el.dataset.name;
      ui.sel = ui.sel && ui.sel.name === name ? null : { ti, name };
      render();
    },
    movePlayer(el) {
      const c = tmClass();
      const sel = ui.sel;
      if (!sel) return;
      c.teams.forEach(t => (t.members = t.members.filter(n => n !== sel.name)));
      if (el.dataset.ti !== 'pool') c.teams[+el.dataset.ti].members.push(sel.name);
      applyNaming(c);
      ui.sel = null;
      commit();
    },
    cycleColor(el) {
      const t = tmClass().teams[+el.dataset.ti];
      t.color = COLORS[(COLORS.indexOf(t.color) + 1) % COLORS.length];
      commit();
    },
    clearTeams() {
      if (!confirm('Clear these teams?')) return;
      tmClass().teams = [];
      ui.sel = null;
      commit();
    },
    startFromTeams() {
      const c = tmClass();
      ui.newT = c.id === 'quick'
        ? Object.assign(defaultNewT(), { classId: '', source: 'quick' })
        : Object.assign(defaultNewT(), { classId: c.id, source: 'auto' });
      ui.showNew = true;
      go('#/play');
    },

    /* tournaments */
    showNew() { ui.newT = defaultNewT(); ui.showNew = true; render(); },
    cancelNew() { ui.showNew = false; ui.newT = null; render(); },
    setSource(el) { ui.newT.source = el.dataset.v; render(); },
    setType(el) { ui.newT.type = el.dataset.v; render(); },
    ntSet(el) {
      const v = el.dataset.v;
      ui.newT[el.dataset.k] = v === 'true' ? true : v === 'false' ? false : isNaN(Number(v)) ? v : Number(v);
      render();
    },
    ntStep(el) {
      const k = el.dataset.k;
      const lim = { pools: [2, 8], advance: [1, 8], courts: [0, 12] }[k];
      ui.newT[k] = Math.max(lim[0], Math.min(lim[1], (ui.newT[k] || 0) + Number(el.dataset.d)));
      render();
    },
    createTournament() {
      const nt = ui.newT;
      const src = newTeamsSource(nt);
      if (src.teams.length < 2) { toast('You need at least 2 teams.'); return; }
      if (src.teams.length > 64) { toast('That’s a lot of teams! The limit is 64.'); return; }
      const teams = src.teams.map(t => Object.assign({ id: uid('t') }, t));
      const ids = teams.map(t => t.id);
      if (nt.random) shuffle(ids);
      const t = {
        id: uid('T'),
        name: nt.name.trim() || `${src.c ? src.c.name + ' – ' : ''}${today()}`,
        classId: src.c ? src.c.id : '',
        type: nt.type,
        teams,
        matches: [],
        courts: nt.courts || 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      state.lastCourts = nt.courts || 0;
      if (nt.type === 'double') t.matches = B.double(ids).matches;
      else if (nt.type === 'rr') t.matches = B.roundRobin(ids).matches;
      else if (nt.type === 'single') t.matches = B.single(ids).matches;
      else if (nt.type === 'koc') { t.courts = Math.max(1, nt.courts || 1); t.advance = Math.min(4, ids.length); t.playoffType = 'single'; kocInit(t, ids, nt.kocMax, nt.kocFlow || 'free'); }
      else if (nt.type === 'pools') {
        const P = Math.max(1, Math.min(nt.pools, Math.floor(ids.length / 2)));
        const groups = Array.from({ length: P }, () => []);
        ids.forEach((id, i) => { const lap = Math.floor(i / P); groups[lap % 2 === 0 ? i % P : P - 1 - (i % P)].push(id); });
        t.pools = groups.map((g, i) => ({ name: String.fromCharCode(65 + i), teamIds: g }));
        t.pools.forEach(p => B.roundRobin(p.teamIds).matches.forEach(m => { m.pool = p.name; t.matches.push(m); }));
        sortPoolGames(t);
        t.matches.forEach((m, i) => (m.num = i + 1));
        t.advance = Math.max(1, Math.min(nt.advance, Math.min(...groups.map(g => g.length))));
        t.playoffType = nt.ptype;
      } else if (nt.type === 'season') {
        const first = B.roundRobin(ids).matches;
        const maxR = Math.max(0, ...first.map(m => m.round));
        t.matches = first;
        if (nt.twice) B.roundRobin(ids).matches.forEach(m => { m.round += maxR; m.src.reverse(); t.matches.push(m); });
        t.matches.forEach((m, i) => (m.num = i + 1));
        t.advance = Math.min(4, ids.length);
        t.playoffType = 'single';
      }
      assignCourts(t);
      state.tournaments.push(t);
      ui.newT = null;
      ui.showNew = false;
      save();
      go('#/t/' + t.id);
    },
    deleteTour(el) {
      const t = getTour(el.dataset.id);
      if (!t || !confirm(`Delete “${t.name}”? This can’t be undone.`)) return;
      state.tournaments = state.tournaments.filter(x => x !== t);
      commit();
    },
    pick(el) {
      const t = curTour();
      const m = t && findMatch(t, el.dataset.mid);
      if (!m) return;
      const side = el.dataset.side === 'T' ? 'T' : Number(el.dataset.side);
      if (applyWin(t, m, side)) touchTour(t);
    },
    clearResult(el) {
      const t = curTour();
      const m = findMatch(t, el.dataset.mid);
      const ds = m.bracket === 'RR' ? [] : B.downstream(viewFor(t, m).matches, m.id).filter(d => d.win !== null);
      if (ds.length && !confirm(`Undoing this will also clear ${plural(ds.length, 'later game result')}. Continue?`)) return;
      snapshot(t);
      ds.forEach(d => { d.win = null; d.scores = ['', '']; });
      m.win = null;
      m.scores = ['', ''];
      delete m.playedAt;
      touchTour(t);
    },
    toggleAddTeam() {
      const t = curTour();
      ui.addTeam = ui.addTeam === t.id ? null : t.id;
      render();
      if (ui.addTeam) setTimeout(() => { const el = document.getElementById('lateName'); if (el) el.focus(); }, 0);
    },
    addLateTeam() {
      const t = curTour();
      const players = parseNames(document.getElementById('latePlayers').value).names;
      const typed = document.getElementById('lateName').value.trim();
      const d = defaultTeam(t.teams.length);
      const name = typed || (players.length && players.length <= 3 ? playerTeamName(players, players) : d.name);
      if (t.teams.some(x => x.name.toLowerCase() === name.toLowerCase())) { toast(`There’s already a team called ${name}.`); return; }
      const used = new Set(t.teams.map(x => x.color));
      const color = COLORS.find(c => !used.has(c)) || d.color;
      const team = { id: uid('t'), name, color, members: players };
      let r;
      if (t.type === 'koc' && !t.playoff) {
        t.teams.push(team);
        if (!kocFree(t)) t.koc.queue.push(team.id);
        kocFill(t);
        r = { kind: 'koc' };
      } else if ((t.type === 'pools' || t.type === 'season') && !t.playoff) {
        const pool = t.type === 'pools' ? t.pools.slice().sort((a, b) => a.teamIds.length - b.teamIds.length)[0] : null;
        const poolGames = pool ? t.matches.filter(m => m.pool === pool.name) : t.matches;
        const poolIds = pool ? pool.teamIds : t.teams.map(x => x.id);
        r = B.addTeam('rr', poolGames, poolIds, team.id);
        const old = new Set(poolGames.map(m => m.id));
        let maxNum = Math.max(0, ...t.matches.map(m => m.num || 0));
        r.matches.forEach(m => { if (!old.has(m.id)) { m.num = ++maxNum; if (pool) m.pool = pool.name; } });
        t.matches = pool ? t.matches.filter(m => m.pool !== pool.name).concat(r.matches) : r.matches;
        sortPoolGames(t);
        if (pool) { pool.teamIds.push(team.id); r.poolName = pool.name; }
        t.teams.push(team);
      } else {
        const V = t.playoff ? stageView(t, 'playoff') : t;
        r = B.addTeam(V.type, V.matches, t.teams.map(x => x.id), team.id);
        if (!r) { toast('Too late to add a team: the championship is already set.'); return; }
        t.teams.push(team);
        if (t.playoff) t.playoff.matches = r.matches; else t.matches = r.matches;
      }
      t.history = []; // the tournament changed shape, so older undo steps no longer apply
      ui.addTeam = null;
      touchTour(t);
      const opp = r.opp && t.teams.find(x => x.id === r.opp);
      let msg;
      if (r.kind === 'bye') msg = `${name} takes the open spot and plays ${opp ? opp.name : 'their opponent'} in Game ${r.game}.`;
      else if (r.kind === 'bye-skip') msg = `${name} takes an open spot and moves straight to the next round.`;
      else if (r.kind === 'playin') msg = `${name} plays ${opp ? opp.name : 'a waiting team'} in a play-in (Game ${r.game}). The winner goes on to Game ${r.next}.`;
      else if (r.kind === 'lb') msg = `${name} enters the losers bracket against ${opp ? opp.name : 'a waiting team'} in Game ${r.game}.`;
      else if (r.kind === 'koc') msg = kocFree(t) ? `${name} is in! They can challenge any court.` : `${name} joined the back of the line.`;
      else msg = `${name} was added${r.poolName ? ' to Pool ' + r.poolName : ''} with ${plural(r.games, 'game')} to play.`;
      toast(msg);
      setTimeout(() => {
        const card = [...document.querySelectorAll('.match .mhead span')].find(sp => sp.textContent === `Game ${r.game}` || sp.textContent.startsWith(`Game ${r.game} ·`));
        if (card && r.game) { const m = card.closest('.match'); m.classList.add('flash'); m.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' }); }
      }, 100);
    },
    undoLast() {
      const t = curTour();
      const snap = t && t.history && t.history.pop();
      if (!snap) { toast('Nothing to undo.'); return; }
      if (snap.koc) t.koc = JSON.parse(snap.koc);
      else {
        const byId = new Map(allMatches(t).map(m => [m.id, m]));
        snap.forEach(([id, win, scores, court, playedAt]) => {
          const m = byId.get(id);
          if (!m) return;
          m.win = win; m.scores = scores;
          if (court) m.court = court; else delete m.court;
          if (playedAt) m.playedAt = playedAt; else delete m.playedAt;
        });
      }
      touchTour(t);
      toast('Last pick undone.');
    },
    setLayout(el) { const t = curTour(); t.layout = el.dataset.v; touchTour(t); },
    courtStep(el) {
      const t = curTour();
      if (t.type === 'koc' && !t.playoff) {
        t.courts = Math.max(1, Math.min(Math.floor(t.teams.length / 2), kocCourts(t) + Number(el.dataset.d)));
        kocFill(t);
      } else t.courts = Math.max(0, Math.min(12, courtCount(t) + Number(el.dataset.d)));
      state.lastCourts = t.courts;
      touchTour(t);
    },
    advStep(el) {
      const t = curTour();
      const whole = t.type === 'season' || t.type === 'koc';
      const max = whole ? t.teams.length : Math.min(...t.pools.map(p => p.teamIds.length));
      t.advance = Math.max(whole ? 2 : 1, Math.min(max, (t.advance || Math.min(4, t.teams.length)) + Number(el.dataset.d)));
      if (t.type === 'pools' && t.advance * t.pools.length < 2) t.advance = 2;
      touchTour(t);
    },
    setPtype(el) { const t = curTour(); t.playoffType = el.dataset.v; touchTour(t); },
    startPlayoffs() {
      const t = curTour();
      const s = summarize(t);
      const left = t.type === 'koc' ? 0 : t.matches.filter(m => s.res[m.id].status !== 'done').length;
      if (left && !confirm(`${plural(left, 'game')} haven’t been played yet. Start the playoffs anyway?`)) return;
      if (!t.advance) t.advance = Math.min(4, t.teams.length);
      let seeds;
      if (t.type === 'koc') seeds = kocBoard(t).slice(0, t.advance).map(r => r.team.id);
      else if (t.type === 'season') seeds = standingsFor(t.teams, t.matches, s.res).slice(0, t.advance).map(r => r.team.id);
      else {
        const tables = t.pools.map(p => standingsFor(t.teams.filter(x => p.teamIds.includes(x.id)), t.matches.filter(m => m.pool === p.name), s.res));
        seeds = [];
        const cmp = (x, y) => y.pts - x.pts || y.diff - x.diff || y.w - x.w;
        for (let r = 0; r < t.advance; r++) tables.map(tb => tb[r]).filter(Boolean).sort(cmp).forEach(row => seeds.push(row.team.id));
      }
      if (seeds.length < 2) { toast('At least 2 teams need to make the playoffs.'); return; }
      const built = t.playoffType === 'double' ? B.double(seeds) : B.single(seeds);
      const offset = Math.max(0, ...(t.matches || []).map(m => m.num || 0));
      built.matches.forEach(m => { if (m.num) m.num += offset; });
      t.playoff = { type: t.playoffType === 'double' ? 'double' : 'single', matches: built.matches };
      touchTour(t);
      toast(`Playoffs are set: ${plural(seeds.length, 'team')}. Good luck!`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    cancelPlayoffs() {
      const t = curTour();
      if (!confirm('Remove the playoff bracket so you can change the setup? (No playoff games have been played.)')) return;
      t.playoff = null;
      touchTour(t);
    },
    kocWin(el) {
      const t = curTour();
      const k = t.koc;
      const g = k.on[Number(el.dataset.court)];
      const side = Number(el.dataset.side);
      const w = g && g[side], l = g && g[1 - side];
      if (!w || !l || k.ended) return;
      snapshot(t);
      k.games.push({ a: g[0], b: g[1], w, court: Number(el.dataset.court) + 1, at: Date.now() });
      k.streak[w] = (k.streak[w] || 0) + 1;
      k.streak[l] = 0;
      k.best[w] = Math.max(k.best[w] || 0, k.streak[w]);
      g[1 - side] = null;
      k.queue.push(l);
      const team = t.teams.find(x => x.id === w);
      if (k.maxStreak && k.streak[w] >= k.maxStreak) {
        g[side] = null;
        k.queue.push(w);
        k.streak[w] = 0;
        toast(`${team.name} won ${k.maxStreak} in a row and rotates off. Nice run!`);
      }
      kocFill(t);
      touchTour(t);
    },
    kocEnd(el) {
      const t = curTour();
      t.koc.ended = el.dataset.v === '1';
      touchTour(t);
      if (t.koc.ended) {
        const s = summarize(t);
        const team = t.teams.find(x => x.id === s.champ);
        if (team) { celebrate([team.color]); toast(`👑 ${team.name} is King of the Court!`); }
      }
    },
    kocPick(el) { ui.kocPick = { court: Number(el.dataset.court), team: el.dataset.team }; render(); },
    kocPickCancel() { ui.kocPick = null; render(); },
    kocSetKing(el) {
      const t = curTour();
      snapshot(t);
      t.koc.on[Number(el.dataset.court)] = [el.dataset.team, null];
      t.koc.streak[el.dataset.team] = 0;
      touchTour(t);
    },
    kocClearKing(el) {
      const t = curTour();
      snapshot(t);
      t.koc.on[Number(el.dataset.court)] = [null, null];
      ui.kocPick = null;
      touchTour(t);
    },
    kocResult(el) {
      const t = curTour();
      const k = t.koc;
      const i = Number(el.dataset.court);
      const king = k.on[i] && k.on[i][0];
      const chal = ui.kocPick && ui.kocPick.court === i ? ui.kocPick.team : null;
      if (!king || !chal) return;
      snapshot(t);
      const w = Number(el.dataset.side) === 0 ? king : chal;
      const l = w === king ? chal : king;
      k.games.push({ a: king, b: chal, w, court: i + 1, at: Date.now() });
      k.streak[w] = (k.streak[w] || 0) + 1;
      k.streak[l] = 0;
      k.best[w] = Math.max(k.best[w] || 0, k.streak[w]);
      k.on[i] = [w, null];
      ui.kocPick = null;
      const team = t.teams.find(x => x.id === w);
      if (k.maxStreak && k.streak[w] >= k.maxStreak) {
        k.on[i] = [null, null];
        k.streak[w] = 0;
        toast(`${team.name} won ${k.maxStreak} in a row and steps off. Pick a new king for Court ${i + 1}.`);
      } else toast(`${team.name} ${w === king ? 'holds' : 'takes'} Court ${i + 1}!`);
      touchTour(t);
    },
    kocFlow(el) { ui.newT.kocFlow = el.dataset.v; render(); },
    kocMax(el) { const t = curTour(); t.koc.maxStreak = Number(el.dataset.v); touchTour(t); },
    present() {
      document.body.classList.add('present');
      setTimeout(fitBrackets, 50);
      const el = document.documentElement;
      if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    },
    exitPresent() {
      document.body.classList.remove('present');
      setTimeout(fitBrackets, 50);
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    },
    exportTour() {
      const t = curTour();
      const slug = t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tournament';
      download(`${slug}.json`, { app: 'pe-tournaments', version: 1, exportedAt: new Date().toISOString(), classes: [], tournaments: [t] });
    },

    /* backup */
    exportAll() {
      download(`pe-tournaments-backup-${isoDate()}.json`, { app: 'pe-tournaments', version: 1, exportedAt: new Date().toISOString(), classes: state.classes, tournaments: state.tournaments });
    },
    resetAll() {
      if (!confirm('Erase ALL classes and tournaments on this device? This can’t be undone.')) return;
      state = blank();
      ui.classId = null;
      ui.sel = null;
      commit();
      toast('All data erased.');
    },
  };

  const changes = {
    renameClass(el) { const c = currentClass(); const v = el.value.trim(); if (v) c.name = v; commit(); },
    pickClassSel(el) { ui.classId = state.lastClassId = el.value; ui.sel = null; commit(); },
    renameTeam(el) { const t = tmClass().teams[+el.dataset.ti]; const v = el.value.trim(); if (v) t.name = v; commit(); },
    tmBalance(el) { tmClass().tm.balance = el.checked; commit(); },
    toggleFit(el) { const t = curTour(); t.fit = el.checked; touchTour(t); },
    renameTour(el) { const t = curTour(); const v = el.value.trim(); if (v) t.name = v; touchTour(t); },
    renameTourTeam(el) { const t = curTour(); const team = t.teams.find(x => x.id === el.dataset.team); const v = el.value.trim(); if (v && team) team.name = v; touchTour(t); },
    score(el) {
      const t = curTour();
      const m = findMatch(t, el.dataset.mid);
      if (!m) return;
      m.scores[Number(el.dataset.side)] = el.value.trim();
      t.updatedAt = Date.now();
      const a = parseFloat(m.scores[0]), b = parseFloat(m.scores[1]);
      if (!isNaN(a) && !isNaN(b)) {
        const w = a > b ? 0 : b > a ? 1 : m.bracket === 'RR' ? 'T' : null;
        if (w !== null && w !== m.win && applyWin(t, m, w)) {
          // Re-draw after the browser moves focus, so tapping into another box still works.
          assignCourts(t);
          save();
          setTimeout(render, 0);
          return;
        }
      }
      save(); // no re-draw, so the teacher can keep typing in the next score box
    },
    importFile(el) {
      const file = el.files && el.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        let data;
        try { data = JSON.parse(reader.result); } catch (e) { toast('That file isn’t a valid backup.'); return; }
        if (!data || !Array.isArray(data.classes) || !Array.isArray(data.tournaments)) { toast('That file isn’t a PE Tournaments backup.'); return; }
        const merge = (list, items) => items.forEach(it => {
          if (!it || !it.id) return;
          const i = list.findIndex(x => x.id === it.id);
          if (i >= 0) list[i] = it; else list.push(it);
        });
        merge(state.classes, data.classes);
        merge(state.tournaments, data.tournaments);
        commit();
        toast(`Imported ${plural(data.classes.length, 'class')} and ${plural(data.tournaments.length, 'tournament')}.`);
      };
      reader.readAsText(file);
    },
  };

  /* ---------- Events ---------- */
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.act];
    if (fn) { e.preventDefault(); e.stopPropagation(); fn(el, e); }
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.id === 'quickNames') {
      // Drop anyone whose name was deleted from the list off their team, then refresh shortly after
      // (the delay lets a button click that caused the blur still go through).
      const q = quickList();
      const keep = new Set(q.students);
      q.teams.forEach(t => (t.members = t.members.filter(n => keep.has(n))));
      applyNaming(q);
      save();
      setTimeout(() => { if (document.activeElement && document.activeElement.id === 'quickNames') return; render(); }, 250);
      return;
    }
    if (el.dataset.change && changes[el.dataset.change]) changes[el.dataset.change](el);
    else if (el.dataset.bind && ui.newT) {
      ui.newT[el.dataset.bind] = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.bind === 'classId') ui.newT.source = 'auto';
      if (el.hasAttribute('data-rerender')) render();
    }
  });
  document.addEventListener('scroll', e => {
    const el = e.target;
    if (el.classList && el.classList.contains('numbered')) el.closest('.numbox').querySelector('.gutter').scrollTop = el.scrollTop;
  }, true);
  document.addEventListener('input', e => {
    const el = e.target;
    if (el.classList.contains('numbered')) updateNumbered(el);
    if (el.id === 'quickNames') {
      // Update the typed list live without re-drawing the page (keeps the cursor in the box).
      const q = quickList();
      q.text = el.value;
      q.students = parseNames(el.value).names;
      const pv = document.getElementById('tmPreview');
      if (pv) pv.textContent = previewText(q.students.length, q.tm);
      save();
    }
    if (el.dataset.bind && ui.newT && el.type !== 'checkbox' && el.tagName !== 'SELECT') ui.newT[el.dataset.bind] = el.value;
  });
  document.addEventListener('keydown', e => {
    const el = e.target;
    if (e.key === 'Enter' && el.dataset) {
      if (el.dataset.enter && actions[el.dataset.enter]) { e.preventDefault(); actions[el.dataset.enter](el); }
      else if (el.tagName === 'INPUT' && el.type !== 'file') el.blur();
    }
    if (e.key === 'Escape' && document.body.classList.contains('present')) actions.exitPresent();
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) document.body.classList.remove('present'); });
  document.addEventListener('toggle', e => {
    const el = e.target;
    if (el.dataset && el.dataset.remember) ui[el.dataset.remember] = el.open;
  }, true);
  window.addEventListener('hashchange', render);
  window.addEventListener('storage', e => { if (e.key === STORE_KEY) { state = load(); render(); } });

  render();
})();
