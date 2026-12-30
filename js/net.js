'use strict';
// ---------------------------------------------------------------------------------------------
// Online play (remake addition — the 1998 game is hot-seat only).
//
// One computer HOSTS a room and runs the whole game (rules, dice, AI) exactly as in a local game. The others JOIN with the
// room code; they run no rules: they receive the host's state and its presentation events (speech, animations, effects,
// sounds) in order and show them, and when it is their own player's turn the host asks them for the answer (move / tools /
// buy / target / square …) instead of asking the local keyboard.
//
// Transport: WebRTC data channels through PeerJS (js/vendor/peerjs.min.js, MIT) — the public PeerJS broker is only used to
// introduce the browsers to each other. `?net=local` uses a BroadcastChannel instead (tabs of one browser: tests, demos).
//
// Mini-games: every computer plays the mini-game locally from the same seed — you control your own character, the other
// characters are computer stand-ins — then the real scores are collected by the host and shown on everybody's result screen.
//
// game.js is hooked by replacing its top-level functions (say, ask, setAnim, …) with wrappers; a local game never enters them.
// ---------------------------------------------------------------------------------------------
const NET = (() => {
  const N = { mode: null, live: false, quiet: 0, shared: 0, inDayEnd: 0, myIndex: -1, names: [], code: '', autoJoin: null };
  const PFX = 'doramono-v1-';
  const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const mkCode = () => Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
  const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const cleanName = s => String(s || '').replace(/[^\p{L}\p{N}_ \-]/gu, '').trim().slice(0, 12) || 'Guest';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = id => document.getElementById(id);
  const useLocal = () => new URLSearchParams(location.search).get('net') === 'local';
  try { const r = new URLSearchParams(location.search).get('room'); if (r) N.autoJoin = cleanCode(r); } catch (e) {}

  let T = null;                       // transport (host: send(id, m) / broadcast(m); client: send(m))
  let seq = 0;
  const guests = new Map();           // host: guest id -> { name }
  const pending = new Map();          // host: rpc id -> { res, id, def }
  let lastState = '';

  // ------------------------------------------------------------------ transports
  function bcHost(code, cb) {
    const ch = new BroadcastChannel(PFX + code); const ids = new Set();
    ch.onmessage = e => { const m = e.data; if (!m || m.to !== 'host') return;
      if (m.k === 'hello') { ids.add(m.from); ch.postMessage({ to: m.from, k: 'welcome' }); cb.onJoin(m.from, m.name); }
      else if (m.k === 'bye') { if (ids.delete(m.from)) cb.onLeave(m.from); }
      else if (m.k === 'd' && ids.has(m.from)) cb.onData(m.from, m.d); };
    window.addEventListener('pagehide', () => ch.postMessage({ to: '*', k: 'closed' }));
    return Promise.resolve({ send: (id, d) => ch.postMessage({ to: id, k: 'd', d }), broadcast: d => ch.postMessage({ to: '*', k: 'd', d }), close: () => { ch.postMessage({ to: '*', k: 'closed' }); ch.close(); } });
  }
  function bcClient(code, name, cb) {
    return new Promise((res, rej) => {
      const id = 'g' + Math.random().toString(36).slice(2, 10); const ch = new BroadcastChannel(PFX + code); let ok = false;
      ch.onmessage = e => { const m = e.data; if (!m || (m.to !== id && m.to !== '*')) return;
        if (m.k === 'welcome') { ok = true; res({ id, send: d => ch.postMessage({ to: 'host', k: 'd', from: id, d }), close: () => { ch.postMessage({ to: 'host', k: 'bye', from: id }); ch.close(); } }); }
        else if (m.k === 'd' && ok) cb.onData(m.d); else if (m.k === 'closed' && ok) cb.onClose(); };
      window.addEventListener('pagehide', () => ch.postMessage({ to: 'host', k: 'bye', from: id }));
      ch.postMessage({ to: 'host', k: 'hello', from: id, name });
      setTimeout(() => { if (!ok) { ch.close(); rej(new Error(L('Room not found.', 'Không tìm thấy phòng.'))); } }, 2500);
    });
  }
  const pjOpts = () => ({ debug: new URLSearchParams(location.search).has('netdebug') ? 3 : 0 });   // ?netdebug: PeerJS logs in the console
  function loadPeerJS() {
    if (window.Peer) return Promise.resolve();
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'js/vendor/peerjs.min.js'; s.onload = () => res(); s.onerror = () => rej(new Error(L('Could not load the PeerJS library.', 'Không tải được thư viện PeerJS.'))); document.head.appendChild(s); });
  }
  async function pjHost(code, cb) {
    await loadPeerJS();
    return new Promise((res, rej) => {
      const peer = new Peer(PFX + code, pjOpts()); const conns = new Map(); let open = false;
      const api = { send: (id, d) => { const c = conns.get(id); if (c && c.open) c.send(d); }, broadcast: d => { for (const c of conns.values()) if (c.open) c.send(d); }, close: () => { try { peer.destroy(); } catch (e) {} } };
      peer.on('open', () => { open = true; res(api); });
      peer.on('error', e => { if (!open) rej(e); else console.warn('PeerJS:', e.type || e); });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });   // only the introduction server dropped: the game connections stay up
      peer.on('connection', c => {
        c.on('open', () => { conns.set(c.peer, c); cb.onJoin(c.peer, c.metadata && c.metadata.name); });
        c.on('data', d => { if (conns.get(c.peer) === c) cb.onData(c.peer, d); });
        const gone = () => { if (conns.get(c.peer) === c) { conns.delete(c.peer); cb.onLeave(c.peer); } };
        c.on('close', gone); c.on('error', gone);
      });
      setTimeout(() => { if (!open) rej(new Error(L('Timed out reaching the PeerJS server.', 'Hết thời gian chờ máy chủ PeerJS.'))); }, 20000);
    });
  }
  async function pjClient(code, name, cb) {
    await loadPeerJS();
    return new Promise((res, rej) => {
      const peer = new Peer(pjOpts()); let ok = false;
      peer.on('open', id => {
        const c = peer.connect(PFX + code, { reliable: true, serialization: 'json', metadata: { name } });
        c.on('open', () => { ok = true; res({ id, send: d => { if (c.open) c.send(d); }, close: () => { try { peer.destroy(); } catch (e) {} } }); });
        c.on('data', d => cb.onData(d));
        c.on('close', () => { if (ok) cb.onClose(); });
      });
      peer.on('error', e => { if (!ok) rej(new Error(e.type === 'peer-unavailable' ? L('Room not found.', 'Không tìm thấy phòng.') : L('Connection failed (', 'Kết nối thất bại (') + (e.type || e) + ').')); });
      setTimeout(() => { if (!ok) { try { peer.destroy(); } catch (e) {} rej(new Error(L('Timed out.', 'Hết thời gian chờ.'))); } }, 25000);
    });
  }

  // ------------------------------------------------------------------ host: state + events
  const PF = ['char', 'color', 'ai', 'aiLevel', 'x', 'y', 'dir', 'run', 'money', 'deposit', 'accrued', 'steps', 'tools', 'effects', 'shrunk', 'sleeping', 'out', 'luckyGun', 'tunnelShrunk', 'robotTurn', 'sky', 'trail', 'net'];
  function state() {
    return { turn: G.turn, date: G.date.getTime(), endDate: G.endDate.getTime(), dayIndex: G.dayIndex, inflation: G.inflation, mineRate: G.mineRate, jackpot: G.jackpot, finePot: G.finePot, rentPot: G.rentPot,
      shopDiscountDays: G.shopDiscountDays, mineClosedDays: G.mineClosedDays, crazyDays: G.crazyDays, objects: G.objects, highlight: G.highlight,
      players: G.players.map(p => { const o = {}; for (const k of PF) if (p[k] !== undefined) o[k] = p[k]; return o; }),
      lots: G.board.lots.map(l => [l.owner, l.level, l.invested, l.obj || null]) };
  }
  function sync() {
    if (N.mode !== 'host' || !N.live || !T || !G.board || !G.players.length || !G.date || !G.endDate) return;
    let s; try { s = JSON.stringify(state()); } catch (e) { console.error(e); return; }
    if (s !== lastState) { lastState = s; T.broadcast({ t: 's', d: s }); }
  }
  // a presentation event: the state it refers to always goes out first
  function ev(m) { if (N.mode !== 'host' || !N.live || N.quiet || !T) return; sync(); T.broadcast(m); }
  const actor = () => G.players[G.turn];
  const remote = p => (N.mode === 'host' && p && !p.ai && p.net && guests.has(p.net)) ? p.net : null;   // id of the guest who answers for p
  const departed = p => N.mode === 'host' && p && p.net && !guests.has(p.net);                           // an online player who left
  const isLocalHuman = i => { const p = G.players[i]; return N.mode === 'host' ? (!p.ai && !p.net) : i === N.myIndex; };
  function defaultChoice(options) { const i = options.findIndex(o => /No thanks|Keep|Leave|Continue|Back|Close|Thôi khỏi|Giữ|Rời|Tiếp tục|Quay lại|Đóng/.test(o.label)); return i < 0 ? 0 : i; }
  function rpc(id, msg, def) {
    if (!guests.has(id)) return Promise.resolve(def);
    const rid = ++seq; sync();
    return new Promise(res => { pending.set(rid, { res, id, def }); T.send(id, { t: 'rpc', rid, ...msg }); });
  }
  function waiting(p) { setActions([{ label: L(`Waiting for ${N.names[G.players.indexOf(p)] || name(p)}…`, `Đang chờ ${N.names[G.players.indexOf(p)] || name(p)}…`), cls: 'alt', fn: () => {} }]); }

  function wrap(fn, make) { const orig = window[fn]; if (typeof orig !== 'function') { console.warn('net: no function', fn); return; } window[fn] = make(orig); }
  function install() {
    wrap('say', orig => function (p, text, alt) { ev({ t: 'say', i: p ? G.players.indexOf(p) : -1, text, alt: !!alt }); N.quiet++; try { return orig(p, text, alt); } finally { N.quiet--; } });
    wrap('log', orig => function (t) { ev({ t: 'log', s: t }); return orig(t); });
    wrap('sfx', orig => function (n) { ev({ t: 'sfx', n }); return orig(n); });
    wrap('voice', orig => function (p, file) { if (p) ev({ t: 'voice', i: G.players.indexOf(p), file }); return orig(p, file); });
    wrap('music', orig => function (track, loop) { ev({ t: 'music', track, loop: loop !== false }); return orig(track, loop); });
    wrap('setAnim', orig => function (p, state, once) { if (state !== ST.fidget) ev({ t: 'anim', i: G.players.indexOf(p), state, once: !!once }); return orig(p, state, once); });
    wrap('walkStep', orig => function (p, nx, ny, d) { ev({ t: 'walk', i: G.players.indexOf(p), nx, ny, d }); N.quiet++; try { return orig(p, nx, ny, d); } finally { N.quiet--; } });   // the walk animation it starts is part of the 'walk' event
    wrap('playFx', orig => async function (id, x, y, opts = {}) { let key = 0; if (N.mode === 'host' && N.live && !N.quiet) { key = ++seq; ev({ t: 'fx', key, id, x, y, opts }); } const fx = await orig(id, x, y, opts); if (fx && key) fx.netKey = key; return fx; });
    wrap('fxStop', orig => function (fx) { if (fx && fx.netKey) ev({ t: 'fxstop', key: fx.netKey }); return orig(fx); });
    wrap('playScreenFx', orig => function (id, atMarker) { ev({ t: 'screenfx', id }); return orig(id, atMarker); });
    wrap('playMapObj', orig => function (x, y) { ev({ t: 'mapobj', x, y }); return orig(x, y); });
    wrap('focusOn', orig => function (x, y) { ev({ t: 'focus', x, y }); return orig(x, y); });
    wrap('updateHUD', orig => function () { const r = orig(); sync(); return r; });

    // ---- questions: asked on the computer of the player concerned
    wrap('ask', orig => function (p, text, options) {
      const who = p || actor(); const id = remote(who);
      if (!id) { if (departed(who)) { who.ai = true; say(p, text); return Promise.resolve(defaultChoice(options)); } return orig(p, text, options); }
      say(p, text); waiting(who);
      return rpc(id, { k: 'ask', i: p ? G.players.indexOf(p) : -1, text, options: options.map(o => ({ label: String(o.label), cls: o.cls, icon: o.icon, img: o.img })) }, defaultChoice(options))
        .then(v => { setActions([]); return (Number.isInteger(v) && v >= 0 && v < options.length) ? v : defaultChoice(options); });
    });
    wrap('pickCell', orig => function (cells) {
      const who = actor(); const id = remote(who);
      if (!id) { if (N.mode === 'host' && departed(who)) return Promise.resolve(cells[Math.floor(Math.random() * cells.length)]); return orig(cells); }
      G.highlight = {}; cells.forEach(k => G.highlight[k] = 2); waiting(who);
      return rpc(id, { k: 'pick', cells }, cells[0]).then(k => { G.highlight = null; setActions([]); return cells.includes(k) ? k : cells[0]; });
    });
    wrap('waitPlayer', orig => function (p, text) {
      const id = remote(p); if (!id) return orig(departed(p) ? { ai: true } : p, text);
      if (text) say(null, text); waiting(p); return rpc(id, { k: 'cont' }, 0).then(() => setActions([]));
    });
    wrap('chooseTool', orig => function (p, ids) {
      const id = remote(p); if (!id) return departed(p) ? Promise.resolve(null) : orig(p, ids);
      waiting(p); return rpc(id, { k: 'tools', i: G.players.indexOf(p), ids }, null).then(v => { setActions([]); return ids.includes(v) ? v : null; });
    });
    wrap('shopUI', orig => async function (p) {
      const id = remote(p); if (!id) return departed(p) ? [] : orig(p);
      waiting(p); const ops = await rpc(id, { k: 'shop', i: G.players.indexOf(p) }, []); setActions([]);
      const done = []; const stock = shopItems(p);
      for (const op of (Array.isArray(ops) ? ops : []).slice(0, 200)) {   // the guest's shopping list, replayed (and checked) on the real state
        if (op && Number.isInteger(op.buy) && stock.includes(op.buy) && p.money >= shopPrice(op.buy)) { p.money -= shopPrice(op.buy); p.tools[op.buy] = (p.tools[op.buy] || 0) + 1; done.push(op); }
        else if (op && Number.isInteger(op.sell) && p.tools[op.sell] > 0) { p.tools[op.sell]--; p.money += sellBack(op.sell); done.push(op); }
      }
      updateHUD(); return done;
    });
    wrap('showLog', orig => function () { const id = remote(actor()); return id ? rpc(id, { k: 'log' }, 0) : orig(); });
    wrap('systemMenu', orig => function (p) { if (!N.mode) return orig(p); const id = remote(p); return id ? rpc(id, { k: 'sys' }, 0) : miniSystem(); });   // no save / load in an online game

    // ---- windows everybody sees (month end): the host — or the guest whose turn it is — closes them
    wrap('modal', orig => function (html, buttons) {
      if (N.mode !== 'host' || !N.live || !N.shared) return orig(html, buttons);
      const key = ++seq; const ctl = N.inDayEnd ? null : remote(actor()); let rid = 0, viaGuest = null;
      if (ctl) { rid = ++seq; viaGuest = new Promise(res => pending.set(rid, { res, id: ctl, def: 0 })); }
      sync(); T.broadcast({ t: 'modal', key, html, buttons: buttons.map(b => ({ label: String(b.label), cls: b.cls })), ctl, rid });
      const local = orig(html, ctl ? [{ label: L(`Waiting for ${N.names[G.turn] || name(actor())}…`, `Đang chờ ${N.names[G.turn] || name(actor())}…`), cls: 'alt' }] : buttons);
      return (ctl ? viaGuest.then(v => { el('overlay').classList.remove('show'); return Number.isInteger(v) ? v : 0; }) : local).then(v => { T.broadcast({ t: 'modalclose', key }); return v; });
    });
    wrap('settle', orig => async function (players, when) { N.shared++; try { return await orig(players, when); } finally { N.shared--; } });
    wrap('dayEnd', orig => async function () { N.inDayEnd++; try { return await orig(); } finally { N.inDayEnd--; } });
    wrap('gameOver', orig => function () { if (N.mode !== 'host') return orig(); ev({ t: 'over' }); N.quiet++; try { return orig(); } finally { N.quiet--; } });
    wrap('miniGame', orig => function (p) { return N.mode === 'host' && N.live ? hostMiniGame(p) : orig(p); });
    wrap('saveSlot', orig => function (i) { return N.mode ? false : orig(i); });   // an online game never touches the save slots (the daily Auto save included)
    setInterval(sync, 1000);   // safety net: changes that no event announced
  }

  // ------------------------------------------------------------------ mini-games (each computer plays its own copy)
  let mg = null;        // host: { reports: Map(id -> {prize, bonus}), check() }
  const nums = a => Array.isArray(a) && a.length === 4 ? a.map(v => Math.max(0, Math.min(99999, Math.floor(+v || 0)))) : null;
  async function hostMiniGame(p) {
    if (G.mgMask === undefined || G.mgMask === 0xff) G.mgMask = 0;
    let id; do { id = rnd(8); } while (G.mgMask & (1 << id)); G.mgMask |= 1 << id;
    const who = G.players.map(q => (!q.out && !q.sleeping && has(q, A.MINIGAME)) ? { slot: CHAR_INFO[q.char].slot, ai: !!q.ai, hard: isHard(q), name: name(q) } : null);
    say(p, line(p, 16) || L("Let's all play together!", 'Mọi người cùng chơi nào!')); await sleep(600);
    setActions([]); say(null, L(`Mini-game: ${MG.NAMES[id]}`, `Trò chơi nhỏ: ${MG.NAMES[id]}`));
    const seed = Math.floor(Math.random() * 4294967296) >>> 0;
    const expect = new Set(G.players.map((q, i) => who[i] ? remote(q) : null).filter(Boolean));
    const reports = new Map(); let wake = () => {};
    mg = { reports, check: () => wake() };
    sync(); T.broadcast({ t: 'mg', id, who, seed });
    const localWho = who.map((w, i) => w && { ...w, ai: !isLocalHuman(i) });
    const res = await MG.run(id, localWho, { auto: !localWho.some(w => w && !w.ai), seed, final: async (prize, bonus) => {
      const t0 = Date.now();
      while ([...expect].some(g => guests.has(g) && !reports.has(g)) && Date.now() - t0 < 45000) await new Promise(r => { wake = r; setTimeout(r, 1000); });
      G.players.forEach((q, i) => { const r = who[i] && q.net && reports.get(q.net); if (r) { prize[i] = r.prize[i]; bonus[i] = r.bonus[i]; } });   // every online player's own score
      T.broadcast({ t: 'mgfinal', prize, bonus }); return { prize, bonus };
    } });
    mg = null;
    let best = -1, bi = -1;
    G.players.forEach((q, i) => { if (!who[i]) return; q.money += res.prize[i]; log(L(`${name(q)} wins ${res.prize[i]} dorayaki in ${res.name}`, `${name(q)} thắng ${res.prize[i]} bánh rán trong ${res.name}`)); if (res.prize[i] > best) { best = res.prize[i]; bi = i; } });
    if (bi >= 0) { const w = G.players[bi]; say(w, (line(w, 17) || L('Victory!', 'Chiến thắng!')) + L(` (+${best} dorayaki in ${res.name})`, ` (+${best} bánh rán trong ${res.name})`)); if (w === p) sfx('good'); }
    boardMusic(); updateHUD(); await sleep(900);
  }
  let mgFinal = null, mgEarly = null;
  function clientMiniGame(m) {
    mgEarly = null; mgFinal = null;
    const localWho = m.who.map((w, i) => w && { ...w, ai: i !== N.myIndex }); const playing = localWho.some(w => w && !w.ai);
    setActions([]);
    MG.run(m.id, localWho, { auto: !playing, seed: m.seed, final: (prize, bonus) => {
      if (playing) T.send({ t: 'mgrep', prize, bonus });
      if (mgEarly) return mgEarly;
      return new Promise(res => { mgFinal = res; setTimeout(() => res(null), 90000); });
    } }).then(() => { if (G.date) boardMusic(); }, e => console.error(e));
  }

  // ------------------------------------------------------------------ small local windows
  async function miniSystem() {
    while (true) {
      const r = await modal(L(`<h2>System</h2><p>Online game — room <b>${esc(N.code)}</b>. Saving and loading are not available online.</p>`, `<h2>Hệ thống</h2><p>Ván online — phòng <b>${esc(N.code)}</b>. Không lưu và tải ván được khi chơi online.</p>`),
        [{ label: L('Sound: ', 'Âm thanh: ') + (MUSIC.muted ? L('off', 'tắt') : L('on', 'bật')), cls: 'alt' }, { label: N.mode === 'host' ? L('End the game for everyone', 'Kết thúc ván với mọi người') : L('Leave the game', 'Rời ván'), cls: 'red' }, { label: L('Back', 'Quay lại'), cls: 'alt' }]);
      if (r === 0) { el('mute').click(); continue; }
      if (r === 1) { if (await confirmBox(L('Are you sure?', 'Bạn chắc chứ?'))) { leave(); await new Promise(() => {}); } continue; }
      return 0;
    }
  }
  function leave() { try { if (T) T.close(); } catch (e) {} location.href = location.pathname; }
  // HUD tag beside a player's name
  N.tag = i => {
    if (!N.mode || !G.players[i]) return '';
    const mine = N.mode === 'client' ? i === N.myIndex : isLocalHuman(i);
    return (N.names[i] ? `<span class="tag">${esc(N.names[i])}</span>` : '') + (mine ? L('<span class="tag">YOU</span>', '<span class="tag">BẠN</span>') : '');
  };

  // ------------------------------------------------------------------ host: lobby
  function hostCallbacks(onChange) {
    return {
      onJoin(id, nm) {
        if (N.live || guests.size >= 3) { T.send(id, { t: 'err', msg: N.live ? L('That game has already started.', 'Ván đó đã bắt đầu rồi.') : L('The room is full.', 'Phòng đã đầy.') }); return; }
        guests.set(id, { name: cleanName(nm) }); onChange();
      },
      onLeave(id) {
        const g = guests.get(id); if (!g) return; guests.delete(id);
        for (const [rid, pd] of [...pending]) if (pd.id === id) { pending.delete(rid); pd.res(pd.def); }
        if (!N.live) { onChange(); return; }
        if (mg) mg.check();
        G.players.forEach((p, i) => { if (p.net === id && !p.out) { p.ai = true; p.aiLevel = 'normal'; N.names[i] = ''; say(null, L(`${g.name} left the game — the computer plays ${name(p)} from now on.`, `${g.name} đã rời ván — từ giờ máy chơi thay ${name(p)}.`)); } });
        updateHUD();
      },
      onData(id, m) {
        if (!m || !guests.has(id)) return;
        if (m.t === 'ret') { const pd = pending.get(m.rid); if (pd && pd.id === id) { pending.delete(m.rid); pd.res(m.v); } }
        else if (m.t === 'mgrep' && mg) { const prize = nums(m.prize), bonus = nums(m.bonus); if (prize && bonus) { mg.reports.set(id, { prize, bonus }); mg.check(); } }
      },
    };
  }
  async function hostLobby() {
    el('say').textContent = L('Opening a room...', 'Đang mở phòng...');
    let slots = () => [];
    const refresh = () => {   // guests take the "Online player" rows in the order they joined
      const s = slots(); const ids = [...guests.keys()]; let k = 0; const view = [];
      s.forEach((row, i) => { const gid = row.type === 'o' ? ids[k++] : null; row.guest = gid || null;
        const span = el('pwho' + i); if (span) span.textContent = row.type === 'o' ? (gid ? guests.get(gid).name : L('waiting for a player…', 'đang chờ người chơi…')) : '';
        view.push({ type: row.type, char: row.char, who: gid ? guests.get(gid).name : '' }); });
      for (const gid of ids) T.send(gid, { t: 'lobby', slots: view, you: s.findIndex(r => r.guest === gid) });
      return s;
    };
    const cb = hostCallbacks(() => refresh());
    for (let tries = 0; ; tries++) {
      N.code = mkCode();
      try { T = await (useLocal() ? bcHost(N.code, cb) : pjHost(N.code, cb)); break; }
      catch (e) { if (e && e.type === 'unavailable-id' && tries < 4) continue; await modal(L(`<h2>Play online</h2><p>Could not open a room: ${esc((e && (e.message || e.type)) || e)}</p>`, `<h2>Chơi online</h2><p>Không mở được phòng: ${esc((e && (e.message || e.type)) || e)}</p>`), [{ label: 'OK', cls: 'gold' }]); return false; }
    }
    const names = Object.keys(CHAR_INFO); const defaults = ['doraemon', ...names.filter(n => n !== 'doraemon').sort(() => Math.random() - 0.5).slice(0, 3)];
    const link = location.origin + location.pathname + '?room=' + N.code + (useLocal() ? '&net=local' : '');
    const html = `<h2 style="margin-bottom:4px">${L('Play online — your room', 'Chơi online — phòng của bạn')}</h2>
      <div class="lobbyinfo"><span class="roomcode" title="${L('Your friends enter this code under Play online → Join a room', 'Bạn bè nhập mã này ở Chơi online → Vào phòng')}">${N.code}</span><span>${L('Room code — or send this link:', 'Mã phòng — hoặc gửi đường link này:')}<br><input id="roomlink" readonly size="40" value="${esc(link)}"></span></div>
      <div class="opts"><label>${L('Board', 'Bàn cờ')} <select id="mapsel">${MAPS.map((m, i) => `<option value="${i}">${i}. ${m}</option>`).join('')}</select></label><label>${L('Length', 'Độ dài')} <select id="len"><option value="3">${L('3 months (quick)', '3 tháng (nhanh)')}</option><option value="6">${L('6 months', '6 tháng')}</option><option value="12">${L('1 year (original default)', '1 năm (mặc định bản gốc)')}</option></select></label>
      <label class="chk"><input type="checkbox" id="track" checked> ${L('Classic track — mostly walk straight, turn at corners and now and then at forks', 'Đường đi cổ điển — chủ yếu đi thẳng, rẽ ở góc và thỉnh thoảng rẽ ở ngã ba')}</label></div><div class="players">` +
      [0, 1, 2, 3].map(i => `<div class="prow" style="--pc:${COLOR_HEX[COLORS[i]]}"><img class="av" id="pav${i}" src="${AP()}portraits/${defaults[i]}_${COLORS[i]}.png" alt=""><b>P${i + 1}</b>
        <select id="ptype${i}"><option value="h" ${i === 0 ? 'selected' : ''}>${L('This computer', 'Máy này')}</option><option value="o" ${i === 1 ? 'selected' : ''}>${L('Online player', 'Người chơi online')}</option><option value="c" ${i > 1 ? 'selected' : ''}>${L('Computer', 'Máy')}</option></select>
        <select id="pchar${i}">${names.map(n => `<option value="${n}" ${n === defaults[i] ? 'selected' : ''}>${CHAR_INFO[n].name}</option>`).join('')}</select>
        <select id="plevel${i}" title="${L('Computer skill', 'Trình độ của máy')}"><option value="normal">${L('Normal (original AI)', 'Thường (AI bản gốc)')}</option><option value="hard">${L('Hard', 'Khó')}</option></select><span class="pwho" id="pwho${i}"></span></div>`).join('') +
      L(`</div><p class="muted" style="margin:0">An empty "Online player" row is played by the computer. Mini-games: everyone plays on their own screen.</p>`, `</div><p class="muted" style="margin:0">Dòng "Người chơi online" còn trống sẽ do máy chơi. Trò chơi nhỏ: mỗi người chơi trên màn hình của mình.</p>`);
    const clicked = modal(html, [{ label: L('Start', 'Bắt đầu'), cls: 'gold' }, { label: L('Cancel', 'Hủy'), cls: 'alt' }]);
    slots = () => [0, 1, 2, 3].map(i => ({ type: el('ptype' + i).value, char: el('pchar' + i).value, level: el('plevel' + i).value }));
    [0, 1, 2, 3].forEach(i => { const lv = () => { el('plevel' + i).style.visibility = el('ptype' + i).value === 'c' ? 'visible' : 'hidden'; };
      el('pchar' + i).onchange = () => { el('pav' + i).src = `${AP()}portraits/${el('pchar' + i).value}_${COLORS[i]}.png`; refresh(); };
      el('ptype' + i).onchange = () => { lv(); refresh(); }; lv(); });
    refresh();
    if ((await clicked) !== 0) { T.close(); T = null; guests.clear(); return false; }
    const s = refresh(); const chars = s.map(r => r.char);
    for (let i = 1; i < 4; i++) if (chars.indexOf(chars[i]) < i) chars[i] = names.find(n => !chars.includes(n));   // no duplicate characters (as the local setup)
    const owners = s.map(r => r.guest); const ai = s.map(r => r.type === 'c' || (r.type === 'o' && !r.guest));
    if (ai.every(Boolean)) ai[0] = false;
    const level = s.map(r => r.level); N.names = owners.map(g => g ? guests.get(g).name : '');
    const cfg = { chars, mapSel: +el('mapsel').value, months: +el('len').value, trackMode: el('track').checked, names: N.names };
    RULES.months = cfg.months; G.mapSel = cfg.mapSel; G.cheatSteer = false; G.trackMode = cfg.trackMode;
    N.mode = 'host'; N.live = true; lastState = '';
    for (const gid of guests.keys()) T.send(gid, { t: 'start', you: owners.indexOf(gid), ...cfg });
    await setup({ chars, ai, level, owners });
    return true;
  }

  // ------------------------------------------------------------------ client
  const queue = []; let busy = false, started = null, fxMap = new Map(), openKey = 0;
  async function pump() { if (busy) return; busy = true; while (queue.length) { const m = queue.shift(); try { await handle(m); } catch (e) { console.error('net:', e); } } busy = false; }
  const ret = (rid, v) => { if (T) T.send({ t: 'ret', rid, v }); };
  // the host's HTML is shown as text + a few harmless tags only (a room can be hosted by anybody)
  function safeHtml(html) {
    const doc = new DOMParser().parseFromString('<div>' + String(html) + '</div>', 'text/html'); const OK = new Set(['DIV', 'H2', 'P', 'B', 'I', 'SMALL', 'BR', 'SPAN', 'TABLE', 'TBODY', 'TR', 'TH', 'TD']);
    const walk = n => { for (const c of [...n.children]) { if (!OK.has(c.tagName)) { c.replaceWith(doc.createTextNode(c.textContent)); continue; }
      for (const a of [...c.attributes]) { const keep = a.name === 'class' || (a.name === 'style' && /^color:\s*#[0-9a-f]{3,8};?$/i.test(a.value)); if (!keep) c.removeAttribute(a.name); } walk(c); } };
    walk(doc.body); return doc.body.firstChild.innerHTML;
  }
  function applyState(d) {
    const first = !G.date;
    G.turn = d.turn; G.date = new Date(d.date); G.endDate = new Date(d.endDate); G.dayIndex = d.dayIndex; G.inflation = d.inflation; G.mineRate = d.mineRate; G.jackpot = d.jackpot; G.finePot = d.finePot; G.rentPot = d.rentPot;
    G.shopDiscountDays = d.shopDiscountDays; G.mineClosedDays = d.mineClosedDays; G.crazyDays = d.crazyDays; G.objects = d.objects || [];
    if (!G.onCell) G.highlight = d.highlight || null;   // while I am choosing a square my own highlight stays
    d.players.forEach((q, i) => { const p = G.players[i]; if (!p) return; for (const k of PF) { if (k in q) p[k] = q[k]; else delete p[k]; } });
    d.lots.forEach(([o, lv, inv, obj], i) => { const l = G.board.lots[i]; if (l) { l.owner = o; l.level = lv; l.invested = inv; l.obj = obj || null; } });
    if (first) { for (const p of G.players) setAnim(p, p.sleeping ? ST.sleep : idleState(p)); const me = G.players[N.myIndex] || G.players[0]; focusOn(me.x, me.y); cam.x = cam.tx; cam.y = cam.ty; boardMusic(); }
    updateHUD();
  }
  async function handle(m) {
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'err') { T.close(); T = null; await modal(L(`<h2>Play online</h2><p>${esc(m.msg)}</p>`, `<h2>Chơi online</h2><p>${esc(m.msg)}</p>`), [{ label: 'OK', cls: 'gold' }]); location.href = location.pathname; return; }
    if (m.t === 'lobby') { const v = el('lobbyview'); if (v) v.innerHTML = '<div class="players">' + m.slots.map((s, i) => `<div class="prow" style="--pc:${COLOR_HEX[COLORS[i]]}"><b>P${i + 1}</b> <span>${esc((CHAR_INFO[s.char] || {}).name || '?')}</span> <span class="pwho">${s.type === 'c' ? L('Computer', 'Máy') : s.type === 'h' ? L('Host', 'Chủ phòng') : esc(s.who || L('waiting…', 'đang chờ…'))}${i === m.you ? L(' — <b>you</b>', ' — <b>bạn</b>') : ''}</span></div>`).join('') + '</div>' + (m.you < 0 ? L('<p class="muted">The host has not given you a player yet.</p>', '<p class="muted">Chủ phòng chưa xếp nhân vật cho bạn.</p>') : ''); return; }
    if (m.t === 'start') {
      N.mode = 'client'; N.live = true; N.myIndex = m.you; N.names = (m.names || []).map(n => n ? cleanName(n) : '');
      el('overlay').classList.remove('show'); setActions([]);
      RULES.months = +m.months || 3; G.trackMode = !!m.trackMode; G.cheatSteer = false;
      el('say').textContent = L('Loading the board and character animations...', 'Đang tải bàn cờ và hoạt ảnh nhân vật...');
      const chars = m.chars.filter(c => CHAR_INFO[c]); if (chars.length !== 4) throw new Error('bad start message');
      await Promise.all([loadMap(+m.mapSel || 0), loadCharAnims(chars)]);
      G.players = chars.map((c, i) => ({ char: c, color: i, ai: false, x: 0, y: 0, dir: 0, run: 1, anim: null, money: 0, deposit: 0, accrued: 0, steps: 0, tools: {}, effects: [], shrunk: false, sleeping: 0, out: false }));
      G.humans = 2; if (started) started();
      return;
    }
    if (N.mode !== 'client') return;
    const P = i => G.players[i];
    switch (m.t) {
      case 's': applyState(JSON.parse(m.d)); break;
      case 'say': say(m.i >= 0 ? P(m.i) : null, String(m.text), m.alt); break;
      case 'log': log(String(m.s)); break;
      case 'sfx': if (m.n in SFX) sfx(m.n); break;
      case 'voice': if (P(m.i) && /^[a-z]_\d{3}$/.test(m.file)) voice(P(m.i), m.file); break;
      case 'music': music(+m.track || 0, m.loop); break;
      case 'anim': if (P(m.i) && G.date) setAnim(P(m.i), +m.state, false); if (P(m.i) && m.once && P(m.i).anim) P(m.i).anim.once = true; break;
      case 'walk': { const p = P(m.i); if (!p || !G.date) break;
        p.dir = m.d; setAnim(p, has(p, A.FLY) ? ST.fly : ST.walk); p.anim.walking = true; p.anim.from = [p.x, p.y]; p.anim.to = [m.nx, m.ny]; break; }
      case 'fx': { const pr = playFx(m.id, m.x, m.y, m.opts || {}); fxMap.set(m.key, pr); if (!(m.opts && m.opts.hold)) pr.then(() => fxMap.delete(m.key)); break; }
      case 'fxstop': { const pr = fxMap.get(m.key); fxMap.delete(m.key); if (pr) pr.then(fx => fx && fxStop(fx)); break; }
      case 'screenfx': playScreenFx(m.id); break;
      case 'mapobj': playMapObj(m.x, m.y); break;
      case 'focus': focusOn(m.x, m.y); break;
      case 'modal': { openKey = m.key; const mine = m.ctl && T && m.ctl === T.id;
        const pr = modal(safeHtml(m.html), mine ? m.buttons.map(b => ({ label: String(b.label), cls: b.cls })) : [{ label: 'OK', cls: 'alt' }]);
        if (mine) pr.then(v => ret(m.rid, v)); break; }
      case 'modalclose': if (openKey === m.key) { openKey = 0; el('overlay').classList.remove('show'); } break;
      case 'mg': clientMiniGame(m); break;
      case 'mgfinal': { const r = { prize: nums(m.prize), bonus: nums(m.bonus) }; if (r.prize && r.bonus) { if (mgFinal) { mgFinal(r); mgFinal = null; } else mgEarly = r; } break; }
      case 'over': clientGameOver(); break;
      case 'rpc': answer(m); break;   // not awaited: the events keep flowing while I think
    }
  }
  function answer(m) {
    const p = m.i >= 0 ? G.players[m.i] : null; const done = v => ret(m.rid, v);
    if (m.k === 'ask') ask(p, String(m.text), (m.options || []).map(o => ({ label: String(o.label), cls: o.cls, icon: o.icon, img: typeof o.img === 'string' && /^assets\/[\w\/.\-]+$/.test(o.img) ? o.img : undefined }))).then(done);
    else if (m.k === 'pick') pickCell(m.cells || []).then(done);
    else if (m.k === 'cont') waitPlayer({ ai: false }).then(() => done(0));
    else if (m.k === 'tools') { if (p) chooseTool(p, (m.ids || []).map(Number)).then(done); else done(null); }
    else if (m.k === 'shop') { if (p) shopUI(p).then(done); else done([]); }
    else if (m.k === 'log') showLog().then(() => done(0));
    else if (m.k === 'sys') miniSystem().then(() => done(0));
    else done(null);
  }
  let ended = false;    // client: the final ranking is on screen — the host going away after that is not news
  async function clientGameOver() {
    ended = true;
    const ranked = G.players.map((p, i) => ({ p, i, worth: worth(p) })).sort((a, b) => b.worth - a.worth);
    music(ranked[0].i === N.myIndex ? 4 : 6, ranked[0].i === N.myIndex);
    await modal(L(`<h2>Game over — ${name(ranked[0].p)} wins!</h2><table class="rank">`, `<h2>Kết thúc ván — ${name(ranked[0].p)} thắng!</h2><table class="rank">`) + ranked.map((r, k) => `<tr><td>${k + 1}</td><td style="color:${COLOR_HEX[COLORS[r.p.color]]}">${name(r.p)}</td><td>${r.worth} ${L('dorayaki', 'bánh rán')}</td><td>${L('Rank', 'Hạng')} ${'SABCDE'[Math.min(5, k + (k ? 1 : 0))]}</td></tr>`).join('') + `</table>`, [{ label: L('Back to the title', 'Về màn hình chính') }]);
    leave();
  }
  async function joinLobby(prefill) {
    let nick = ''; try { nick = localStorage.getItem('dora.nick') || ''; } catch (e) {}
    const r = await modal(`<h2>${L('Join a room', 'Vào phòng')}</h2><div class="lobbyinfo"><label>${L('Room code', 'Mã phòng')} <input id="jcode" size="8" maxlength="8" value="${esc(prefill || '')}" style="text-transform:uppercase"></label><label>${L('Your name', 'Tên của bạn')} <input id="jname" size="12" maxlength="12" value="${esc(nick)}"></label></div>
      <p class="muted">${L('Ask the host for the 5-character code shown in their room window.', 'Hỏi chủ phòng mã 5 ký tự hiện trong cửa sổ phòng của họ.')}</p>`, [{ label: L('Join', 'Vào phòng'), cls: 'gold' }, { label: L('Back', 'Quay lại'), cls: 'alt' }]);
    if (r !== 0) return false;
    const code = cleanCode(el('jcode').value), nm = cleanName(el('jname').value); try { localStorage.setItem('dora.nick', nm); } catch (e) {}
    if (!code) return false;
    N.code = code; el('say').textContent = L('Connecting to room ', 'Đang kết nối tới phòng ') + code + '...';
    const go = new Promise(res => { started = res; });
    const cb = { onData: m => { queue.push(m); pump(); }, onClose: async () => { if (!T) return; T = null; if (ended) return; await modal(L('<h2>Play online</h2><p>The host left — the game is over.</p>', '<h2>Chơi online</h2><p>Chủ phòng đã rời đi — ván chơi kết thúc.</p>'), [{ label: 'OK', cls: 'gold' }]); location.href = location.pathname; } };
    try { T = await (useLocal() ? bcClient(code, nm, cb) : pjClient(code, nm, cb)); }
    catch (e) { await modal(`<h2>Join a room</h2><p>${esc((e && e.message) || e)}</p>`, [{ label: 'OK', cls: 'gold' }]); return false; }
    const wait = modal(L(`<h2>Room ${esc(code)}</h2><p>Connected as <b>${esc(nm)}</b>. Waiting for the host to start the game…</p><div id="lobbyview"></div>`, `<h2>Phòng ${esc(code)}</h2><p>Đã kết nối với tên <b>${esc(nm)}</b>. Đang chờ chủ phòng bắt đầu ván…</p><div id="lobbyview"></div>`), [{ label: L('Leave', 'Rời phòng'), cls: 'alt' }]);
    const what = await Promise.race([go.then(() => 'go'), wait.then(() => 'leave')]);
    if (what === 'leave' && N.mode !== 'client') { const t = T; T = null; if (t) t.close(); return false; }
    return true;
  }
  N.lobby = async function (code) {
    if (code) return joinLobby(code);
    const r = await modal(L(`<h2>Play online</h2><p>Each player uses their own computer. One of you <b>hosts a room</b> and sets the game up; the others <b>join</b> with the room code. The host's computer runs the game, so it has to stay open until the end.</p>`, `<h2>Chơi online</h2><p>Mỗi người chơi dùng máy riêng của mình. Một người <b>tạo phòng</b> và thiết lập ván; những người còn lại <b>vào phòng</b> bằng mã phòng. Máy của chủ phòng chạy cả ván chơi nên phải mở đến hết ván.</p>`),
      [{ label: L('Host a room', 'Tạo phòng'), cls: 'gold' }, { label: L('Join a room', 'Vào phòng') }, { label: L('Back', 'Quay lại'), cls: 'alt' }]);
    if (r === 2) return false;
    return r === 0 ? hostLobby() : joinLobby('');
  };
  N._debug = { guests, pending, state };
  install();
  return N;
})();
