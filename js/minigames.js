'use strict';
// ---------------------------------------------------------------------------------------------
// The 8 mini-games of Doraemon Monopoly, rebuilt from the decompiled MGame00–07 classes
// (FUN_0041d230 … FUN_0042b120) and the lobby class FUN_00418530, using the original
// MGame*.SPR/DAT/BG assets exported by tools/export_minigames.py (assets/mg, data/mg.json).
// 30 logic ticks per second (the timer's clock hand advances every 30 ticks). 640×480 screen:
// the game area is the top 640×336, the bottom 144 px is the lobby panel (MiniGame.SPR #64).
// Prizes: each game fills prize[i] (exe lobby+0x38, paid out) and bonus[i] (+0x48, shown on the
// result screen) — see each game's `scores`. In the board game only the prize is paid (FUN_00445ca5 reads
// +0x38 via FUN_0041aaab); prize+bonus is summed only in the standalone mini-game mode (FUN_0045c5fc, DAT_004cc7b4).
// ---------------------------------------------------------------------------------------------
const MG = (() => {
  const TPS = 30;
  const NAMES = [L('Dorayaki Catch', 'Hứng bánh rán'), L('Flag Up, Flag Down', 'Cờ lên, cờ xuống'), L('220 m Dash', 'Chạy 220 m'), L('Sprint to the Camera', 'Chạy về phía máy quay'), L('Birthday Cake Dash', 'Chạy đua bánh sinh nhật'), L('Janken Machine', 'Máy oẳn tù tì'), L('Gadget Ladder', 'Thang bảo bối'), L('Trampoline to Space', 'Bạt nhún lên vũ trụ')];
  const HOWTO = [
    L('Catch the falling dorayaki in your sack: ◀ / ▶ to run left and right. Watch out for the bottles — they knock you out for a moment. 22 🥞 per dorayaki.', 'Hứng bánh rán rơi vào bao: ◀ / ▶ để chạy sang trái, phải. Coi chừng mấy cái chai — trúng là choáng một lúc. 22 🥞 mỗi bánh.'),
    L('Copy the referee: ◀ flips your RED flag, ▶ flips your BLUE flag. Match the referee\'s flags after every real move — he feints too! One mistake and you are out. 20 🥞 per correct move.', 'Làm theo trọng tài: ◀ lật cờ ĐỎ, ▶ lật cờ XANH. Sau mỗi động tác thật, cờ của bạn phải giống cờ trọng tài — ông ấy còn giả vờ nữa! Sai một lần là bị loại. 20 🥞 mỗi lần đúng.'),
    L('Run 220 m: press ◀ and ▶ alternately as fast as you can. 6 🥞 per 4 steps, +100/200/300 🥞 for 3rd/2nd/1st place, plus a time bonus.', 'Chạy 220 m: bấm ◀ và ▶ luân phiên thật nhanh. 6 🥞 mỗi 4 bước, +100/200/300 🥞 cho hạng 3/2/1, cộng thêm thưởng thời gian.'),
    L('Sprint toward the camera: mash ◀ and ▶ alternately. The light flashes on every good step. 7 🥞 per 4 steps.', 'Chạy nước rút về phía máy quay: bấm ◀ và ▶ luân phiên liên tục. Đèn nháy sáng ở mỗi bước đúng. 7 🥞 mỗi 4 bước.'),
    L('220 m with birthday cakes: tap ▶ repeatedly to run, ◀ to jump. Cakes give +20 time bonus, presents trip you up. 6 🥞 per 4 steps, +100/200/300 🥞 for the podium.', 'Chạy 220 m với bánh sinh nhật: bấm ▶ liên tục để chạy, ◀ để nhảy. Bánh kem cho +20 thưởng thời gian, hộp quà làm bạn vấp ngã. 6 🥞 mỗi 4 bước, +100/200/300 🥞 cho ba hạng đầu.'),
    L('Beat the machine at rock-paper-scissors: ▶ changes your hand, ◀ plays it. You must WIN (a draw counts as a loss). 25 🥞 per win.', 'Thắng cái máy oẳn tù tì: ▶ đổi kiểu tay, ◀ ra tay. Phải THẮNG (hòa tính là thua). 25 🥞 mỗi lần thắng.'),
    L('Climb the gadget ladder: the red arrows point at a gadget two rows up. Of the two boxes right above you, press ◀ (left box) or ▶ (right box) for the one holding that same gadget — right = you climb one row, wrong = you slip. 20 🥞 per correct box.', 'Leo thang bảo bối: mũi tên đỏ chỉ vào một bảo bối ở hai hàng phía trên. Trong hai hộp ngay trên đầu bạn, bấm ◀ (hộp trái) hoặc ▶ (hộp phải) để chọn hộp chứa đúng bảo bối đó — đúng thì leo lên một hàng, sai thì tụt xuống. 20 🥞 mỗi hộp đúng.'),
    L('Bounce as high as you can: press ◀ exactly when the trampoline is fully squashed (PERFECT = +40 power). When a dorayaki lights up next to you, press ▶ to grab it. 10 🥞 per 4 km of your best height, 20 🥞 per dorayaki.', 'Nhún càng cao càng tốt: bấm ◀ đúng lúc bạt nhún bị ép xuống hết cỡ (PERFECT = +40 lực). Khi có bánh rán sáng lên bên cạnh, bấm ▶ để chộp lấy. 10 🥞 mỗi 4 km độ cao tốt nhất, 20 🥞 mỗi bánh rán.'),
  ];
  const SKILL = [3, 5, 1, 4, 3, 2, 3];
  const SK = P => P.hard ? Math.max(0, SKILL[P.slot] - 2) : SKILL[P.slot];   // Hard AI (remake option): two skill steps better, never below the best table value   // per character (exe tables in every MGame player ctor: Doraemon 3, Nobita 5, Dorami 1, Shizuka 4, Gian 3, Suneo 2, Yellow 3; lower = better)
  const PORTRAIT = 153;                   // MiniGame.SPR 153..159 = the 7 characters in slot order
  const IM = {}; let META = null;
  // online play: every computer starts a mini-game from the same seed (opts.seed) — otherwise Math.random
  let RNG = Math.random;
  const seeded = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };   // mulberry32
  const rnd = (n) => Math.floor(RNG() * n);
  function load(src) { return (typeof loadImage === 'function' ? loadImage(src) : new Promise((res, rej) => { const im = new Image(); im.onload = () => { im.sw = im.width; im.sh = im.height; res(im); }; im.onerror = rej; im.src = src; })).catch(() => null); }
  async function preload(g) {
    if (!META) META = await fetch('data/mg.json', { cache: 'no-cache' }).then(r => r.json());
    const jobs = [];
    for (const key of ['L', String(g)]) {
      const m = META[key];
      for (const s of Object.keys(m.sprites)) { const k = key + '/' + s; if (!IM[k]) jobs.push(load(`assets/mg/${key}/s_${String(s).padStart(3, '0')}.png`).then(im => IM[k] = im)); }
      m.bg.forEach((b, i) => { const k = key + '/bg' + i; if (!IM[k]) jobs.push(load(`assets/mg/${key}/bg_${i}.png`).then(im => IM[k] = im)); });
    }
    await Promise.all(jobs);
  }
  // draw one sprite: RLE sprites use their hotspot, PCX pieces are positioned by the caller
  function spr(ctx, key, idx, x, y, scale) {
    const im = IM[key + '/' + idx], meta = META[key].sprites[idx]; if (!im || !meta) return;
    if (scale && scale !== 1) ctx.drawImage(im, x + meta[0] * scale, y + meta[1] * scale, im.sw * scale, im.sh * scale);
    else ctx.drawImage(im, x + meta[0], y + meta[1], im.sw, im.sh);
  }
  function pcx(ctx, key, idx, x, y) { const im = IM[key + '/' + idx]; if (im) ctx.drawImage(im, x, y, im.sw, im.sh); }
  function animFrames(key, a) { const an = META[key].anims[a]; return an ? an.nf : 1; }
  function anim(ctx, key, a, f, x, y, scale) {
    const an = META[key].anims[a]; if (!an) return;
    const fr = an.frames[Math.max(0, Math.min(an.nf - 1, f))] || [];
    for (const s of fr) spr(ctx, key, s[0], x + s[1] * (scale || 1), y + s[2] * (scale || 1), scale);
  }
  function sprMeta(key, idx) { return META[key].sprites[idx]; }
  // sound: the mini-game SFX ids are the global sfx table (assets/sfx/sfx_NNN.wav)
  function snd(n) { try { const a = new Audio(`assets/sfx/sfx_${String(n).padStart(3, '0')}.wav`); a.volume = 0.5; a.play().catch(() => {}); } catch (e) {} }
  // small helper object: an animation player (loop or once)
  class Anim { constructor(key, a, loop = true) { this.key = key; this.a = a; this.f = 0; this.loop = loop; this.done = false; this.nf = animFrames(key, a); }
    set(a, loop = true) { if (this.a !== a) { this.a = a; this.f = 0; this.done = false; this.nf = animFrames(this.key, a); } this.loop = loop; return this; }
    tick() { if (this.done) return; this.f++; if (this.f >= this.nf) { if (this.loop) this.f = 0; else { this.f = this.nf - 1; this.done = true; } } }
    draw(ctx, x, y, scale) { anim(ctx, this.key, this.a, this.f, x, y, scale); } }
  function digits(ctx, n, x, y, big) {   // big digits 16..25 (66×82), small 26..35 (19×32)
    const s = String(Math.max(0, Math.floor(n))); let cx = x;
    for (const ch of s) { const idx = (big ? 16 : 26) + (+ch); const im = IM['L/' + idx]; if (im) { ctx.drawImage(im, cx, y, im.sw, im.sh); cx += im.sw + (big ? 2 : 0); } }
    return cx;
  }
  function text(ctx, t, x, y, size, color, align) { ctx.font = `bold ${size}px "Trebuchet MS", sans-serif`; ctx.textAlign = align || 'left'; ctx.lineWidth = 4; ctx.strokeStyle = '#000'; ctx.strokeText(t, x, y); ctx.fillStyle = color || '#fff'; ctx.fillText(t, x, y); ctx.textAlign = 'left'; }

  // ---------------- the games. Each: constructor(P) with P = [{slot, ai, name}] (index = colour 0..3, null if absent)
  //                  tick(inp) with inp[i] = {a, b, ad, bd} (held / pressed this tick), draw(ctx), done, prize[], bonus[], timer
  // Game 0 — Dorayaki catch (FUN_0041d96d; player FUN_0041e0d0/FUN_0041e601; objects FUN_0041efcd/FUN_0041f3f3/FUN_0041f07e)
  class Catch {
    constructor(P) {
      this.P = P; this.timer = 0x546; this.bgm = 0; this.prize = [0, 0, 0, 0]; this.bonus = [0, 0, 0, 0];
      this.pl = P.map((p, i) => p && { i, x: i * 100 + 100, y: 0xc4, dir: 1, st: 1, n: 0, an: new Anim('0', i * 10 + 2), stun: 0 });
      this.obj = []; for (let i = 0; i < 8; i++) this.obj.push(this.spawn({ an: new Anim('0', 40) }));
    }
    spawn(o) { o.x = rnd(0x220) + 0x30; o.y = -60; o.wait = rnd(40) + 1; o.bad = rnd(4) === 0; o.st = 'wait'; o.w = 56; o.h = 56; o.an.set(40 + (o.bad ? 6 : 0)); return o; }
    setState(p, st) { if (p.st === st) return; p.st = st; const base = p.i * 10, right = p.dir === 1;
      const a = { 1: right ? 2 : 3, 2: right ? 0 : 1, 4: right ? 4 : 5, 8: right ? 6 : 7, 16: right ? 8 : 9 }[st]; p.an.set(base + a, st === 1 || st === 2); }
    aiInput(p) {   // FUN_0041ea36: score the objects in my 160 px lane, chase the best one
      let best = -1, bs = 0;
      this.obj.forEach((o, k) => { if (o.st !== 'fall' || o.bad) return; const ox = o.x + 28, oy = o.y + 28; if (ox < p.i * 160 || ox > p.i * 160 + 160) return;
        let s = 10; if (oy > p.y + 0x42 || oy <= 0x14) return;
        if (ox >= p.x - 0x50 && ox <= p.x + 200) s += 5; if (ox >= p.x - 0x1c && ox <= p.x + 0x82) s += 10;
        if (oy < p.y + 0x2e && oy > p.y - 0x14) s += 15; else if (oy < p.y - 0x14 && oy > p.y - 0x58) s += 10; else if (oy < p.y - 0x58) s += 5;
        if (ox >= p.x + 0x18 && ox <= p.x + 0x7c) s += 10;
        if (s > bs) { bs = s; best = k; } });
      if (best < 0) return { a: false, b: false };
      const ox = this.obj[best].x + 28;
      if (p.dir === 1) { if (ox >= p.x + 0x18 && ox <= p.x + 0x44) return { a: false, b: true }; if (ox < p.x + 0x18) return { a: true, b: false }; if (ox > p.x + 0x7c) return { a: false, b: true }; }
      else { if (ox >= p.x + 0x4c && ox <= p.x + 0x7c) return { a: true, b: false }; if (ox > p.x + 0x7c) return { a: false, b: true }; if (ox < p.x + 0x18) return { a: true, b: false }; }
      return { a: false, b: false };
    }
    tick(inp) {
      this.timer--;
      for (const o of this.obj) {
        o.an.tick();
        if (o.st === 'wait') { if (--o.wait <= 0) { o.st = 'fall'; } }
        else if (o.st === 'fall') { o.y += 6; if (o.y > 0x117) { o.st = 'land'; o.an.set(41 + (o.bad ? 6 : 0), false); o.t = 20; snd(o.bad ? 0x67 : 0x68); } }
        else if (o.st === 'land') { if (--o.t <= 0) { o.st = 'blink'; o.t = 20; } }
        else if (o.st === 'blink') { if (--o.t <= 0) this.spawn(o); }
      }
      for (const p of this.pl) {
        if (!p) continue; const k = this.P[p.i].ai ? this.aiInput(p) : inp[p.i];
        p.an.tick();
        if (p.st !== 16) for (const o of this.obj) {   // catch test (FUN_0041e601)
          if (o.st !== 'fall') continue; const ox = o.x + 28, oy = o.y + 28;
          if (oy < p.y + 0x2e || oy > p.y + 0x42) continue;
          const inNet = p.dir === 2 ? (ox >= p.x + 0x18 && ox <= p.x + 0x44) : (ox >= p.x + 0x4c && ox <= p.x + 0x7c);
          if (!inNet) continue;
          if (!o.bad) { p.n++; this.setState(p, 8); snd(21); } else { this.setState(p, 16); }
          this.spawn(o); break;
        }
        const left = k.a, right = k.b;
        if (p.st === 1) { if (left) { if (p.dir === 1) this.setState(p, 2); else { this.setState(p, 4); p.dir = 1; } } else if (right) { if (p.dir === 2) this.setState(p, 2); else { this.setState(p, 4); p.dir = 2; } } }
        else if (p.st === 2) { if (!left && !right) this.setState(p, 1); else if (left) { if (p.dir === 1) { if (p.x > 6) p.x -= 6; } else { this.setState(p, 4); p.dir = 1; } } else if (right) { if (p.dir === 2) { if (p.x < 0x216) p.x += 6; } else { this.setState(p, 4); p.dir = 2; } } }
        else if ((p.st === 4 || p.st === 8 || p.st === 16) && p.an.done) this.setState(p, 1);
        this.prize[p.i] = p.n;
      }
      if (this.timer <= 0) { this.done = true; for (const p of this.pl) if (p) this.prize[p.i] = Math.floor(p.n * 22 * G.inflation); }
    }
    draw(ctx) {
      ctx.drawImage(IM['0/bg0'], 0, 0, 640, 480);
      const all = [...this.obj.map(o => ({ y: o.y + 56, d: () => o.st !== 'wait' && (o.st !== 'blink' || (o.t & 2)) && o.an.draw(ctx, o.x, o.y) })),
                   ...this.pl.filter(Boolean).map(p => ({ y: p.y + 140, d: () => p.an.draw(ctx, p.x, p.y) }))].sort((a, b) => a.y - b.y);
      for (const it of all) it.d();
    }
  }
  // Game 1 — flag up/down (FUN_0041ff26; referee FUN_0042167e/FUN_00421817; judge FUN_00420758)
  class Flags {
    constructor(P) {
      this.P = P; this.timer = 0x1c2 * 3; this.prize = [0, 0, 0, 0]; this.bonus = [0, 0, 0, 0]; this.t = 0; this.phase = 0; this.wait = 0;
      this.ref = { pose: 0, st: 2, an: new Anim('1', 4), real: true, feint: 0, hold: 0, idle: 0 };
      this.pl = P.map((p, i) => p && { i, x: i * 0x8c + 0x28, y: 0xaf, pose: 0, st: 2, ok: 0, out: false, an: new Anim('1', i), mark: null, delay: 0 });
    }
    // transitions: pose bit0 = red flag up, bit1 = blue flag up; anim offset table from FUN_0042167e / FUN_00420f5f
    flip(o, idx, flag) {   // flag 4 = red, 8 = blue
      const tbl = { 0: { 4: [1, 25], 8: [2, 20] }, 1: { 4: [0, 30], 8: [3, 35] }, 2: { 4: [3, 15], 8: [0, 10] }, 3: { 4: [2, 40], 8: [1, 45] } }[o.pose][flag];
      o.pose = tbl[0]; o.st = 3; o.an.set(tbl[1] + idx, false);
    }
    tick(inp) {
      this.timer--; this.t++; const R = this.ref; R.an.tick();
      for (const p of this.pl) if (p) { p.an.tick(); if (p.mark) { p.mark.tick(); } }
      if (this.phase === 0) { if (this.t > 0x27) { this.phase = 1; this.wait = 0; } }
      else if (this.phase === 1) {   // referee makes a move after 40 ticks
        if (++this.wait > 0x28) {
          const oldPose = R.pose; const flag = rnd(2) ? 8 : 4; R.real = rnd(3) !== 0; this.flip(R, 4, flag); R.feint = R.pose;
          if (!R.real) { R.pose = oldPose; R.st = 2; }   // feint: the flag anim plays but the pose stays
          this.phase = 2; R.hold = 0; R.idle = 0; this.idleLen = rnd(20) + 20;
        }
      } else if (this.phase === 2) {
        if (R.st === 3 && R.an.done) { R.st = 5; R.hold = 0; }
        if (R.st === 5 && ++R.hold >= 0x14) { R.st = 2; this.judgeAll(); this.phase = 1; this.wait = 0; }
        else if (R.st === 2 && ++R.idle >= this.idleLen) { this.phase = 1; this.wait = 0; }
      }
      if (this.phase === 1 || this.phase === 2) {   // players move (and are judged when their flag stops) in both phases
        for (const p of this.pl) {
          if (!p || p.out) continue;
          if (p.st === 3 && p.an.done) p.st = 2;   // judged only when the referee's move ends (judgeAll), as the AI's error rate in the exe implies
          if (p.st === 4 && p.an.done) { p.st = 6; p.out = true; }
          if (p.st !== 2) continue;
          let k = this.P[p.i].ai ? this.aiInput(p) : inp[p.i];
          if (k.ad) this.flip(p, p.i, 4); else if (k.bd) this.flip(p, p.i, 8);
        }
        if (!this.pl.some(p => p && !p.out)) this.phase = 3;
      }
      if (this.timer <= 0 || this.phase === 3) { this.done = true; for (const p of this.pl) if (p) this.prize[p.i] = Math.floor(p.ok * 20 * G.inflation); }
      else for (const p of this.pl) if (p) this.prize[p.i] = p.ok;
    }
    // FUN_00421128 (every tick): per-character (reaction, accuracy) from FUN_00420b94's table, slot order Doraemon, Nobita, Dorami, Shizuka, Suneo, Gian, Yellow.
    // Acts when rand(window)==0 — window = reaction*2+8 while the referee idles (state 2), +6 while his flag moves (3), +0 while he holds (5) —
    // or when the error roll rand((6-accuracy)*20) hits (×60 during a feint); an error roll presses the other button. Target = the referee's real pose.
    aiInput(p) {
      const R = this.ref, slot = this.P[p.i].slot, hard = this.P[p.i].hard, react = Math.max(hard ? 0 : 1, ([3, 5, 1, 4, 3, 2, 3][slot] || 3) - (hard ? 2 : 0)), acc = Math.min(5, ([4, 5, 1, 2, 3, 4, 4][slot] || 4) + (hard ? 1 : 0));
      const w = R.st === 2 ? react * 2 + 8 : R.st === 3 ? react * 2 + 6 : R.st === 5 ? react * 2 : 0;
      const hit = w === 0 || rnd(w) === 0;
      if (!hit) return {};
      const diff = R.pose ^ p.pose; if (diff === 0) return {};   // already matching: nothing to do
      let btn = (diff & 1) ? 4 : 8;
      // remake: the error is rolled once per move the AI makes (wrong flag), not on every tick — rolled per tick it put every computer player
      // in a wrong pose most of the time and they were all out after the first few referee moves
      if (rnd((6 - acc) * (R.real ? 20 : 60)) === 0) btn = btn === 4 ? 8 : 4;   // exe: the error roll flips the button (its double "if" ends up on button 4, read as the intent)
      return btn === 4 ? { ad: true } : btn === 8 ? { bd: true } : {};
    }
    wrong(p) { p.st = 4; p.an.set(50 + p.i, false); p.mark = new Anim('1', 54 + p.i, false); }
    judgeAll() { for (const p of this.pl) if (p && !p.out && p.st !== 4) { if (p.pose !== this.ref.pose) this.wrong(p); else p.ok++; } }
    draw(ctx) {
      ctx.drawImage(IM['1/bg0'], 0, 0, 640, 480);
      this.ref.an.draw(ctx, 0xf5, 0x32);
      for (const p of this.pl) if (p) { if (!p.out) { p.an.draw(ctx, p.x, p.y); if (p.mark && !p.mark.done) p.mark.draw(ctx, p.x, p.y); } else text(ctx, L('OUT', 'BỊ LOẠI'), p.x + 75, p.y + 100, 28, '#f55', 'center'); }
    }
  }
  // Games 2 and 4 — the 220 m races (FUN_00422c0b / FUN_0042609c; runner FUN_00423605 / FUN_00426c86; items FUN_00427496)
  class Race {
    constructor(P, cake) {
      this.P = P; this.cake = cake; this.key = cake ? '4' : '2'; this.timer = 900; this.prize = [0, 0, 0, 0]; this.bonus = [0, 0, 0, 0];
      this.len = 0x21b0; this.cam = this.len; this.finish = []; this.tick0 = 0;
      this.pl = P.map((p, i) => p && { i, x: i * 0x78 + 100, wob: 0, pos: this.len + 0xe2, v: 0, steps: 0, alt: 1, fin: 0, fint: 0, bonus: 0, st: 'stand', an: new Anim(this.key, cake ? i : i * 2), run: 0, animT: 0, stun: 0 });
      if (cake) this.items = { st: 4, wait: 0, bx: 0x280, bv: 0, y: [0, 0, 0, 0], vy: [0, 0, 0, 0], good: [1, 0, 1, 0], hit: [0, 0, 0, 0] };
    }
    setState(p, st) { if (p.st === st) return; p.st = st; const i = p.i;
      if (this.cake) p.an.set({ stand: i, run: 12 + i, jump: 8 + i, fall: 4 + i }[st], st === 'run');
      else p.an.set(st === 'run' ? i * 2 + 1 : i * 2, true); }
    tick(inp) {
      this.timer--; this.tick0++;
      if (this.cake) this.itemsTick();
      // camera follows the leader (FUN_00422c0b): cam = min(cam, leader-0xe0), eases back by 0x20
      const lead = Math.min(...this.pl.filter(Boolean).map(p => p.pos)); const want = lead - 0x90;   // exe: leader at y 0xe0; 0x90 here so the runners behind stay on the 336 px screen
      if (want < this.cam && want > 0) this.cam = want; else if (want > this.cam + 0x20 && want > 0) this.cam += 0x20;
      for (const p of this.pl) {
        if (!p) continue; let k = this.P[p.i].ai ? this.aiInput(p) : inp[p.i];
        if (p.st === 'fall') { p.an.tick(); if (p.an.done) this.setState(p, 'stand'); }
        else if (p.st === 'jump') { p.an.tick(); if (p.an.done) this.setState(p, p.v > 0 ? 'run' : 'stand'); }
        else if (this.cake) {   // ▶ press/release = a step (FUN_00426c86); ◀ = jump, costs 2 speed
          if (k.bd && !p.fin) { if (p.alt === 0) { p.steps++; p.v += p.v < 16 ? 8 : 2; p.alt = 1; this.setState(p, 'run'); } }
          else if (!k.b) p.alt = 0;
          if (k.ad) { this.setState(p, 'jump'); p.v = Math.max(0, p.v - 2); }
        } else {   // alternate the two buttons (FUN_00423605)
          if (k.ad) p.alt = 1; if (k.bd && p.alt === 1 && !p.fin) { p.steps++; p.v += p.v < 16 ? 8 : 2; p.alt = 0; this.setState(p, 'run'); }
        }
        if (p.fin) p.v += 1;
        if (p.v < 1) { if (p.st === 'run') this.setState(p, 'stand'); }
        else { p.pos -= p.v; p.v--; if (p.st === 'run') { if (++p.animT >= Math.max(1, (16 + 2 - p.v) * 2) / 2) { p.animT = 0; p.an.tick(); } }
          const w = rnd(5); p.wob += [-4, -2, 0, 2, 4][w]; p.wob = Math.max(-0x1e, Math.min(0x1e, p.wob)); }
        if (p.st === 'stand') p.an.tick();
        if (!p.fin && p.pos < 0x70) {   // the GOAL strip's lower edge; measured on the track, not from the camera (a fast runner used to "finish" anywhere)
          p.fin = 1; p.fint = this.timer; p.bonus += this.timer; this.finish.push(p.i); }
        if (this.cake && this.items.st === 0x10 && p.st !== 'jump' && p.st !== 'fall') {   // item collision (FUN_0042609c)
          const iy = this.items.y[p.i], sy = p.pos - this.cam;   // one item per lane: it hits its runner unless they jump (the exe's x test let the random wobble dodge it)
          if (!this.items.hit[p.i] && sy > iy - 0x24 && sy < iy && sy < 0x150) {
            this.items.hit[p.i] = 1; if (this.items.good[p.i]) { p.bonus += 20; snd(21); } else { this.setState(p, 'fall'); p.v = 0; }
          }
        }
        this.prize[p.i] = Math.floor(p.steps / 4); this.bonus[p.i] = Math.floor(p.bonus / 10);
      }
      const all = this.pl.filter(Boolean).every(p => p.fin);
      if (this.timer <= 0 || all) { this.done = true;
        for (const p of this.pl) if (p) { this.prize[p.i] = Math.floor(Math.floor(p.steps / 4) * 6 * G.inflation); this.bonus[p.i] = Math.floor(Math.floor(p.bonus / 10) * G.inflation); }
        this.finish.slice(0, 3).forEach((i, r) => this.prize[i] += Math.floor((3 - r) * 100 * G.inflation)); }
    }
    itemsTick() {   // FUN_00427496: wait, banner scrolls across, 4 items (2 cakes, 2 presents) drop down the lanes
      const I = this.items;
      if (I.st === 4) { I.good = [1, 0, 1, 0]; for (let i = 0; i < 3; i++) if (rnd(2) === 0) { const t = I.good[i]; I.good[i] = I.good[i + 1]; I.good[i + 1] = t; }
        for (let i = 0; i < 4; i++) { I.y[i] = -0x50; I.vy[i] = rnd(8) + 14; I.hit[i] = 0; } I.bx = 0x280; I.bv = rnd(0x20) * 4 + 8; I.wait = rnd(6) * 0x1e + 1; I.st = 1; }
      else if (I.st === 1) { if (--I.wait < 0) I.st = 2; }
      else if (I.st === 2) { I.bx -= I.bv; if (I.bx < -629) I.st = 0x10; }
      else if (I.st === 0x10) { let all = true; for (let i = 0; i < 4; i++) if (I.y[i] < 0x150) { I.y[i] += I.vy[i]; all = false; } if (all) I.st = 4; }
    }
    aiInput(p) {   // FUN_004239c9 / FUN_0042713f: 1-in-3 chance per tick to press the next button; jump when a present is close
      const k = {}; if (rnd(3) === 0) { if (this.cake) { if (p.alt === 0) k.bd = true; k.b = p.alt === 0; } else { if (p.alt === 0) k.ad = true; else k.bd = true; } }
      if (this.cake && this.items.st === 0x10 && !this.items.good[p.i] && !this.items.hit[p.i]) { const sy = p.pos - this.cam, iy = this.items.y[p.i]; if (iy > sy - 0x50 && iy < sy + 0x20) { k.ad = true; k.bd = false; } }
      return k;
    }
    draw(ctx) {
      const key = this.key; const off = ((this.cam % 112) + 112) % 112;   // 5 lane strips of 640×112 scroll with the camera
      for (let y = -off - 112; y < 336; y += 112) { const strip = 1 + ((Math.floor((this.cam + y + off) / 112) % 4 + 4) % 4); pcx(ctx, key, strip, 0, y); }
      // distance boards every 20 m (track 0x21b0 px = 220 m), GOAL strip at the end
      const pxPerM = this.len / 220;
      for (let m = 20; m <= 220; m += 20) { const ty = m * pxPerM + 0x70 - this.cam; if (ty > -60 && ty < 336) pcx(ctx, key, 5 + (220 - m) / 20, 8, ty); }
      const gy = 0x70 - this.cam - 112; if (gy > -112 && gy < 336) pcx(ctx, key, 0, 0, gy);
      if (this.cake) { const I = this.items; if (I.st === 2) pcx(ctx, key, 25, I.bx, 0x14); if (I.st === 0x10) for (let i = 0; i < 4; i++) if (!I.hit[i] && I.y[i] < 0x150) pcx(ctx, key, I.good[i] ? 23 : 24, i * 0x78 + 0x78 - 31, I.y[i] - 31); }
      for (const p of this.pl) if (p) { const sy = p.pos - this.cam; if (sy > -100 && sy < 400) p.an.draw(ctx, p.x + p.wob, sy); }
      // progress strip at the top: portraits by distance
      for (const p of this.pl) if (p) { const f = 1 - Math.max(0, p.pos - 0xe2) / this.len; const im = IM[key + '/' + (16 + this.P[p.i].slot)]; if (im) ctx.drawImage(im, 560 + p.i * 18, 300 - f * 290, 25, 30); }
    }
  }
  // Game 3 — sprint toward the camera (FUN_00424320; player FUN_00424de5/FUN_00425031)
  class Sprint {
    constructor(P) {
      this.P = P; this.timer = 0x1c2; this.prize = [0, 0, 0, 0]; this.bonus = [0, 0, 0, 0];
      this.pl = P.map((p, i) => p && { i, x: [0, 0x78, 0xf0, 0x168][i], y: [0x27, 0x48, 0x27, 0x48][i], steps: 0, last: 0, frame: 0, an: new Anim('3', 2 + i), light: new Anim('3', 0), done: false });
      for (const p of this.pl) if (p) { p.an.f = 0; }
    }
    tick(inp) {
      this.timer--;
      for (const p of this.pl) {
        if (!p) continue; const k = this.P[p.i].ai ? (rnd(SK(this.P[p.i]) + 2) === 0 ? (rnd(2) ? { bd: true } : { ad: true }) : {}) : inp[p.i];   // FUN_00424efc: a random button, only alternations count
        p.light.tick(); if (p.light.a === 1 && p.light.done) p.light.set(0);
        let ok = false; if (k.ad && p.last !== 1) { p.last = 1; ok = true; } else if (k.bd && p.last !== 2) { p.last = 2; ok = true; }
        if (ok && !p.done) { p.steps++; p.light.set(1, false); if (p.steps % 20 === 0 && p.frame < 10) p.frame++; }
        if (p.steps / 2 > 0xc6) p.done = true;
        this.prize[p.i] = Math.floor(p.steps / 4);
      }
      if (this.timer <= 0) { this.done = true; for (const p of this.pl) if (p) this.prize[p.i] = Math.floor(Math.floor(p.steps / 4) * 7 * G.inflation); }
    }
    draw(ctx) {
      ctx.drawImage(IM['3/bg0'], 0, 0, 640, 480);
      const order = this.pl.filter(Boolean).sort((a, b) => a.frame - b.frame);
      for (const p of order) { if (p.light.a === 1) { ctx.globalAlpha = 0.7; p.light.draw(ctx, p.x, p.y); ctx.globalAlpha = 1; } else p.light.draw(ctx, p.x, p.y); anim(ctx, '3', 2 + p.i, p.frame, p.x, p.y); }
    }
  }
  // Game 5 — janken machine (FUN_00427fda; AI FUN_004290a1; judge FUN_0042898d: 0 rock, 1 paper, 2 scissors)
  class Janken {
    constructor(P) {
      this.P = P; this.timer = 0x546; this.prize = [0, 0, 0, 0]; this.bonus = [0, 0, 0, 0];
      this.pl = P.map((p, i) => p && { i, x: 68 + 130 * i, wins: 0, sel: 0, st: 'wait', t: 0, mh: 0, mst: 0, mark: null, hand: new Anim('5', 16), mach: new Anim('5', 4 + i * 3), think: 0 });
      for (const p of this.pl) if (p) this.newRound(p);
    }
    newRound(p) { p.mh = rnd(3); p.mst = 1; p.t = 0; p.st = 'play'; p.sel = rnd(3); p.mach.set(4 + p.i * 3 + p.mh, true); p.hand.set(16 + p.sel * 2, true); p.think = (SK(this.P[p.i]) + 3) * 5; }
    tick(inp) {
      this.timer--;
      for (const p of this.pl) {
        if (!p) continue; if (p.t & 1) p.mach.tick(); p.hand.tick(); if (p.mark) p.mark.tick(); p.t++;
        const k = this.P[p.i].ai ? this.aiInput(p) : inp[p.i];
        if (p.st === 'play') {
          if (k.bd) { p.sel = (p.sel + 1) % 3; p.hand.set(16 + p.sel * 2, true); }
          if (k.ad || p.t > 150) {   // play the hand (or the machine times you out — exe 90 ticks, 150 here to keep it playable)
            const win = k.ad && ((p.sel - p.mh === 1) || (p.sel === 0 && p.mh === 2));
            p.hand.set(17 + p.sel * 2, false); snd(28);
            if (win) { p.wins++; p.mark = new Anim('5', 0, false); } else p.mark = new Anim('5', 2, false);
            p.st = 'show'; p.t = 0;
          }
        } else if (p.st === 'show') { if (p.t > 50) { p.mark = null; this.newRound(p); } }
        this.prize[p.i] = p.wins;
      }
      if (this.timer <= 0) { this.done = true; for (const p of this.pl) if (p) this.prize[p.i] = Math.floor(p.wins * 25 * G.inflation); }
    }
    aiInput(p) {   // FUN_004290a1 (simplified): after a skill-based delay, play the winning hand most of the time
      if (p.st !== 'play' || p.t < p.think * 2) return {};
      const want = (p.mh + 1) % 3; const mistake = rnd((SK(this.P[p.i]) + 3) * 3) === 0;
      if (p.sel !== want && !mistake) return { bd: true };
      return rnd(4) === 0 ? { ad: true } : {};
    }
    draw(ctx) {
      ctx.drawImage(IM['5/bg0'], 0, 0, 640, 480);
      for (const p of this.pl) if (p) { p.mach.draw(ctx, p.x - 5, 60); p.hand.draw(ctx, p.x + 12, 240); if (p.mark) p.mark.draw(ctx, p.x + 14, 200); }
    }
  }
  // Game 6 — gadget ladder (FUN_0042a9f4 / FUN_0042a77f): 2 boxes per row, climb into the box whose gadget matches the target
  class Ladder {
    constructor(P) {
      this.P = P; this.timer = 600; this.prize = [0, 0, 0, 0]; this.bonus = [0, 0, 0, 0];
      this.pl = P.map((p, i) => p && { i, side: 0, n: 0, st: 1, an: new Anim('6', 16 + i), rows: [], target: 0, think: 0 });
      for (const p of this.pl) if (p) { for (let r = 0; r < 7; r++) p.rows.push(this.newRow()); this.newTarget(p); }
    }
    newRow() { const a = rnd(16); let b = rnd(16); while (b === a) b = rnd(16); return [a, b]; }
    // Keep the previous target row intact as it becomes the next pair of choices.
    newTarget(p) {
      p.target = rnd(2);
      const icon = p.rows[1][rnd(2)];
      if (p.rows[2][1 - p.target] === icon) p.rows[2][1 - p.target] = p.rows[2][p.target];
      p.rows[2][p.target] = icon;
    }
    answer(p) { return p.rows[1].indexOf(p.rows[2][p.target]); }
    tick(inp) {
      this.timer--;
      for (const p of this.pl) {
        if (!p) continue; p.an.tick(); const i = p.i;
        // After a miss the puzzle stays the same. Retain a correction during the penalty.
        if (p.st !== 1 && !p.correct && !this.P[i].ai && (inp[i].ad || inp[i].bd)) p.retry = inp[i];
        if (p.st === 1) {
          const k = this.P[i].ai ? this.aiInput(p) : p.retry || inp[i];
          p.retry = null;
          if (k.ad || k.bd) {
            const choose = k.ad ? 0 : 1;
            p.st = 2; p.correct = choose === this.answer(p);
            if (p.correct) p.n++;   // count the press even if time runs out during the climb
            const same = choose === p.side;
            p.an.set((same ? (p.side ? 4 : 0) : (p.side ? 8 : 12)) + i, false);
            p.side = choose;
          }
        } else if (p.st === 2 && p.an.done) {
          if (p.correct) { p.rows.shift(); p.rows.push(this.newRow()); this.newTarget(p); p.st = 1; p.an.set((p.side ? 20 : 16) + i); snd(31); }
          else { p.st = 4; p.an.set((p.side ? 28 : 24) + i, false); }
        } else if (p.st === 4 && p.an.done) { p.st = 1; p.an.set((p.side ? 20 : 16) + i); }
        this.prize[i] = p.n;
      }
      if (this.timer <= 0) { this.done = true; for (const p of this.pl) if (p) this.prize[p.i] = Math.floor(p.n * 20 * G.inflation); }
    }
    aiInput(p) { if (++p.think < (SK(this.P[p.i]) + 2) * 6 + rnd(20)) return {}; p.think = 0; const wrong = rnd(SK(this.P[p.i]) + 4) === 0; const right = this.answer(p); const c = wrong ? 1 - right : right; return c === 0 ? { ad: true } : { bd: true }; }
    draw(ctx) {
      pcx(ctx, '6', 0, 0, 0);
      for (const p of this.pl) if (p) {
        const i = p.i, col = i * 160;
        const scroll = p.st === 2 && p.correct ? Math.round(61 * p.an.f / (p.an.nf - 1)) : 0;
        for (let r = 1; r < 6; r++) {
          const y = 244 - r * 61 + scroll;
          for (let s = 0; s < 2; s++) {
            const bx = col + 17 + s * 63;
            const target = r === 2 && s === p.target;
            if (r === 2 && !target) continue;   // keep both arrows clear
            if (target) {
              // Fit both arrows inside this lane, including targets at the screen edges.
              const marker = IM['6/' + (3 + i * 3)];
              if (marker) ctx.drawImage(marker, bx - 16, y, 95, 61);
            }
            if (r === 1) pcx(ctx, '6', 1 + i * 3, bx, y);
            // Sprites 13–44 are 16 colour/grey pairs, not 32 different gadgets.
            pcx(ctx, '6', 13 + 2 * p.rows[r][s] + (r > 2 ? 1 : 0), bx + 11, y + 10);
          }
        }
        // The animation already carries the horizontal shift between the two boxes.
        if (p.st !== 4 || p.an.f % 6 < 3) p.an.draw(ctx, col + 15, 205);
      }
    }
  }
  // Game 7 — trampoline (FUN_0042c560): time the press on the squashed trampoline, grab dorayaki with the other button
  class Tramp {
    constructor(P) {
      this.P = P; this.timer = 0x546; this.prize = [0, 0, 0, 0]; this.bonus = [0, 0, 0, 0];
      this.pl = P.map((p, i) => p && { i, x: 65 + i * 128, h: 0, v: 0, power: 10, st: 8, best: 0, got: 0, tramp: new Anim('7', 16 + i, true), fly: new Anim('7', 12 + i, false), pressed: false, dor: [], nextDor: 0 });
      // dorayaki heights as in the exe: (stage+1)*334 - 0x25 → 297, 631, 965 … (one per background strip)
      for (const p of this.pl) if (p) { p.tramp.f = 0; for (let k = 0; k < 14; k++) p.dor.push({ h: (k + 1) * 334 - 0x25, got: false }); }
    }
    tick(inp) {
      this.timer--;
      for (const p of this.pl) {
        if (!p) continue; const k = this.P[p.i].ai ? this.aiInput(p) : inp[p.i];
        if (p.st === 8) {   // on the trampoline: press on frames 10–11 for the full +40 power (FUN_0042c560)
          p.tramp.tick();
          if (k.ad && !p.pressed) { const f = p.tramp.f; let add = f < 10 ? f * 2 + 10 : f < 12 ? 0x28 : 0x1e - f * 2; add = Math.max(0, add); p.power += add; p.pressed = true; p.pop = { t: 30, s: add >= 40 ? 'PERFECT!' : f >= 12 ? 'late' : add >= 26 ? 'GOOD' : 'early' }; }
          if (p.tramp.f >= p.tramp.nf - 1) { p.st = 1; p.v = p.power; p.tramp.f = 0; p.pressed = false; p.fly.f = 0; p.fly.done = false; snd(14); }
        } else if (p.st === 1) { p.h += Math.min(p.v, 0x30); p.v--; p.fly.tick(); if (p.v < 1) { p.st = 4; p.v = 1; } }
        else if (p.st === 4) { p.h -= Math.min(p.v, 0x30); p.v++; if (p.h < 0) { p.h = 0; p.st = 8; p.power = p.power < 15 ? 5 : p.power - 10; } }
        p.near = p.st !== 8 ? p.dor.find(d => !d.got && d.h < p.h + 0x20 && d.h > p.h - 0x78) : null;   // exe FUN_0042c9f0 window
        if (p.near && k.bd) { p.near.got = true; p.got++; p.near = null; snd(21); p.pop = { t: 20, s: '+1 🥞' }; }
        const km = Math.floor(p.h / 0x21); if (km > p.best && km > 9) p.best = km;
        this.prize[p.i] = p.best >> 2; this.bonus[p.i] = p.got;
      }
      if (this.timer <= 0) { this.done = true; for (const p of this.pl) if (p) { this.prize[p.i] = Math.floor((p.best >> 2) * 10 * G.inflation); this.bonus[p.i] = Math.floor(p.got * 20 * G.inflation); } }
    }
    aiInput(p) { const k = {}; if (p.st === 8 && !p.pressed && p.tramp.f >= 8 && rnd(SK(this.P[p.i]) + 1) === 0) k.ad = true; if (p.st !== 8 && p.dor.some(d => !d.got && d.h < p.h + 0x20 && d.h > p.h - 0x78) && rnd(2) === 0) k.bd = true; return k; }
    draw(ctx) {
      pcx(ctx, '7', 48, 0, 0);
      for (const p of this.pl) if (p) {
        const x = p.x, cam = Math.max(0, p.h - 100);   // each player's 126 px column scrolls with its own height
                ctx.save(); ctx.beginPath(); ctx.rect(x, 0, 126, 336); ctx.clip();
        // 334 px bands from the ground up: 49 ground, 50 sky, 51 the one sky-to-space band, 52 space
        for (let b = Math.floor(cam / 334), e = b + 1; b <= e; b++) pcx(ctx, '7', b === 0 ? 49 : b < 8 ? 50 : b === 8 ? 51 : 52, x, cam - b * 334 + 2);
        for (let k = 1; k <= 14; k++) { const hy = k * 20 * 0x21; const sy = 142 - (hy - cam); if (sy > -40 && sy < 340) pcx(ctx, '7', 93 + k, x + 60, sy); }
        for (const d of p.dor) if (!d.got) { const sy = 142 - (d.h - cam); if (sy > -30 && sy < 340) { pcx(ctx, '7', 53, x + 6, sy); if (d === p.near) { ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3; ctx.strokeRect(x + 4, sy - 2, 58, 41); text(ctx, '▶!', x + 90, sy + 26, 18, '#ffd23f', 'center'); } } }
        const ty = 136 + cam; if (ty < 340) { if (p.st === 8) p.tramp.draw(ctx, x, ty); else anim(ctx, '7', 16 + p.i, 0, x, ty); }
        if (p.st !== 8) { const sy = 142 - (p.h - cam); p.fly.draw(ctx, x + 22, sy); }
        ctx.restore();
        text(ctx, p.best + ' km', x + 63, 24, 16, '#fff', 'center');
        if (p.pop && p.pop.t > 0) { p.pop.t--; text(ctx, p.pop.s, x + 63, 300, 18, p.pop.s === 'PERFECT!' ? '#ffd23f' : '#fff', 'center'); }
        // altitude markers on the side strips (0 … 300 km)
        const my = 330 - Math.min(1, p.h / (300 * 0x21)) * 320; ctx.fillStyle = COLOR_HEX[COLORS[p.i]]; ctx.beginPath(); ctx.arc(8 + p.i * 14, my, 6, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(584 + p.i * 14, my, 6, 0, 7); ctx.fill();
      }
    }
  }

  // ---------------- lobby / runner
  // hot-seat: up to 4 humans on one keyboard. Key sets per human (in player order): 1 ◀▶ arrows (+Z/X), 2 A/D, 3 J/L, 4 numpad 4/6 (+ , / .)
  const KEYSETS = [{ ArrowLeft: 'a', ArrowRight: 'b', KeyZ: 'a', KeyX: 'b', Space: 'a' }, { KeyA: 'a', KeyD: 'b', KeyS: 'b' }, { KeyJ: 'a', KeyL: 'b' }, { Numpad4: 'a', Numpad6: 'b', Comma: 'a', Period: 'b' }];
  const KEYNAMES = [L('◀ Left/Z  ▶ Right/X', '◀ Trái/Z  ▶ Phải/X'), '◀ A  ▶ D', '◀ J  ▶ L', '◀ Numpad 4 / ,  ▶ Numpad 6 / .'];
  let keys = [{}, {}, {}, {}], edges = [{}, {}, {}, {}], nHumans = 1;
  function onKey(e) { for (let h = 0; h < KEYSETS.length; h++) { const k = KEYSETS[h][e.code]; if (!k) continue; const hh = nHumans === 1 ? 0 : h; e.preventDefault(); if (e.type === 'keydown') { if (!keys[hh][k]) edges[hh][k] = true; keys[hh][k] = true; } else keys[hh][k] = false; return; } }
  function onPointer(e, down) { const r = e.currentTarget.getBoundingClientRect(); const k = (e.clientX - r.left) < r.width / 2 ? 'a' : 'b'; if (down) { if (!keys[0][k]) edges[0][k] = true; keys[0][k] = true; } else { keys[0].a = keys[0].b = false; } }
  function humanInput(h) { const r = { a: !!keys[h].a, b: !!keys[h].b, ad: !!edges[h].a, bd: !!edges[h].b }; edges[h] = {}; return r; }
  const anyEdge = () => edges.some(e => e.a || e.b);
  function drawPanel(ctx, P, game, t) {
    pcx(ctx, 'L', 64, 0, 336);
    // timer (seconds) in the clock at the left, players with their score to the right (layout of the Janken BG mock-up)
    const secs = Math.max(0, Math.ceil(game.timer / TPS)); const w = String(secs).length * 68; digits(ctx, secs, 95 - w / 2, 392, true);
    P.forEach((p, i) => { if (!p) return; const x0 = 150 + i * 120; const im = IM['L/' + (PORTRAIT + p.slot)]; if (im) ctx.drawImage(im, x0 + 28, 336, 62, 62);
      const sPrize = String(Math.floor(game.prize[i])); let cx = digits(ctx, game.prize[i], x0 + 68 - sPrize.length * 9, game instanceof Ladder ? 406 : 382);
      if (game.bonus[i]) text(ctx, '+' + Math.floor(game.bonus[i]), cx + 4, 408, 15, '#ffe', 'left'); });
    if (!(game instanceof Ladder) && game.timer <= Math.min(300, (game.total || 900) / 3) && game.timer > 0 && Math.floor(t / 8) % 2 === 0) pcx(ctx, 'L', 179, 250, 120);
  }
  // run one mini-game for the current players. Returns {prize:[], bonus:[], winner}
  let running = false;
  async function run(gameId, players, opts = {}) {
    if (running) { console.warn('a mini-game is already running'); return null; }
    running = true;
    RNG = opts.seed != null ? seeded(opts.seed >>> 0) : Math.random;
    try { return await run2(gameId, players, opts); } finally { running = false; RNG = Math.random; }
  }
  async function run2(gameId, players, opts) {
    await preload(gameId);
    const P = players.map(p => p ? { slot: p.slot, ai: p.ai, hard: !!p.hard, name: p.name } : null);
    const g = gameId === 0 ? new Catch(P) : gameId === 1 ? new Flags(P) : gameId === 2 ? new Race(P, false) : gameId === 3 ? new Sprint(P) : gameId === 4 ? new Race(P, true) : gameId === 5 ? new Janken(P) : gameId === 6 ? new Ladder(P) : new Tramp(P);
    g.total = g.timer;
    const wrap = document.createElement('div'); wrap.id = 'mgwrap';
    const humans = P.map((p, i) => p && !p.ai ? i : -1).filter(i => i >= 0); nHumans = humans.length; const hidx = {}; humans.forEach((i, h) => hidx[i] = h);
    const keyHint = nHumans <= 1 ? L('Keys: ◀ = Left / Z / A &nbsp; ▶ = Right / X / S &nbsp; (or tap the left / right half of the screen)', 'Phím: ◀ = Trái / Z / A &nbsp; ▶ = Phải / X / S &nbsp; (hoặc chạm nửa trái / nửa phải màn hình)') : humans.map((i, h) => `<b>${P[i].name}</b>: ${KEYNAMES[h]}`).join(' &nbsp;·&nbsp; ');
    wrap.innerHTML = `<div id="mgbox"><canvas id="mgc" width="640" height="480"></canvas><div id="mghint"><b>${gameId}. ${NAMES[gameId]}</b> — ${HOWTO[gameId]}<br><span>${keyHint}</span></div></div>`;
    document.body.appendChild(wrap);
    const cv = wrap.querySelector('#mgc'), ctx = cv.getContext('2d');
    function fitMiniCanvas() {
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      cv.width = w; cv.height = h; ctx.setTransform(w / 640, 0, 0, h / 480, 0, 0);
      ctx.imageSmoothingEnabled = !!(typeof HD !== 'undefined' && HD.ok);
      cv.style.imageRendering = ctx.imageSmoothingEnabled ? 'auto' : 'pixelated';
    }
    fitMiniCanvas(); window.addEventListener('resize', fitMiniCanvas);
    const onBlur = () => { keys = [{}, {}, {}, {}]; };   // a key released in another window never sends keyup
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey); window.addEventListener('blur', onBlur);
    cv.addEventListener('pointerdown', e => {
      if (gameId === 6) {
        const rect = cv.getBoundingClientRect();
        const x = (e.clientX - rect.left - cv.clientLeft) * 640 / cv.clientWidth;
        const y = (e.clientY - rect.top - cv.clientTop) * 480 / cv.clientHeight;
        const h = hidx[Math.floor(x / 160)];
        if (h !== undefined && y >= 183 && y < 244) {
          edges[h][x % 160 < 80 ? 'a' : 'b'] = true;
          return;
        }
      }
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}   // the release still arrives when the pointer has left the canvas
      onPointer(e, true);
    });
    cv.addEventListener('pointerup', e => onPointer(e, false)); cv.addEventListener('pointercancel', e => onPointer(e, false));
    keys = [{}, {}, {}, {}]; edges = [{}, {}, {}, {}];
    const ready = new Anim('L', 0, false), finish = new Anim('L', 1, false), result = new Anim('L', 2, false);
    let phase = 'ready', t = 0, lastT = performance.now(), acc = 0, resolveDone; const donePromise = new Promise(r => resolveDone = r);
    let ranking = null; let resultT = 0;
    function logic() {
      t++;
      if (phase === 'ready') { ready.tick(); if (ready.done) phase = 'play'; }
      else if (phase === 'play') { const inp = P.map((p, i) => (p && !p.ai) ? humanInput(hidx[i]) : {}); g.tick(inp); if (g.done) { phase = 'finish'; finish.f = 0; } }
      else if (phase === 'finish') { finish.tick(); if (finish.done) {
        const showResult = () => { ranking = P.map((p, i) => p && { i, p, total: g.prize[i] + g.bonus[i] }).filter(Boolean).sort((a, b) => b.total - a.total); resultT = 0; phase = 'result'; };
        // online play (opts.final): everyone played on their own computer — wait for the real scores of the others before the result screen
        if (opts.final) { phase = 'wait'; Promise.resolve(opts.final(g.prize.map(v => Math.floor(v)), g.bonus.map(v => v || 0))).then(r => { if (r && r.prize && r.bonus) { g.prize = r.prize.slice(); g.bonus = r.bonus.slice(); } }, () => {}).then(showResult); }
        else showResult(); } }
      else if (phase === 'result') { result.tick(); resultT++; if (resultT <= 90) edges = [{}, {}, {}, {}]; else if (anyEdge() || opts.auto) { edges = [{}, {}, {}, {}]; resolveDone(); } }
    }
    function render() {
      g.draw(ctx); drawPanel(ctx, P, g, t);
      if (phase === 'ready') ready.draw(ctx, 0, 0);
      if (phase === 'finish') finish.draw(ctx, 0, 0);
      if (phase === 'wait') { ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, 640, 480); text(ctx, L('Waiting for the other players...', 'Đang chờ những người chơi khác...'), 320, 240, 22, '#fff', 'center'); }
      if (phase === 'result') {
        ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, 640, 480); result.draw(ctx, 0, 0);
        // row sprite layout (635×62): portrait box x 15–60, "Score:" label x 88–175, "Bonus:" label x 350–430
        ranking.forEach((r, k) => { const y = 160 + k * 70; pcx(ctx, 'L', 271 + r.i, 2, y); const im = IM['L/' + (PORTRAIT + r.p.slot)]; if (im) ctx.drawImage(im, 19, y + 11, 40, 40);
          text(ctx, `${k + 1}. ${r.p.name}`, 90, y + 14, 12, '#fff'); text(ctx, String(g.prize[r.i]), 330, y + 44, 24, '#ffd23f', 'right'); text(ctx, g.bonus[r.i] ? String(g.bonus[r.i]) : '-', 615, y + 44, 24, '#ffd23f', 'right'); });
        if (resultT > 90) text(ctx, L('press a key to continue', 'bấm phím bất kỳ để tiếp tục'), 320, 470, 16, '#ccc', 'center');
      }
    }
    function frame(now) { if (!wrap.isConnected) return; acc += Math.min(200, now - lastT); lastT = now; while (acc >= 1000 / TPS) { logic(); acc -= 1000 / TPS; } render(); if (!ranking || resultT <= 90 || wrap.isConnected) requestAnimationFrame(frame); }
    requestAnimationFrame(frame);
    if (typeof music === 'function') music(5);
    await donePromise;
    window.removeEventListener('resize', fitMiniCanvas);
    window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); window.removeEventListener('blur', onBlur); wrap.remove();
    const prize = g.prize.map(v => Math.floor(v)); const bonus = g.bonus.map(v => v || 0);
    return { prize, bonus, winner: ranking.length ? ranking[0].i : -1, game: gameId, name: NAMES[gameId] };
  }
  return { run, NAMES, HOWTO, preload, _classes: { Catch, Flags, Race, Sprint, Janken, Ladder, Tramp } };
})();
