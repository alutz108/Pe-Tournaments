/*
 * Bracket engine for PE Tournaments.
 * Builds single elimination, double elimination and round robin schedules,
 * and works out who is in each game from the results entered so far.
 *
 * Every game ("match") has two sources. A source is one of:
 *   { t: 'team', id }   a specific team
 *   { t: 'bye' }        an empty slot (no team)
 *   { t: 'W', m }       the winner of game m
 *   { t: 'L', m }       the loser of game m
 * Results are stored on the match as win: 0 | 1 (| 'T' for a round robin tie).
 */
(function (root) {
  'use strict';

  const BYE = '__BYE__';
  let counter = 0;
  const newId = () =>
    'm' + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 5);

  function nextPow2(n) {
    let p = 1;
    while (p < n) p *= 2;
    return p;
  }

  // Standard bracket seeding: 1v8, 4v5, 2v7, 3v6 ... so byes go to top seeds
  // and two byes never meet each other.
  function seedOrder(size) {
    let order = [1];
    while (order.length < size) {
      const n = order.length * 2;
      const next = [];
      order.forEach(s => next.push(s, n + 1 - s));
      order = next;
    }
    return order;
  }

  function mk(bracket, round, index, src, extra) {
    return Object.assign(
      { id: newId(), bracket, round, index, src, win: null, scores: ['', ''] },
      extra || {}
    );
  }

  function buildWinners(teamIds) {
    const size = Math.max(2, nextPow2(teamIds.length));
    const order = seedOrder(size);
    const seedSrc = s => (s <= teamIds.length ? { t: 'team', id: teamIds[s - 1] } : { t: 'bye' });
    const rounds = [];
    let prev = [];
    for (let i = 0; i < size / 2; i++) {
      prev.push(mk('W', 1, i, [seedSrc(order[2 * i]), seedSrc(order[2 * i + 1])]));
    }
    rounds.push(prev);
    let r = 2;
    while (prev.length > 1) {
      const cur = [];
      for (let i = 0; i < prev.length / 2; i++) {
        cur.push(mk('W', r, i, [{ t: 'W', m: prev[2 * i].id }, { t: 'W', m: prev[2 * i + 1].id }]));
      }
      rounds.push(cur);
      prev = cur;
      r++;
    }
    return rounds;
  }

  function single(teamIds) {
    const matches = buildWinners(teamIds).flat();
    return finalize({ format: 'single', matches });
  }

  function double(teamIds) {
    const wb = buildWinners(teamIds);
    const k = wb.length;
    const lbRounds = [];
    let lbChampSrc;

    if (k >= 2) {
      let lr = 1;
      let prev = [];
      const w1 = wb[0];
      for (let i = 0; i < w1.length / 2; i++) {
        prev.push(mk('L', lr, i, [{ t: 'L', m: w1[2 * i].id }, { t: 'L', m: w1[2 * i + 1].id }]));
      }
      lbRounds.push(prev);
      for (let j = 1; j <= k - 1; j++) {
        // Drop-in round: losers bracket survivors meet teams that just lost in the winners bracket.
        // Alternate the drop order to avoid quick rematches.
        const drops = wb[j].slice();
        if (j % 2 === 1) drops.reverse();
        lr++;
        const cur = prev.map((m, i) => mk('L', lr, i, [{ t: 'W', m: m.id }, { t: 'L', m: drops[i].id }]));
        lbRounds.push(cur);
        prev = cur;
        if (j < k - 1) {
          lr++;
          const nxt = [];
          for (let i = 0; i < prev.length / 2; i++) {
            nxt.push(mk('L', lr, i, [{ t: 'W', m: prev[2 * i].id }, { t: 'W', m: prev[2 * i + 1].id }]));
          }
          lbRounds.push(nxt);
          prev = nxt;
        }
      }
      lbChampSrc = { t: 'W', m: prev[0].id };
    } else {
      lbChampSrc = { t: 'L', m: wb[0][0].id };
    }

    const wbFinal = wb[k - 1][0];
    const gf1 = mk('GF', 1, 0, [{ t: 'W', m: wbFinal.id }, lbChampSrc]);
    const gf2 = mk('GF', 2, 0, [{ t: 'W', m: gf1.id }, { t: 'L', m: gf1.id }], { reset: true });

    // Put games in a sensible play order (this also sets game numbers).
    const matches = [...wb[0]];
    for (let j = 1; j <= k - 1; j++) {
      matches.push(...(lbRounds[2 * j - 2] || []), ...wb[j], ...(lbRounds[2 * j - 1] || []));
    }
    matches.push(gf1, gf2);
    return finalize({ format: 'double', matches });
  }

  function roundRobin(teamIds) {
    const t = teamIds.slice();
    if (t.length % 2) t.push(BYE);
    const n = t.length;
    const matches = [];
    for (let r = 0; r < n - 1; r++) {
      let idx = 0;
      for (let i = 0; i < n / 2; i++) {
        const a = t[i];
        const b = t[n - 1 - i];
        if (a !== BYE && b !== BYE) {
          matches.push(mk('RR', r + 1, idx++, [{ t: 'team', id: a }, { t: 'team', id: b }]));
        }
      }
      t.splice(1, 0, t.pop()); // circle method: keep first team fixed, rotate the rest
    }
    return finalize({ format: 'rr', matches });
  }

  // Work out the state of every game. Returns { [matchId]: { status, a, b, winner, loser } }
  // status: 'waiting' (teams not known yet), 'ready', 'done', 'bye' (auto-advance), 'skipped'
  function resolve(matches) {
    const byId = new Map(matches.map(m => [m.id, m]));
    const memo = new Map();

    function team(s) {
      if (!s) return undefined;
      if (s.t === 'team') return s.id;
      if (s.t === 'bye') return BYE;
      const r = out(byId.get(s.m));
      return s.t === 'W' ? r.winner : r.loser;
    }

    function out(m) {
      if (!m) return { status: 'waiting' };
      if (memo.has(m.id)) return memo.get(m.id);
      let r = null;
      if (m.reset) {
        const g1m = byId.get(m.src[0].m);
        const g1 = out(g1m);
        if (g1.status !== 'done') r = { status: 'waiting', a: undefined, b: undefined };
        else if (g1m.win === 0) r = { status: 'skipped', a: g1.winner, b: g1.loser };
      }
      if (!r) {
        const a = team(m.src[0]);
        const b = team(m.src[1]);
        if (m.bracket === 'RR') {
          if (m.win === 0 || m.win === 1) {
            r = { status: 'done', a, b, winner: m.win ? b : a, loser: m.win ? a : b };
          } else if (m.win === 'T') {
            r = { status: 'done', a, b, winner: null, loser: null };
          } else r = { status: 'ready', a, b };
        } else if (a === undefined || b === undefined) r = { status: 'waiting', a, b };
        else if (a === BYE && b === BYE) r = { status: 'bye', a, b, winner: BYE, loser: BYE };
        else if (a === BYE) r = { status: 'bye', a, b, winner: b, loser: BYE };
        else if (b === BYE) r = { status: 'bye', a, b, winner: a, loser: BYE };
        else if (m.win === 0 || m.win === 1) {
          r = { status: 'done', a, b, winner: m.win ? b : a, loser: m.win ? a : b };
        } else r = { status: 'ready', a, b };
      }
      memo.set(m.id, r);
      return r;
    }

    const res = {};
    matches.forEach(m => (res[m.id] = out(m)));
    return res;
  }

  // Mark games that will always be byes (hidden in the bracket) and number the real games.
  function finalize(b) {
    if (b.format !== 'rr') {
      const sim = b.matches.map(m => Object.assign({}, m, { win: null }));
      for (let guard = 0; guard < 2000; guard++) {
        const res = resolve(sim);
        let changed = false;
        sim.forEach(m => {
          if (res[m.id].status === 'ready') {
            m.win = 0;
            changed = true;
          }
        });
        if (!changed) break;
      }
      const res = resolve(sim);
      b.matches.forEach(m => {
        if (res[m.id].status === 'bye') m.bye = true;
      });
    }
    let n = 0;
    b.matches.forEach(m => {
      if (!m.bye) m.num = ++n;
    });
    return b;
  }

  function champion(format, matches, res) {
    if (format === 'single') {
      const f = matches[matches.length - 1];
      const r = res[f.id];
      return r.status === 'done' || r.status === 'bye' ? r.winner : null;
    }
    if (format === 'double') {
      const g1 = matches.find(m => m.bracket === 'GF' && m.round === 1);
      const g2 = matches.find(m => m.reset);
      const r1 = res[g1.id];
      if (r1.status !== 'done') return null;
      if (g1.win === 0) return r1.winner;
      const r2 = res[g2.id];
      return r2.status === 'done' ? r2.winner : null;
    }
    return null;
  }

  // Every game whose teams depend (directly or indirectly) on the given game.
  function downstream(matches, id) {
    const deps = new Map();
    matches.forEach(m =>
      m.src.forEach(s => {
        if (s && s.m) {
          if (!deps.has(s.m)) deps.set(s.m, []);
          deps.get(s.m).push(m);
        }
      })
    );
    const seen = new Set();
    const stack = [id];
    while (stack.length) {
      const cur = stack.pop();
      (deps.get(cur) || []).forEach(m => {
        if (!seen.has(m.id)) {
          seen.add(m.id);
          stack.push(m.id);
        }
      });
    }
    return matches.filter(m => seen.has(m.id));
  }

  /* ---------- Adding a late team to a tournament in progress ---------- */

  function cloneMatches(ms) {
    return ms.map(m => Object.assign({}, m, { src: m.src.map(s => (s ? Object.assign({}, s) : s)), scores: m.scores.slice() }));
  }
  // True if every game that already has a result still has the same two teams after the change.
  function keepsResults(before, after) {
    const r0 = resolve(before);
    const r1 = resolve(after);
    return before.every(m => m.win === null || (r1[m.id] && r1[m.id].a === r0[m.id].a && r1[m.id].b === r0[m.id].b));
  }
  // Recompute which games are byes; give any new real games the next game numbers (existing numbers never change).
  function renumber(matches) {
    const sim = matches.map(m => Object.assign({}, m, { win: null }));
    for (let guard = 0; guard < 2000; guard++) {
      const res = resolve(sim);
      let changed = false;
      sim.forEach(m => { if (res[m.id].status === 'ready') { m.win = 0; changed = true; } });
      if (!changed) break;
    }
    const res = resolve(sim);
    let max = 0;
    matches.forEach(m => { if (m.num) max = Math.max(max, m.num); });
    matches.forEach(m => {
      m.bye = res[m.id].status === 'bye';
      if (!m.bye && !m.num) m.num = ++max;
      if (m.bye) delete m.num;
    });
  }
  // Put a new game P directly in front of game D's side s, so P's winner takes that spot.
  function insertBefore(c, D, s, bracket, otherSrc, extra) {
    const P = mk(bracket, D.round - 1, D.index - 0.5 + s * 0.25, [D.src[s], otherSrc], Object.assign({ late: true }, extra || {}));
    D.src[s] = { t: 'W', m: P.id };
    c.splice(c.indexOf(D), 0, P);
    return P;
  }

  function addTeamElim(format, matches, tid) {
    const res = resolve(matches);
    const known = x => x !== undefined && x !== BYE;

    // 1) Fill an empty (bye) spot in the first round.
    for (const pass of [0, 1]) {
      for (const m of matches) {
        if (m.bracket !== 'W' || m.round !== 1 || !m.bye) continue;
        for (let s = 0; s < 2; s++) {
          if (m.src[s].t !== 'bye') continue;
          if (pass === 0 && m.src[1 - s].t === 'bye') continue; // first try spots where they'd get a real game
          const c = cloneMatches(matches);
          c.find(x => x.id === m.id).src[s] = { t: 'team', id: tid };
          if (keepsResults(matches, c)) {
            renumber(c);
            const cm = c.find(x => x.id === m.id);
            return { matches: c, kind: cm.bye ? 'bye-skip' : 'bye', game: cm.num, opp: res[m.id].winner };
          }
        }
      }
    }

    // 2) Play-in game in the winners bracket against a team waiting on its next game.
    const cands = [];
    matches.forEach(D => {
      if (D.bracket !== 'W' || D.win !== null || D.bye) return;
      const r = res[D.id];
      [0, 1].forEach(s => {
        const x = s ? r.b : r.a;
        if (known(x)) cands.push({ D, s, x, waiting: r.status === 'waiting' ? 0 : 1 });
      });
    });
    cands.sort((p, q) => p.waiting - q.waiting || p.D.round - q.D.round || (p.D.num || 0) - (q.D.num || 0));
    for (const cand of cands) {
      const c = cloneMatches(matches);
      const D = c.find(x => x.id === cand.D.id);
      const P = insertBefore(c, D, cand.s, 'W', { t: 'team', id: tid }, { playin: true });
      let lbGame = null;
      if (format === 'double') {
        // Give the play-in loser a spot in the losers bracket so nobody is out after one loss.
        const r1 = resolve(c);
        const lb = c.filter(E => E.bracket === 'L' && E.win === null && !E.bye && r1[E.id].status !== 'bye')
          .sort((p, q) => p.round - q.round || (p.num || 0) - (q.num || 0));
        let placed = false;
        for (const E of lb) {
          for (let s = 0; s < 2 && !placed; s++) {
            const trial = cloneMatches(c);
            const TE = trial.find(x => x.id === E.id);
            insertBefore(trial, TE, s, 'L', { t: 'L', m: P.id }, { playin: true });
            if (keepsResults(matches, trial)) {
              c.length = 0;
              trial.forEach(x => c.push(x));
              placed = true;
              lbGame = TE.id;
            }
          }
          if (placed) break;
        }
        if (!placed) continue;
      }
      if (!keepsResults(matches, c)) continue;
      renumber(c);
      return { matches: c, kind: 'playin', game: c.find(x => x.id === P.id).num, opp: cand.x, next: c.find(x => x.id === cand.D.id).num, lbGame: lbGame && c.find(x => x.id === lbGame).num };
    }

    // 3) Double elimination with the winners bracket finished: enter through the losers bracket.
    if (format === 'double') {
      for (const E of matches.filter(m => m.bracket === 'L' && m.win === null && !m.bye)) {
        const r = res[E.id];
        for (let s = 0; s < 2; s++) {
          const x = s ? r.b : r.a;
          if (!known(x)) continue;
          const c = cloneMatches(matches);
          const P = insertBefore(c, c.find(y => y.id === E.id), s, 'L', { t: 'team', id: tid }, { playin: true });
          if (!keepsResults(matches, c)) continue;
          renumber(c);
          return { matches: c, kind: 'lb', game: c.find(y => y.id === P.id).num, opp: x, next: c.find(y => y.id === E.id).num };
        }
      }
    }
    return null;
  }

  function addTeamRR(matches, teamIds, tid) {
    const c = cloneMatches(matches);
    const maxR = Math.max(0, ...c.map(m => m.round));
    const used = new Set();
    let maxNum = Math.max(0, ...c.map(m => m.num || 0));
    // Play the team that's sitting out in each round.
    for (let r = 1; r <= maxR; r++) {
      const playing = new Set(c.filter(m => m.round === r).flatMap(m => m.src.map(s => s.id)));
      if (playing.has(tid)) continue;
      const sitter = teamIds.find(id => !playing.has(id) && !used.has(id));
      if (!sitter) continue;
      used.add(sitter);
      const idx = c.filter(m => m.round === r).length;
      const m = mk('RR', r, idx, [{ t: 'team', id: sitter }, { t: 'team', id: tid }], { late: true, num: ++maxNum });
      const lastInRound = c.map(x => x.round).lastIndexOf(r);
      c.splice(lastInRound + 1, 0, m);
    }
    // Any teams left: catch-up games in a new round.
    let idx = 0;
    teamIds.filter(id => !used.has(id)).forEach(id => {
      c.push(mk('RR', maxR + 1, idx++, [{ t: 'team', id }, { t: 'team', id: tid }], { late: true, catchup: true, num: ++maxNum }));
    });
    return { matches: c, kind: 'rr', games: teamIds.length };
  }

  function addTeam(format, matches, teamIds, tid) {
    return format === 'rr' ? addTeamRR(matches, teamIds, tid) : addTeamElim(format, matches, tid);
  }

  root.Bracket = { BYE, single, double, roundRobin, resolve, champion, downstream, addTeam };
})(typeof window !== 'undefined' ? window : globalThis);
