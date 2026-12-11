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

  root.Bracket = { BYE, single, double, roundRobin, resolve, champion, downstream };
})(typeof window !== 'undefined' ? window : globalThis);
