/* Doraemon Monopoly — English remake prototype
   Data-driven: everything comes from ./data (reverse-engineered from the 1998 Gameone disc).
   Rules decompiled from Doraemon.exe with REA + Ghidra 12.1.2 (see docs/doraemon-monopoly-analysis.md, section 8):
   movement (random direction, path preview, every square passed is processed), calendar, month-end income,
   mine interest, the 35 Sage events, shop prices, the Unlucky Zone, cheats.
   Rules marked [ASSUMPTION] are not reverse-engineered yet (v0.9.6: none left; "remake addition" marks things the alpha does not have).
   js/minigames.js holds the 8 mini-games; data/*.json and assets/ are exported by ../tools. */
'use strict';
const VERSION = '0.12.5';   // shown on the title screen; bump together with index.html's ?v= tags

// ---------------------------------------------------------------- rules (exe addresses in comments)
const RULES = {
  startMoney: 1000,          // player ctors FUN_00450e29…: 1000 (0x447a0000); Gian FUN_004529d9 starts with 2000
  debtDays: 15,              // FUN_00474525: a player whose money is negative at day end for 15 days running is eliminated (FUN_00453d9c)
  months: 3,                 // game length; original: 1–9 YEARS (DAT_004c84d8), each day = one round of turns
  inflation: 1.0,            // DAT_004c84d0; every new month: += (rand(20)+40)/100  (FUN_00474525)
  mineRate: 1.2,             // DAT_004c84d4; deposit earns rate/365 per day (FUN_00438332); Sage events change it
  levelFactor: [1, 1.5, 2.25, 3.375, 5.0625],          // FUN_0044257a / FUN_0044fc48: value & upgrade cost per level
  rentFactor:  [0.5, 0.75, 1.125, 1.6875, 2.53125],    // FUN_0044f281: rent per level (x cluster size when >= 2 adjacent lots)
  incomeFactor: [5, 7.5, 11.25, 16.875, 25.3125],      // FUN_004832a8: month-end income per lot = price*inflation*factor[level]
  stepBonus: 10,             // FUN_004832a8: month-end bonus = 10 dorayaki per square walked this month
  maxLevel: 4,
  dice: 6, diceShrunk: 3,    // FUN_0043c8eb: max dice 6 (this+0x128), 3 while shrunk (status 0x400)
  jackpotStart: 50, jackpotStep: 50, jackpotCap: 450,  // FUN_0044442d case 10
  fineBase: 75, fineRange: 75,                         // case 11: fine = (rand(75)+75) * inflation
  sageGift: 1000, sageFine: 500, sagePerBuilding: 100, // Sage events 8, 25, 12 (x inflation)
  sageBuildingTax: [0, 20, 30, 50, 70],                // event 32: per lot by level (x inflation)
  shopDiscountDays: 10, mineClosedDays: 10,            // events 13, 31
  effectDays: 10,            // every Sage effect lasts 10 days (event 25: 11)
  autosaves: 6,              // "Time Machine out of control" reloads one of the last 6 daily autosaves (FUN_004139d0)
  stepMs: 270,            // 16 animation frames per square (anime.dat walk entries)
};
// ability bits (FUN_0043a3c3): base 0xfff; effects AND their mask and OR their status bits
const A = { TOOLS: 1, MOVE: 2, COLLECT: 4, BUY: 8, UPGRADE: 0x10, PAYRENT: 0x20, SHOP: 0x40, PICKUP: 0x80, MINIGAME: 0x100, ATTACKABLE: 0x400, SAGE: 0x800,
            COLLECT2: 0x4000, PAY2: 0x8000, NOGOOD: 0x10000, NOBAD: 0x20000, FLY: 0x200000, TWICE: 0x800000 };
// perks come from the character constructors (status bits OR'd into +0x2f8): Gian 0x4000000 = 2000 dorayaki but no friendship
// gadgets (10/19/27); Nobita 0x11000000 = Air Gun always hits, and he cannot attack Shizuka (0x20000000) — FUN_0044ed7e, FUN_004a09cf
const CHAR_INFO = {
  doraemon: { name: 'Doraemon', lines: 'doraemon', slot: 0 },
  nobita:   { name: 'Nobita',   lines: 'nobita',   slot: 1, airGunAlwaysHits: true, cannotAttack: 'shizuka' },
  dorami:   { name: 'Dorami',   lines: 'dorami',   slot: 2 },
  shizuka:  { name: 'Shizuka',  lines: 'shizuka',  slot: 3 },
  suneo:    { name: 'Suneo',    lines: 'suneo',    slot: 4 },
  gian:     { name: 'Gian',     lines: 'gian',     slot: 5, startMoney: 2000, noTools: [10, 19, 27] },
  yellowdora: { name: 'Yellow Doraemon', lines: 'doraemon', slot: 6, allTools: true, hidden: true },   // select-screen slot 3, char id 6 (FUN_004514a1): starts with one of every gadget
  // Suneo 0x8000000: collects a toll from anyone he crosses paths with (suneoToll)
};
// starting pocket (character ctors, only when the debug "no gadgets" box DAT_004cda00 is off): Doraemon (FUN_00450e29) and Dorami
// (FUN_00452fd3) draw 22 distinct gadgets from this pool of 25 (DAT_004c6c74); Yellow Doraemon gets all 42; the others start empty
const START_POOL = [0, 1, 3, 4, 6, 9, 11, 12, 14, 16, 17, 19, 22, 25, 26, 27, 28, 30, 31, 32, 34, 36, 37, 38, 41];
function startingTools(c) {
  const t = {};
  if (CHAR_INFO[c].allTools) { for (const i of Object.keys(TOOLS)) t[i] = 1; return t; }   // every gadget, incl. the remake ones
  if (c === 'doraemon' || c === 'dorami') { let n = 0; while (n < 22) { const id = START_POOL[rnd(START_POOL.length)]; if (!t[id]) { t[id] = 1; n++; } } }
  return t;
}
// Yellow Doraemon unlock (title/select screen FUN_004166fd @53478): the six per-character counters DAT_004cd798… must all be non-zero and
// their sum a multiple of 6 — the alpha never writes them, so in practice only the cheat GO2HIDDENCHAR (DAT_004cae08 bit 4) opens slot 3.
// Remake: the counters are games finished per character (localStorage), or the typed cheat.
const CHEATS = ['GO2DINGDONG', 'GO2MOREMONEY', 'GO2DOCTOR2', 'GO2ALLTOOLS', 'GO2HIDDENCHAR'];   // exe table DAT_004c1074 (DirectInput scancodes)
let cheatBuf = '';
function hiddenUnlocked() {
  try { if (localStorage.getItem('dora.cheat.hidden')) return true; const c = JSON.parse(localStorage.getItem('dora.done') || '{}'); const six = ['doraemon', 'nobita', 'dorami', 'shizuka', 'gian', 'suneo']; const n = six.map(k => c[k] || 0); return n.every(v => v > 0) && n.reduce((a, b) => a + b, 0) % 6 === 0; } catch (e) { return false; }
}
function recordFinished() { try { const c = JSON.parse(localStorage.getItem('dora.done') || '{}'); for (const p of G.players) if (!p.ai && !p.out) c[p.char] = (c[p.char] || 0) + 1; localStorage.setItem('dora.done', JSON.stringify(c)); } catch (e) {} }
window.addEventListener('keydown', e => {
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || /input|select|textarea/i.test(e.target.tagName)) return;
  cheatBuf = (cheatBuf + e.key.toUpperCase()).slice(-16);
  const i = CHEATS.findIndex(c => cheatBuf.endsWith(c)); if (i < 0) return; cheatBuf = ''; sfx('cheat');
  if (i === 4) { try { localStorage.setItem('dora.cheat.hidden', '1'); } catch (e) {} const sel = document.getElementById('pchar0'); if (sel && !sel.querySelector('option[value=yellowdora]')) for (let k = 0; k < 4; k++) { const o = document.createElement('option'); o.value = 'yellowdora'; o.textContent = CHAR_INFO.yellowdora.name; document.getElementById('pchar' + k).appendChild(o); } say(null, L('GO2HIDDENCHAR — Yellow Doraemon unlocked!', 'GO2HIDDENCHAR — đã mở khóa Doraemon Vàng!')); }
  else if (i === 2) { G.cheatSteer = true; const c = document.getElementById('cheat'); if (c) c.checked = true; say(null, L('GO2DOCTOR2 — steer by clicking.', 'GO2DOCTOR2 — bấm chuột để chọn đường đi.')); }
  else if (i === 1 && G && G.players.length) { G.cheatMoney = true; say(null, L('GO2MOREMONEY — +1000 dorayaki at the next new day.', 'GO2MOREMONEY — +1000 bánh rán vào đầu ngày kế tiếp.')); }   // exe FUN_00474525: bit 2 → +1000 to the current player, once
  else if (i === 3 && G && G.players.length) { G.cheatTools = true; say(null, L('GO2ALLTOOLS — one of every gadget at the next new day.', 'GO2ALLTOOLS — mỗi bảo bối một cái vào đầu ngày kế tiếp.')); }   // bit 3 → +1 of all 42 tools, once
  else if (i === 0) say(null, L('GO2DINGDONG — the title jingle stays quiet.', 'GO2DINGDONG — tắt nhạc hiệu ở màn hình tiêu đề.'));   // bit 0 only mutes the random title sound (FUN_00443b97 case 3)
});
const COLORS = ['blue', 'green', 'red', 'yellow'];
const COLOR_HEX = { blue: '#3b6cff', green: '#2ecc40', red: '#ff4d4d', yellow: '#ffd23f' };
// Gadgets. `id` = original tool number (strings_en.tools index, shop table index). Prices come from the map shop table.
// Effects use the same ability/status bits as the Sage events. Tools not listed here are known (42 in the exe) but not implemented.
const TOOLS = {   // kinds: days+abil/or/status = effect on self; target = pick an opponent; instant = immediate; place = put an object on the map
  0:  { name: 'Restoring Light',     instant: 'restore' },
  1:  { name: 'Robot Girl',          days: 5, abil: ~A.PAYRENT,                 line: 63 },
  2:  { name: 'Time Cloth',          instant: 'timecloth' },
  3:  { name: 'North-South Pole Badge', days: 5, status: 'badge' },
  4:  { name: 'Cold-Spreading Paper Phone', days: 3, target: 'sleep' },
  5:  { name: 'Date Changer',        instant: 'monthend' },
  6:  { name: 'Shrinking Tunnel',    place: 'tunnel', days: 5 },
  7:  { name: 'Voodoo Camera',       days: 10, target: 'voodoo' },
  8:  { name: 'Toy Soldiers',        days: 5, status: 'soldiers' },
  9:  { name: 'Reverse Pen',         days: 5, status: 'reverse' },
  10: { name: 'Friendship Capsule',  days: 5, abil: ~(A.PAYRENT | A.ATTACKABLE) },
  11: { name: 'Stone Hat',           days: 8, abil: ~(A.PAYRENT | A.COLLECT) },
  12: { name: 'Lucky Gun',           days: 8, instant: 'luckygun' },   // FUN_00495b30: 75 % collect ×2 + next bad event blocked, 25 % pay ×2 + good events blocked, 8 days
  13: { name: 'Go-Anywhere Cannon',  instant: 'teleport' },
  14: { name: 'Mini Robot Helper',   days: 99, status: 'robot' },
  15: { name: 'Raccoon-Dog Suit',    days: 5, target: 'raccoon' },
  16: { name: 'Crazy Timer',         instant: 'crazytimer' },
  17: { name: 'Bad-Luck Diamond',    days: 8, target: 'diamond' },
  18: { name: 'Invisibility Eye Drops', days: 5, abil: ~A.PAYRENT },
  19: { name: 'Lovable Pill',        days: 5, abil: ~A.ATTACKABLE },
  20: { name: 'Savings Bee',         days: 5, status: 'bee', line: 78 },
  21: { name: 'Relocation Map',      instant: 'relocate' },
  22: { name: 'Snail House',         days: 5, abil: ~A.SAGE },
  23: { name: 'Soul Guardian',       days: 5, abil: ~(A.ATTACKABLE | A.SAGE | A.SHOP | A.PAYRENT), status: 'bee' },   // table abil 0xfffff39f
  24: { name: 'Clone Potion',        days: 5, status: 'clones', clones: 3 },   // FUN_0049ad26: 3 look-alike sprites follow you for 5 days — no rule in the alpha queries effect 24
  25: { name: 'Amnesia Stick',       days: 5, target: 'amnesia' },
  26: { name: 'Sleepiness Gun',      days: 5, target: 'sleepswap' },   // FUN_0049c541/FUN_0049c999: wakes one sleeper, puts an opponent to sleep
  27: { name: 'Friendship Ring',     days: 5, target: 'friend' },
  28: { name: 'Lucky Charm',         days: 5, status: 'charm' },
  29: { name: 'Blind-Spot Star',     days: 8, abil: ~(A.PAYRENT | A.COLLECT) },
  30: { name: 'Magic Cloth',         target: 'swappos' },
  31: { name: 'Lost-and-Found Spray', days: 5, status: 'bee' },
  32: { name: 'Split-in-Two Knife',  days: 5, status: 'clones', clones: 1 },   // same: cosmetic only (no FUN_0043a604(…, 0x20) anywhere)
  33: { name: 'Situation Swap Gun',  target: 'swapall' },
  34: { name: 'Misfortune Meter',    days: 8, status: 'meter' },
  35: { name: 'Grudge Headband',     days: 8, target: 'grudge' },   // table status 0x18000 = pay ×2 + no good events
  36: { name: 'Air Gun',             days: 3, target: 'sleep', hit: 0.3 },   // FUN_004a09cf: rand(1000) < 700 → miss; Nobita never misses
  37: { name: 'Anywhere Door',       instant: 'teleport' },
  38: { name: 'Bamboo Copter',       days: 5, abil: ~(A.BUY | A.UPGRADE | A.PAYRENT | A.SHOP | A.PICKUP), or: A.FLY },   // table abil 0xf07
  39: { name: 'Shrink Flashlight',   days: 5, target: 'shrink' },
  40: { name: 'Invincible Cannon',   place: 'cannon' },
  41: { name: 'Homemade Missile',    place: 'missile' },
  // ---- remake additions (not in the original 42; ids 42+, own price / sell-back / text, icons drawn for the remake) ----
  42: { name: 'Choice Dice',   instant: 'choicedice', price: 180, sell: 60, days: 99,
        text: 'Choice Dice\\N\\NOn your next move you pick the number of steps yourself (1 to 6) instead of rolling.\\N\\NDuration:\\NNext move' },
  43: { name: 'Return Rope',   instant: 'rope',       price: 140, sell: 45, days: 99,
        text: 'Return Rope\\N\\NTie it here: after your next move (and whatever happens where you land — even a hole) the rope pulls you back to this square.\\N\\NDuration:\\NNext move' },
};
// cell types (map field 6 = byte +0xC of the cell record, switch in FUN_0044442d / FUN_0043daf5 / FUN_0043c073)
const KIND = { 4: 'minigame', 5: 'shop', 6: 'mine', 7: 'rollagain', 8: 'warp', 9: 'trap', 10: 'jackpot', 11: 'fine', 12: 'finepot', 13: 'rentpot', 14: 'sage', 15: 'deco' };
const DIRS = [[0, -1], [0, 1], [-1, 0], [1, 0]];     // exe direction codes 0: y-1, 1: y+1, 2: x-1, 3: x+1
const OPP = [1, 0, 3, 2];
const DIRNAME = ['NE', 'SW', 'NW', 'SE'];
// Vietnamese names (js/i18n.js): the tables above keep the English, the Vietnamese replaces it once at start-up
if (LANG === 'vi') {
  const VI_TOOLS = ['Tia phục hồi', 'Cô người máy', 'Khăn trùm thời gian', 'Huy hiệu Nam Bắc cực', 'Điện thoại giấy truyền cảm', 'Máy đổi ngày', 'Đường hầm thu nhỏ', 'Máy ảnh yểm bùa', 'Lính đồ chơi', 'Bút đảo ngược',
    'Viên nang tình bạn', 'Mũ đá cuội', 'Súng may rủi', 'Đại bác thần tốc', 'Robot tí hon', 'Bộ đồ chồn', 'Đồng hồ cuồng loạn', 'Kim cương xui xẻo', 'Thuốc nhỏ mắt tàng hình', 'Viên thuốc đáng yêu', 'Ong tiết kiệm', 'Bản đồ dời nhà',
    'Nhà ốc sên', 'Thần hộ mệnh', 'Thuốc phân thân', 'Gậy lãng quên', 'Súng buồn ngủ', 'Nhẫn tình bạn', 'Bùa may mắn', 'Ngôi sao điểm mù', 'Khăn thần kỳ', 'Bình xịt tìm đồ thất lạc', 'Dao chia đôi', 'Súng hoán đổi hoàn cảnh',
    'Máy đo vận rủi', 'Băng đô oán hận', 'Súng hơi', 'Cánh cửa thần kỳ', 'Chong chóng tre', 'Đèn pin thu nhỏ', 'Pháo bất bại', 'Tên lửa tự chế', 'Xúc xắc tùy chọn', 'Dây quay về'];
  VI_TOOLS.forEach((n, i) => { TOOLS[i].en = TOOLS[i].name; TOOLS[i].name = n; });
  TOOLS[42].text = 'Xúc xắc tùy chọn\\N\\NỞ lượt đi kế tiếp, bạn tự chọn số bước (1 đến 6) thay vì đổ xúc xắc.\\N\\NThời hạn:\\NLượt đi kế tiếp';
  TOOLS[43].text = 'Dây quay về\\N\\NBuộc dây ở đây: sau lượt đi kế tiếp (dù ở ô bạn dừng có chuyện gì xảy ra — kể cả rơi xuống hố) sợi dây sẽ kéo bạn về lại ô này.\\N\\NThời hạn:\\NLượt đi kế tiếp';
  CHAR_INFO.yellowdora.name = 'Doraemon Vàng';
}
// effect names are stored in English (saves, online state) and shown through this table
const VI_EFFECT = { 'moves ×2': 'đi ×2', 'rent ×2': 'thuê ×2', luck: 'may mắn', 'skips rent': 'miễn tiền thuê', protected: 'được bảo vệ', 'no tools': 'cấm bảo bối', 'skips turns': 'mất lượt', 'no rent income': 'không thu thuê',
  'no buying': 'cấm mua đất', 'no upgrading': 'cấm nâng cấp', 'no shopping': 'cấm mua sắm', 'no Sage': 'không gặp Tiên nhân', sleeping: 'đang ngủ', shrunk: 'bị thu nhỏ', 'bad luck': 'xui xẻo', 'pays rent ×2': 'trả thuê ×2',
  lucky: 'may mắn', unlucky: 'xui xẻo', 'Choice Dice': 'Xúc xắc tùy chọn', 'Return Rope': 'Dây quay về', voodoo: 'yểm bùa', 'raccoon suit': 'bộ đồ chồn', amnesia: 'lãng quên', 'grudge ghost': 'ma oán hận' };
function effectName(n) {
  if (LANG !== 'vi' || !n) return n;
  if (VI_EFFECT[n]) return VI_EFFECT[n];
  if (n.startsWith('diamond → ')) return 'kim cương → ' + n.slice(10);
  if (n.startsWith('friend: ')) return 'bạn: ' + n.slice(8);
  const t = Object.values(TOOLS).find(t => t.en === n); return t ? t.name : n;
}

// ---------------------------------------------------------------- globals
const canvas = document.getElementById('c'), ctx = canvas.getContext('2d');
// logical board size is 960×640; the backing store follows devicePixelRatio so Retina screens get real pixels.
// HD: assets/hd2/ holds every sprite upscaled ×2 with xBRZ (tools/hd_upscale.py); loadImage() prefers it and records the logical size in im.sw/im.sh.
const VW = 960, VH = 640; let DPR = 1;
const QS = new URLSearchParams(location.search);
const HD = { on: !QS.has('sd'), n: 2, ok: null };   // ?sd=1 → original-resolution assets; ?dpr=1 → 1× backing store (both for performance checks)
const stageScale = () => Math.min(window.innerWidth / VW, window.innerHeight / VH);   // same CSS scale as fitWrap in index.html
const dprLimit = Number(QS.get('dpr'));   // optional performance override
function fitCanvas() {
  const displayScale = (window.devicePixelRatio || 1) * stageScale();
  DPR = dprLimit > 0 ? Math.min(dprLimit, displayScale) : displayScale;
  const width = Math.round(VW * DPR), height = Math.round(VH * DPR);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  canvas.style.width = VW + 'px'; canvas.style.height = VH + 'px';
}
fitCanvas(); window.addEventListener('resize', fitCanvas);
const AP = () => HD.ok ? `assets/hd${HD.n}/` : 'assets/';   // asset prefix for <img> tags (portraits, title)
const IMG = {}, DATA = {};
let G = null;                 // game state
const cam = { x: 0, y: 0, zoom: 1.25, tx: 0, ty: 0 };   // default a bit closer than the original 640×480 view; wheel zooms 0.45–2
const TW = 40, TH = 20;       // half tile size
const rnd = (n) => Math.floor(Math.random() * n);
const sleep = (ms) => new Promise(r => setTimeout(r, ms * ((G && G.timeScale) || 1)));   // G.timeScale < 1 speeds every pause up (used by the AI test harness)
const $ = (id) => document.getElementById(id);
const F = (v) => Math.floor(v);

// ---------------------------------------------------------------- loading
function loadImage(src) {
  const raw = (u, n) => new Promise((res, rej) => { const im = new Image(); im.onload = () => { im.sw = im.width / n; im.sh = im.height / n; res(im); }; im.onerror = () => rej(u); im.src = u; });
  if (HD.on && HD.ok !== false && src.startsWith('assets/')) return raw(`assets/hd${HD.n}/` + src.slice(7), HD.n).then(im => { HD.ok = true; return im; }, () => { if (HD.ok === null) HD.ok = false; return raw(src, 1); });
  return raw(src, 1);
}
async function loadAll() {
  const [chars, str, anim, ai, tfx, efx] = await Promise.all(['data/chars.json', `data/strings_${LANG}.json`, 'data/anim.json', 'data/ai.json', 'data/toolanim.json', 'data/eventanim.json'].map(u => fetch(u, { cache: 'no-cache' }).then(r => r.json())));
  DATA.tfx = tfx; DATA.efx = efx;
  // anim.json labels Suneo's frames as Gian and vice versa, for both normal and tiny sprites.
  [anim.chars.suneo, anim.chars.gian] = [anim.chars.gian, anim.chars.suneo];
  DATA.chars = chars; DATA.str = str; DATA.anim = anim; DATA.ai = ai;
  const jobs = [];
  for (const cn of Object.keys(CHAR_INFO)) for (const col of COLORS) {
    jobs.push(loadImage(`assets/portraits/${cn}_${col}.png`).then(im => IMG[`p_${cn}_${col}`] = im));
    jobs.push(loadImage(`assets/portraits/${ALT_PORTRAIT[cn]}_${col}_alt.png`).then(im => IMG[`pa_${cn}_${col}`] = im));
  }
  jobs.push(loadImage('assets/ui/title.png').then(im => IMG.title = im));
  jobs.push(loadImage('assets/ui/mine.png').then(im => IMG.mine = im).catch(() => {}));
  await Promise.all(jobs);
  // the speech-bubble portraits as ready <img> elements: swapping the element in is instant, while setting src on one <img> showed the
  // previous character until the new file arrived (the "wrong avatar" seen when the speaker changes mid-scene)
  for (const cn of Object.keys(CHAR_INFO)) for (const col of COLORS) for (const alt of ['', '_alt']) { const u = `${AP()}portraits/${cn}_${col}${alt}.png`; const im = new Image(); im.src = u; PORTRAIT[u] = im; }
  { const u = `${AP()}portraits/sage.png`; const im = new Image(); im.src = u; PORTRAIT[u] = im; }
}
const PORTRAIT = {};
// The alternate portrait sheet uses a different character order. These are the existing filename stems.
const ALT_PORTRAIT = {
  doraemon: 'doraemon', nobita: 'shizuka', dorami: 'nobita', shizuka: 'gian',
  suneo: 'yellowdora', gian: 'dorami', yellowdora: 'suneo'
};
// the 8 boards (map0000–0007.dat); names are ours, the alpha build has none
const MAPS_EN = ['Dinosaur Age', 'Snow Land', 'Jungle Camp', 'Wild West', 'Nobita\'s Town', 'Future City', 'Four Seasons', 'Sky Castle Land'];
const MAPS = LANG === 'vi' ? ['Thời khủng long', 'Xứ tuyết', 'Trại rừng xanh', 'Miền Tây hoang dã', 'Thị trấn của Nobita', 'Thành phố tương lai', 'Bốn mùa', 'Vùng lâu đài trên mây'] : MAPS_EN;
// ---- staged loading (v0.12.1). A game used to wait for ~4700 images (every animation of the four characters, every building); now it
// waits only for what the first screen draws — ground tiles, map elements, walk + idle sprites — and the rest arrives in the background.
// Every draw call already skips an image that is not there yet, and a character whose current frame is incomplete is drawn standing.
const LOAD = { n: 0, d: 0, text: '' };
function loadingSay(text) { LOAD.text = text; LOAD.n = LOAD.d = 0; $('say').textContent = text; }
function need(p) {   // a job the game waits for: counted, shown as a percentage
  LOAD.n++; const tick = () => { LOAD.d++; if (LOAD.text) $('say').textContent = `${LOAD.text} ${Math.round(100 * LOAD.d / LOAD.n)}%`; if (LOAD.d >= LOAD.n) LOAD.text = ''; };
  return p.then(v => { tick(); return v; }, e => { tick(); throw e; });
}
const BG = { q: [], run: 0, max: 40 };   // background queue: bounded, so sprites asked for right now (gadget effects) are not held up (10 at a time took minutes on the live site)
function bgLoad(thunks) { for (const t of thunks) BG.q.push(t); bgPump(); }
function bgPump() { while (BG.run < BG.max && BG.q.length) { BG.run++; Promise.resolve().then(BG.q.shift()).catch(() => {}).then(() => { BG.run--; bgPump(); }); } }
// sprites of anime.dat / Tools.dat / events.dat by id; a file that does not exist is remembered as false (drawn as nothing)
const SPR_BUSY = {};
function loadSpr(i) {
  const k = 'spr' + i; if (IMG[k] !== undefined) return Promise.resolve();
  const get = left => loadImage(`assets/anim/spr_${String(i).padStart(5, '0')}.png`).catch(e => { if (!left) throw e; return new Promise(r => setTimeout(r, 500 * (3 - left))).then(() => get(left - 1)); });   // a dropped connection is retried twice
  return SPR_BUSY[k] || (SPR_BUSY[k] = get(2).then(im => { IMG[k] = im; }, () => { IMG[k] = false; }).then(() => { delete SPR_BUSY[k]; }));
}
const loadSprs = ids => Promise.all([...ids].map(loadSpr));
async function loadMap(n) {
  const map = await fetch(`data/map${n}.json`, { cache: 'no-cache' }).then(r => r.json()); DATA.map = map; G.mapId = n;
  const jobs = [];
  for (let i = 0; i < map.tiles; i++) jobs.push(need(loadImage(`assets/map${n}/tile_${String(i).padStart(2, '0')}.png`).then(im => IMG['tile' + i] = im)));
  for (const e of Object.keys(map.elem_meta)) jobs.push(need(loadImage(`assets/map${n}/elem_${String(e).padStart(3, '0')}.png`).then(im => IMG['elem' + e] = im)));
  const later = [];   // buildings (nobody owns land yet) and animated map objects: background
  for (let i = 0; i < 298; i++) { delete IMG['bld' + i]; later.push(() => loadImage(`assets/map${n}/bld_${String(i).padStart(3, '0')}.png`).then(im => { if (G.mapId === n) IMG['bld' + i] = im; }).catch(() => {})); }
  // animated map objects (mapElem[4] animations with mapElem[3] sprites): cells whose flags&7 == 6 — mines (ore carts), the map-0 T-rex head, decorations
  const ma = await fetch(`data/mapanim${n}.json`, { cache: 'no-cache' }).then(r => r.json()).catch(() => null); DATA.mapAnim = ma;
  if (ma) for (const sid of Object.keys(ma.sprites)) later.unshift(() => loadImage(`assets/map${n}/anim/spr_${String(sid).padStart(5, '0')}.png`).then(im => IMG['m' + n + 's' + sid] = im).catch(() => {}));
  await Promise.all(jobs); bgLoad(later);
  for (const k of Object.keys(TILE_FIX)) delete TILE_FIX[k]; GC.key = ''; GC.chunks.clear();
  G.board = new Board(map);
}
// original animations (anime.dat): load the sprites of the characters in play
const ST = { walk: 0, fly: 1, hover: 2, idle: 3, sleep: 4, happy: 5, sad: 6, appear: 7, fidget: 8, vanish: 9, fall: 10 };
// state 2 = hovering in place with the Bamboo Copter (FUN_00438dc9 picks 2 instead of 3 while gadget 0x26 is active); state 8 = idle
// fidget, played once with a 10% chance every time the idle loop ends (FUN_0044fd5d: rand(1000) > 900, flag 0x20 — off in mini-games);
// states 11/12 are filled at runtime with the Mini Robot Helper's own entries 0x71–0x78 when its owner falls asleep (FUN_00438bc6):
// 115–118 = robot walking (dirs 0–3), 119/120 = robot idle back / front view
const ROBOT_ANIM = { walk: [115, 116, 117, 118], idle: [119, 120, 119, 120] };
function idleState(p) { return has(p, A.FLY) ? ST.hover : ST.idle; }
function animEntry(p, state, v) {
  if (p.robotTurn) return DATA.anim.entries[(state === ST.walk || state === ST.fly ? ROBOT_ANIM.walk : ROBOT_ANIM.idle)[p.dir & 3]];
  const t = DATA.anim.chars[p.char]; if (v === undefined) v = p.shrunk ? 1 : 0;   // v: size table — the running animation keeps the one chosen when it started
  const id = (t[v][state] && t[v][state][p.dir]) ?? (t[0][state] && t[0][state][p.dir]) ?? (t[0][ST.idle][p.dir]);
  return DATA.anim.entries[id];
}
async function loadCharAnims(names) {
  const add = (set, e) => { if (e !== null && e !== undefined && DATA.anim.entries[e]) for (const fr of DATA.anim.entries[e].frames) for (const it of fr) set.add(it.s); };
  const of = (v, states) => { const s = new Set(); for (const n of names) for (const st of states) for (const e of (DATA.anim.chars[n][v] && DATA.anim.chars[n][v][st]) || []) add(s, e); return s; };
  // waited for: normal-size walk + idle (≈70 sprites a character instead of ≈1000)
  await Promise.all([...of(0, [ST.walk, ST.idle])].map(i => need(loadSpr(i))));
  // background, most likely first: emotes, sleep, the hole, teleports, flying; then the tiny size; the Mini Robot; the long idle fidgets last
  const rest = new Set(); const all = [ST.walk, ST.fly, ST.hover, ST.idle, ST.sleep, ST.happy, ST.sad, ST.appear, ST.fidget, ST.vanish, ST.fall];
  for (const st of [ST.happy, ST.sad, ST.sleep, ST.fall, ST.appear, ST.vanish, ST.fly, ST.hover]) for (const i of of(0, [st])) rest.add(i);
  for (const i of of(1, all)) rest.add(i);
  for (const e of [...ROBOT_ANIM.walk, ...ROBOT_ANIM.idle]) add(rest, e);
  for (const i of of(0, [ST.fidget])) rest.add(i);
  bgLoad([...rest].map(i => () => loadSpr(i)));
}
// set a looping / one-shot animation; one-shot animations return a promise that resolves when they end
function setAnim(p, state, once) {
  const e = animEntry(p, state); p.anim = { state, t0: performance.now(), once: !!once, nf: e.nf, v: p.shrunk ? 1 : 0 };   // v: size table fixed when the state is set (the exe picks the entry once, FUN_00438642)
  if (once) return new Promise(res => { p.anim.done = res; });
}
function animFrame(p) {
  const a = p.anim; const e = animEntry(p, a.state, a.v);
  const ms = a.state === ST.walk || a.state === ST.fly && a.walking ? RULES.stepMs / e.nf : 50;
  let f = Math.floor((performance.now() - a.t0) / ms);
  if (a.once) { if (f >= e.nf) { f = e.nf - 1; if (a.done) { const d = a.done; a.done = null; d(); } } }
  else {
    const loop = Math.floor(f / e.nf); f %= e.nf;
    if (a.state === ST.idle && loop > (a.loop || 0) && !p.robotTurn) {   // idle loop ended: 10% chance of the fidget animation (state 8), then back to idle
      a.loop = loop;
      if (rnd(1000) > 900 && animEntry(p, ST.fidget) !== animEntry(p, ST.idle)) { setAnim(p, ST.fidget, true).then(() => { if (p.anim.state === ST.fidget) setAnim(p, idleState(p)); }); return animFrame(p); }
    }
  }
  return [e, Math.max(0, Math.min(f, e.nf - 1))];
}

// The record "layer" of anime.dat / Tools.dat is really the blit mode (sprite +0x24, blitter FUN_004d14a0 → mapper.idx LUTs built by
// FUN_0042e1c7): 0 = plain, 1 = 40 % blend of the sprite over the ground (nearest palette colour to dst + 0.4·(src − dst)) — every character
// shadow and the Sage's cloud shadow — and 2 = linear burn (dst + src − 255), used by the light cone of gadget 39 (0x108).
function blendMode(l) {
  if (l === 1) { ctx.globalAlpha = 0.4; ctx.globalCompositeOperation = 'source-over'; }
  else if (l === 2) { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'multiply'; }
  else { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
}
// gadget effect animations (Tools.dat, exe DAT_004cc810: each gadget class creates an anim object FUN_00481116 at the user's cell
// with its id from this+0x10; the Shrinking Tunnel / Anywhere Door keep theirs on the square, state 9 = hold the last frame)
const FX = { list: [], screen: [], msPerFrame: 1000 / 30 };
function fxEntry(id) { return typeof id === 'string' && id.startsWith('ev:') ? DATA.efx && DATA.efx.entries[id.slice(3)] : DATA.tfx && DATA.tfx.entries[id]; }   // 'ev:N' = events.dat entry
async function fxLoad(id) {
  const e = fxEntry(id); if (!e) return null;
  const ids = new Set(); for (const fr of e.frames) for (const it of fr) ids.add(it.s);
  await loadSprs(ids);
  return e;
}
// play entry `id` on cell (x,y); resolves when it ends (or after maxMs). hold: keep the last frame (returns the fx object instead)
async function playFx(id, x, y, opts = {}) {
  const e = await fxLoad(id); if (!e || !e.nf) return null;
  const fx = { e, x, y, t0: performance.now(), hold: !!opts.hold, dir: opts.dir || 0, dx: opts.dx || 0, dy: opts.dy || 0, loop: !!opts.loop, rev: !!opts.rev, f0: opts.f0 || 0, scale: opts.scale || 1, sage: !!opts.sage }; FX.list.push(fx);
  if (!fx.rev) for (const [f, n] of e.sfx) setTimeout(() => sfxId(n), Math.max(0, f - fx.f0) * FX.msPerFrame);
  if (fx.hold) return fx;
  const ms = Math.min(opts.maxMs || 6000, e.nf * FX.msPerFrame); await sleep(ms);
  FX.list = FX.list.filter(f => f !== fx); return fx;
}
function fxFrame(fx) { let f = Math.floor((performance.now() - fx.t0) / FX.msPerFrame) + (fx.f0 || 0); if (fx.loop) f %= fx.e.nf; f = Math.max(0, Math.min(f, fx.e.nf - 1)); return fx.rev ? fx.e.nf - 1 - f : f; }
function fxStop(fx) { FX.list = FX.list.filter(f => f !== fx); }
async function fxWait(fx) { if (!fx) return; const ms = Math.max(0, (fx.e.nf - (fx.f0 || 0)) * FX.msPerFrame - (performance.now() - fx.t0)); await sleep(ms); }   // until a held, non-looping effect reaches its last frame
function fxMarker(fx, n) { const m = fx.e.events.find(ev => ev[1] === n); return m ? m[0] : null; }
function sfxId(n) { try { const a = new Audio(`assets/sfx/sfx_${String(n).padStart(3, '0')}.wav`); a.volume = 0.5; a.play().catch(() => {}); } catch (e) {} }

// ---------------------------------------------------------------- iso helpers
function isoX(x, y) { return (x - y) * TW; }
function isoY(x, y) { return (x + y) * TH; }
function toScreen(x, y) { return [(isoX(x, y) - cam.x) * cam.zoom + VW / 2, (isoY(x, y) - cam.y) * cam.zoom + VH / 2]; }
function toCell(sx, sy) {
  const wx = (sx - VW / 2) / cam.zoom + cam.x, wy = (sy - VH / 2) / cam.zoom + cam.y;
  const a = wx / TW, b = (wy - TH) / TH;
  return [Math.round((a + b) / 2), Math.round((b - a) / 2)];
}

// ---------------------------------------------------------------- board model
class Board {
  constructor(map) {
    this.w = map.w; this.h = map.h; this.grid = map.grid;
    this.road = new Set(map.road.map(([x, y]) => x + ',' + y));
    this.lots = map.lots.map((l, i) => ({ ...l, id: i, owner: null, level: 0, invested: 0, obj: null }));
    this.lotAt = {}; this.lots.forEach(l => this.lotAt[l.x + ',' + l.y] = l);
    this.special = {}; map.specials.forEach(s => { if (KIND[s.kind]) this.special[s.x + ',' + s.y] = KIND[s.kind]; });
    this.objAt = {}; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const c = map.grid[y][x]; if ((c.f & 7) === 6) this.objAt[x + ',' + y] = { x, y, id: c.e, kind: c.s, loop: c.s !== 6 && c.s !== 15, t0: performance.now() + rnd(2000), playing: false }; }
    // the ONE cell examined next to each road cell (exe FUN_0047e5f9: first non-road neighbour in the order y-1, y+1, x-1, x+1)
    this.beside = {};
    for (const [x, y] of map.road) for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h || this.road.has(nx + ',' + ny)) continue;
      this.beside[x + ',' + y] = { lot: this.lotAt[nx + ',' + ny] || null, kind: this.special[nx + ',' + ny] || null }; break;
    }
    this.roadList = [...this.road].map(k => k.split(',').map(Number));
    // Squares a player may be dropped on: the road network of the start squares plus the Unlucky Zone. The maps also mark lone squares as
    // road that connect to nothing (maps 1, 3, 6, 7) and the hidden sky road — landing there by teleport was a dead end for the rest of the game.
    const flood = (sx, sy) => { const seen = new Set(); const st = [[sx, sy]]; while (st.length) { const [x, y] = st.pop(); const k = x + ',' + y; if (seen.has(k) || !this.road.has(k)) continue; seen.add(k); for (const [dx, dy] of DIRS) st.push([x + dx, y + dy]); } return seen; };
    const a0 = map.aux; this.mainRoad = flood(a0[1], a0[2]);
    this.dropCells = new Set([...this.mainRoad, ...flood(a0[17], a0[18])]);
    this.mainList = this.roadList.filter(([x, y]) => this.mainRoad.has(x + ',' + y)); this.dropList = this.roadList.filter(([x, y]) => this.dropCells.has(x + ',' + y));
    // map "aux" block (entry 2 of map0000.dat, copied to map object +0xE4): start points, point 3 (Unlucky Zone entry), rect 3 (Unlucky Zone)
    const a = map.aux;
    this.starts = [0, 1, 2, 3].map(i => ({ dir: a[13 + i] & 3, x: a[i * 3 + 1], y: a[i * 3 + 2] }));   // aux[0] is the map number; aux[13..16] = facing of each start (FUN_0047f402, map +0x118)
    this.unluckyEntry = { x: a[17], y: a[18], dir: a[19] };
    this.rects = [0, 1, 2, 3].map(k => ({ x1: a[26 + k * 6], y1: a[27 + k * 6], x2: a[29 + k * 6], y2: a[30 + k * 6] }));   // FUN_0047f47a: rect 0 = playable diamond, rect 1 = keep-out, rect 3 = Unlucky Zone
    this.unluckyRect = this.rects[3];
    // the hidden sky road (maps 6/7): point 1 = where the trip drops you (aux[20..21], FUN_004804c4(map,1)), point 2 = its end (aux[23..24],
    // FUN_00480523(map,1)); rect 1 = the shrine area that starts the trip. Maps 0–5 leave all of these at (0,0), so nothing triggers there.
    this.skyEntry = { x: a[20], y: a[21] }; this.skyExit = { x: a[23], y: a[24] };
    this.hasSky = this.isRoad(this.skyEntry.x, this.skyEntry.y) && (this.rects[1].x2 > this.rects[1].x1 || this.rects[1].y2 > this.rects[1].y1);
  }
  inRect(k, x, y) { const r = this.rects[k]; return x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2; }
  // Warp (state 8, FUN_0043b478): a random square that is road, has no special (kind 0), carries no object, lies inside the diamond of rect 0,
  // is at least √20 squares away, and is NOT in the column band or the row band of rect 1 or rect 3 (the exe tests x-range OR y-range, not the rectangle)
  warpTargets(px, py) {
    const r0 = this.rects[0], band = (r, x, y) => (x >= r.x1 && x <= r.x2) || (y >= r.y1 && y <= r.y2);
    return this.mainList.filter(([x, y]) => (x - px) ** 2 + (y - py) ** 2 >= 20 && x + y > r0.x1 + r0.y1 && x + y < r0.x2 + r0.y2 && x - y > r0.x1 - r0.y1 && x - y < r0.x2 - r0.y2
      && !band(this.rects[1], x, y) && !band(this.rects[3], x, y) && !this.special[x + ',' + y] && !G.objects.some(o => o.x === x && o.y === y));
  }
  isRoad(x, y) { return this.road.has(x + ',' + y); }
  inUnlucky(x, y) { const r = this.unluckyRect; return x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2; }
  // exits from (x,y) when facing `dir` with `run` straight steps since the last turn (exe FUN_00439b94 / FUN_00439744):
  // never reverse; turning only after at least one straight step
  // exe FUN_0047e833(dir, x, y): straight ahead if the next cell is road; a side turn only if the road continues for TWO cells
  // that way (a one-cell notch is not an exit); when both sides are closed and the next cell is not road but the one after is, ahead stays open.
  roadMask(x, y, dir) {
    const r = (d, k) => this.isRoad(x + DIRS[d][0] * k, y + DIRS[d][1] * k);
    const [rd, ld] = [[3, 2], [2, 3], [0, 1], [1, 0]][dir];   // right / left of the walking direction
    const A = r(dir, 1), R1 = r(rd, 1), L1 = r(ld, 1); let m = A ? 1 << dir : 0;
    if (!L1 || !R1) {
      if (!L1 && !R1 && !A) { if (r(dir, 2)) m |= 1 << dir; }
      else { const sd = !L1 ? rd : ld; if (r(sd, 2)) m |= 1 << sd; }
    } else { if (r(rd, 2)) m |= 1 << rd; if (r(ld, 2)) m |= 1 << ld; }
    return m;
  }
  // exe FUN_00439b94: no U-turn, no turn right after a turn (run < 1), the Unlucky Zone is never entered unless already shrunk
  exits(x, y, dir, run, shrunk) {
    const m = this.roadMask(x, y, dir); const out = [];
    for (let d = 0; d < 4; d++) {
      if (!(m & (1 << d)) || d === OPP[dir]) continue;
      if (d !== dir && run < 1) continue;
      if (!shrunk && !this.inUnlucky(x, y) && this.inUnlucky(x + DIRS[d][0], y + DIRS[d][1])) continue;
      if (this.isRoad(x + DIRS[d][0], y + DIRS[d][1])) out.push(d);
    }
    if (!out.length && run >= 1) {   // safety net for odd map data (1-cell notches): any adjacent road except straight back
      for (let d = 0; d < 4; d++) if (d !== OPP[dir] && this.isRoad(x + DIRS[d][0], y + DIRS[d][1]) && !(!shrunk && !this.inUnlucky(x, y) && this.inUnlucky(x + DIRS[d][0], y + DIRS[d][1]))) out.push(d);
    }
    return out;
  }
  // all paths of exactly n steps (exe FUN_00439744 enumerates the end points for the dice preview)
  paths(x, y, dir, run, n, shrunk) {
    const res = [];
    const rec = (cx, cy, cd, cr, left, path) => {
      if (left === 0) { res.push(path); return; }
      for (const d of this.exits(cx, cy, cd, cr, shrunk)) rec(cx + DIRS[d][0], cy + DIRS[d][1], d, d === cd ? cr + (shrunk ? 0.5 : 1) : 0, left - 1, path.concat([[cx + DIRS[d][0], cy + DIRS[d][1], d]]));
    };
    rec(x, y, dir, run, n, []);
    return res;
  }
}

// ---------------------------------------------------------------- rendering
// ground tile of a cell. The alpha map data has "void" cells inside the board (flags 0x46/0x47, tile -1) and a few cells with an
// out-of-range tile (240/231 under map 0's T-rex); the exe leaves them black. We fill them with the nearest real ground tile.
const TILE_FIX = {};
function groundTile(x, y) {
  const c = DATA.map.grid[y][x]; const T = DATA.map.tiles;
  if (c.t >= 0 && c.t < T) return c.t;
  if (c.t < 0 && (c.f & 7) !== 7 && (c.f & 7) !== 6) return -1;   // outside the board
  const k = x + ',' + y; if (TILE_FIX[k] !== undefined) return TILE_FIX[k];
  let best = -1;
  for (let r = 1; r <= 5 && best < 0; r++) for (let dy = -r; dy <= r && best < 0; dy++) for (let dx = -r; dx <= r; dx++) {
    const n = DATA.map.grid[y + dy] && DATA.map.grid[y + dy][x + dx]; if (n && n.t >= 0 && n.t < T) { best = n.t; break; } }
  TILE_FIX[k] = best; return best;
}
// Cache ground chunks at the tiles' native resolution. Apply zoom and display scaling only when drawing to the board.
const GC = { N: 6, key: '', chunks: new Map(), scale: 1 };
function groundChunk(cx, cy) {
  const key = cx + ',' + cy; let ch = GC.chunks.get(key); if (ch) { GC.chunks.delete(key); GC.chunks.set(key, ch); return ch; }   // re-insert = most recently used
  const B = G.board, S = GC.scale, N = GC.N, x0 = cx * N, y0 = cy * N;
  const left = (x0 - y0 - N) * TW, top = (x0 + y0) * TH, w = 2 * N * TW, h = (2 * N - 2) * TH + 60;
  const cv = document.createElement('canvas'); cv.width = Math.ceil(w * S); cv.height = Math.ceil(h * S);
  const c2 = cv.getContext('2d'); c2.imageSmoothingEnabled = !!HD.ok; c2.imageSmoothingQuality = 'medium'; let any = false;
  for (let y = y0; y < Math.min(B.h, y0 + N); y++) for (let x = x0; x < Math.min(B.w, x0 + N); x++) {
    const ti = groundTile(x, y); const im = ti >= 0 && IMG['tile' + ti]; if (!im) continue; any = true;
    c2.drawImage(im, (isoX(x, y) - TW - left) * S, (isoY(x, y) - top) * S, 80 * S, 60 * S);
  }
  ch = { cv, left, top, w, h, empty: !any }; GC.chunks.set(key, ch);
  if (GC.chunks.size > 28) GC.chunks.delete(GC.chunks.keys().next().value);   // keep memory bounded (2 MB per chunk at Retina scale; Safari evicts canvases past a few hundred MB)
  return ch;
}
function drawGround(z) {
  const B = G.board, S = HD.ok ? HD.n : 1;
  const key = `${G.mapId}|${S}`; if (GC.key !== key) { GC.key = key; GC.scale = S; GC.chunks.clear(); }
  const nx = Math.ceil(B.w / GC.N), ny = Math.ceil(B.h / GC.N);
  const vx0 = cam.x - VW / 2 / z, vx1 = cam.x + VW / 2 / z, vy0 = cam.y - VH / 2 / z, vy1 = cam.y + VH / 2 / z;   // viewport in world units
  { let budget = 1; const tx0 = cam.tx - VW / 2 / z - 120, tx1 = cam.tx + VW / 2 / z + 120, ty0 = cam.ty - VH / 2 / z - 120, ty1 = cam.ty + VH / 2 / z + 120;   // where the camera is heading
    for (let cy = 0; cy < ny && budget; cy++) for (let cx = 0; cx < nx && budget; cx++) {
      const N = GC.N, x0 = cx * N, y0 = cy * N; const left = (x0 - y0 - N) * TW, top = (x0 + y0) * TH, w = 2 * N * TW, h = (2 * N - 2) * TH + 60;
      if (left + w < tx0 || left > tx1 || top + h < ty0 || top > ty1 || GC.chunks.has(cx + ',' + cy)) continue;
      groundChunk(cx, cy); budget--; } }
  for (let cy = 0; cy < ny; cy++) for (let cx = 0; cx < nx; cx++) {
    const N = GC.N, x0 = cx * N, y0 = cy * N; const left = (x0 - y0 - N) * TW, top = (x0 + y0) * TH, w = 2 * N * TW, h = (2 * N - 2) * TH + 60;
    if (left + w < vx0 || left > vx1 || top + h < vy0 || top > vy1) continue;
    const ch = groundChunk(cx, cy); if (ch.empty) continue;
    ctx.drawImage(ch.cv, (left - cam.x) * z + VW / 2, (top - cam.y) * z + VH / 2, w * z, h * z);
  }
}
const PERF = { on: false, n: 0, ground: 0, collect: 0, draw: 0, items: 0 };
function draw() {
  const B = G.board; if (!B) { ctx.fillStyle = '#1a2a12'; ctx.fillRect(0, 0, VW, VH); return; }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.imageSmoothingEnabled = HD.ok ? true : cam.zoom !== 1; ctx.imageSmoothingQuality = 'low';   // bilinear: 'medium' makes Chrome resample every one of ~400 draws per frame on the CPU
  ctx.fillStyle = '#1a2a12'; ctx.fillRect(0, 0, VW, VH);
  if (canvas.dataset.hd !== String(!!HD.ok)) { canvas.dataset.hd = String(!!HD.ok); canvas.style.imageRendering = HD.ok ? 'auto' : 'pixelated'; }
  const z = cam.zoom; const T0 = performance.now();
  drawGround(z); const T1 = performance.now();
  const items = [];
  // only the cells that can reach the screen (iso: x+y bounds the screen row, x−y the column)
  const sMin = Math.floor((cam.y - VH / 2 / z - 80) / TH), sMax = Math.ceil((cam.y + VH / 2 / z + 340) / TH), dMin = Math.floor((cam.x - VW / 2 / z - 160) / TW), dMax = Math.ceil((cam.x + VW / 2 / z + 160) / TW);   // tall elements reach ~300 px above their cell
  for (let y = 0; y < B.h; y++) for (let x = 0; x < B.w; x++) {
    if (x + y < sMin || x + y > sMax || x - y < dMin || x - y > dMax) continue;
    const c = B.grid[y][x]; const [sx, sy] = toScreen(x, y);
    const ei = (G.mapId === 0 && (c.e === 238 || c.e === 239)) ? 332 : c.e;   // map 0's elements 238/239 are black placeholders in the alpha data; 332 is the finished T-rex piece
    if ((c.f & 7) === 6) {   // animated object (map loader FUN_004775f0): kind 6 / 15 objects wait on frame 0 until triggered, the others loop
      const o = B.objAt[x + ',' + y]; const e = o && DATA.mapAnim && DATA.mapAnim.entries[o.id]; if (!e) continue;
      let f = 0; if (o.loop) f = Math.floor((performance.now() - o.t0) / FX.msPerFrame) % e.nf; else if (o.playing) { f = Math.floor((performance.now() - o.t0) / FX.msPerFrame); if (f >= e.nf) { o.playing = false; f = 0; } }
      const fr = e.frames[f] || [], mv = (e.move && e.move[f]) || [0, 0];
      items.push({ k: x + y, s: x, draw: () => { for (const it of fr) { const im = IMG['m' + G.mapId + 's' + it.s]; if (!im) continue; blendMode(it.l); ctx.drawImage(im, sx + (mv[0] + it.x) * z, sy + (mv[1] + it.y) * z, im.sw * z, im.sh * z); blendMode(0); } } });
      continue;
    }
    if (ei > 0 && IMG['elem' + ei]) { const im = IMG['elem' + ei]; const ex = sx - TW * z, ey = sy + 40 * z - im.sh * z, ew = im.sw * z, eh = im.sh * z;
      if (ex + ew < 0 || ex > VW || ey + eh < 0 || ey > VH) continue;   // off screen
      items.push({ k: x + y, s: x, draw: () => ctx.drawImage(im, ex, ey, ew, eh) }); }
  }
  if (G.highlight) for (const k of Object.keys(G.highlight)) {
    const [x, y] = k.split(',').map(Number); const [sx, sy] = toScreen(x, y);
    ctx.fillStyle = G.highlight[k] === 2 ? 'rgba(80,200,255,0.5)' : 'rgba(255,220,60,0.45)'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + TW * z, sy + TH * z); ctx.lineTo(sx, sy + 2 * TH * z); ctx.lineTo(sx - TW * z, sy + TH * z); ctx.closePath(); ctx.fill();
  }
  // Unlucky Zone tint
  const r = B.unluckyRect;
  for (let y = r.y1; y <= r.y2; y++) for (let x = r.x1; x <= r.x2; x++) if (B.isRoad(x, y)) {
    const [sx, sy] = toScreen(x, y); ctx.fillStyle = 'rgba(160,0,60,0.25)'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + TW * z, sy + TH * z); ctx.lineTo(sx, sy + 2 * TH * z); ctx.lineTo(sx - TW * z, sy + TH * z); ctx.closePath(); ctx.fill();
  }
  for (const l of B.lots) if (l.owner !== null) {
    const p = G.players[l.owner]; const [sx, sy] = toScreen(l.x, l.y);
    if (sx < -200 * z || sx > VW + 200 * z || sy < -400 * z || sy > VH + 200 * z) continue;
    const idx = p.color * 57 + markerIndex(p, l.level, l);
    items.push({ k: l.x + l.y, s: l.x, draw: () => { const im = IMG['bld' + idx]; if (im) ctx.drawImage(im, sx - TW * z, sy + 40 * z - im.sh * z, im.sw * z, im.sh * z); } });
  }
  G.players.forEach((p, i) => {
    if (p.out) return;
    if (!p.anim) setAnim(p, idleState(p));
    let [e, f] = animFrame(p); let fr = e.frames[f] || [];
    if (fr.some(it => IMG['spr' + it.s] === undefined)) { const ie = DATA.anim.entries[DATA.anim.chars[p.char][0][ST.idle][p.dir]]; if (ie && ie.frames[0]) { e = ie; f = 0; fr = ie.frames[0]; } }   // this animation is still loading: stand
    const [bx, by] = p.anim.from || [p.x, p.y]; const [sx, sy] = toScreen(bx, by);
    let mv = [0, 0];
    if (p.anim.walking && p.anim.to) {   // slide continuously from the square left to the square entered (time-based, not per animation frame — no 16-step judder)
      const t = Math.min(1, (performance.now() - p.anim.t0) / RULES.stepMs); mv = [(isoX(p.anim.to[0], p.anim.to[1]) - isoX(bx, by)) * t, (isoY(p.anim.to[0], p.anim.to[1]) - isoY(bx, by)) * t];
      cam.tx = isoX(bx, by) + mv[0]; cam.ty = isoY(bx, by) + mv[1] - 40;   // the camera tracks the walking sprite itself (only one sprite ever walks at a time)
    }
    // the walk frames of anime.dat carry the step inside their sprite offsets (item x/y = base + e.move[f], 0 → 37,−18 over 16 frames);
    // the time-based slide above replaces that, so the baked displacement is taken out while walking — otherwise the sprite moves
    // twice as fast and snaps back at every square (the stutter reported up to v0.10.17)
    const bm = p.anim.walking && e.move && e.move[f] ? e.move[f] : [0, 0];
    const ox = (i % 2 ? 5 : -5) * z + (mv[0] - bm[0]) * z, oy = (mv[1] - bm[1]) * z;   // small per-player offset so 2 players on one square stay visible
    items.push({ k: bx + by + 0.01 + (p.anim.walking ? (mv[0] + mv[1]) / 80 : 0), s: bx, draw: () => {
      if (G.turn === i) { ctx.strokeStyle = COLOR_HEX[COLORS[p.color]]; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(sx + ox, sy + TH * z + 4 * z + oy, 20 * z, 9 * z, 0, 0, Math.PI * 2); ctx.stroke(); }
      for (const it of fr) { const im = IMG['spr' + it.s]; if (!im) continue; blendMode(it.l); ctx.drawImage(im, sx + ox + it.x * z, sy + oy + it.y * z, im.sw * z, im.sh * z); blendMode(0); }
      if (p.sleeping) { ctx.fillStyle = '#fff'; ctx.font = `${12 * z}px sans-serif`; ctx.fillText('zzz', sx + ox + 10 * z, sy + oy - 40 * z); }
    } });
    // Clone Potion (3) / Split-in-Two Knife (1): look-alikes trailing behind on the cells just walked (exe FUN_0049ad26 follower sprites)
    const nClones = p.effects.reduce((n, e) => Math.max(n, e.clones || 0), 0);
    for (let k = 0; k < nClones && p.trail && k < p.trail.length; k++) {
      const [cx, cy] = p.trail[k]; const [csx, csy] = toScreen(cx, cy);
      items.push({ k: cx + cy + 0.005, s: cx, draw: () => { ctx.globalAlpha = 0.85; for (const it of fr) { const im = IMG['spr' + it.s]; if (im && !it.l) ctx.drawImage(im, csx + ox + it.x * z, csy + it.y * z, im.sw * z, im.sh * z); } ctx.globalAlpha = 1; } });
    }
  });
  // placed gadgets on the road (Shrinking Tunnel: Tools.dat 0x15 + direction, last frame held) and on lots (cannon 266 + colour + orient*4, missile 282 + colour)
  for (const o of G.objects) {
    const [sx, sy] = toScreen(o.x, o.y); const id = (o.kind === 'tunnel' ? 0x15 : 0x2f) + (o.dir || 0); const e = fxEntry(id);
    if (!e) { ctx.fillStyle = 'rgba(120,0,160,.7)'; ctx.fillRect(sx - 28 * z, sy + 4 * z, 56 * z, 13 * z); ctx.fillStyle = '#fff'; ctx.fillText(o.kind.toUpperCase(), sx, sy + 14 * z); continue; }
    if (!o.loaded) { o.loaded = true; fxLoad(id); }
    const fr = e.frames[e.nf - 1] || [];
    items.push({ k: o.x + o.y + 0.004, s: o.x, draw: () => { for (const it of fr) { const im = IMG['spr' + it.s]; if (im && !it.l) ctx.drawImage(im, sx + it.x * z, sy + it.y * z, im.sw * z, im.sh * z); } } });
  }
  for (const l of B.lots) if (l.obj && l.owner !== null) {
    const [sx, sy] = toScreen(l.x, l.y); const p = G.players[l.owner]; const im = IMG['bld' + (l.obj.kind === 'cannon' ? 266 + p.color + lotOrient(l) * 4 : 282 + p.color)];
    if (im) items.push({ k: l.x + l.y + 0.003, s: l.x, draw: () => ctx.drawImage(im, sx - TW * z, sy + 40 * z - im.sh * z, im.sw * z, im.sh * z) });
    else { ctx.fillStyle = 'rgba(160,30,30,.75)'; ctx.fillRect(sx - 28 * z, sy - 8 * z, 56 * z, 13 * z); ctx.fillStyle = '#fff'; ctx.fillText(l.obj.kind.toUpperCase(), sx, sy + 2 * z); }
  }
  for (const fx of FX.list) {
    const [sx, sy] = toScreen(fx.x, fx.y); const f = fxFrame(fx); const fr = fx.e.frames[f] || [];
    // The Sage's sprite coordinates already include the cloud's flight path.
    const mv = (!fx.sage && fx.e.move && fx.e.move[f]) || [0, 0];
    const fs = fx.scale || 1;
    items.push({ k: fx.sage ? Infinity : fx.x + fx.y + 0.03, s: fx.x, draw: () => {
      for (const it of fr) {
        const im = IMG['spr' + it.s]; if (!im) continue;
        blendMode(it.l);
        const bx = fx.dx + mv[0] + it.x + im.sw / 2, by = fx.dy + mv[1] + it.y + im.sh;
        const x = sx + (bx - im.sw * fs / 2) * z, y = sy + (by - im.sh * fs) * z;
        if (fx.sage) {
          ctx.save();
          ctx.imageSmoothingEnabled = fs * z * DPR < im.width / im.sw;
          ctx.drawImage(im, Math.round(x * DPR) / DPR, Math.round(y * DPR) / DPR, im.sw * fs * z, im.sh * fs * z);
          ctx.restore();
        } else ctx.drawImage(im, x, y, im.sw * fs * z, im.sh * fs * z);
        blendMode(0);
      }
    } });
  }
  const T2 = performance.now(); items.sort((a, b) => a.k - b.k || a.s - b.s).forEach(it => it.draw()); const T3 = performance.now();
  PERF.lastItems = items.length; if (PERF.on) { PERF.n++; PERF.ground += T1 - T0; PERF.collect += T2 - T1; PERF.draw += T3 - T2; PERF.items += items.length; }
  // no labels on the board (as in the original): a square's disc says what it is; hovering a lot shows its price / owner in a small tag
  if (G.hoverCell) {
    const [hx, hy] = G.hoverCell; const l = B.lotAt[hx + ',' + hy];
    const txt = l ? (l.owner === null ? L(`${basePrice(l)} dorayaki`, `${basePrice(l)} bánh rán`) : `${name(G.players[l.owner])} · ${L('L', 'cấp ')}${l.level} · ${L('rent', 'thuê')} ${rentOf(l)}`) : labelOf(B.special[hx + ',' + hy]) || '';
    if (txt) { const [sx, sy] = toScreen(hx, hy); ctx.font = `bold ${12 * z}px Nunito, sans-serif`; ctx.textAlign = 'center'; const w = ctx.measureText(txt).width + 12 * z;
      ctx.fillStyle = 'rgba(20,24,30,.8)'; ctx.beginPath(); ctx.roundRect(sx - w / 2, sy + 22 * z, w, 17 * z, 5 * z); ctx.fill(); ctx.fillStyle = l && l.owner !== null ? COLOR_HEX[COLORS[G.players[l.owner].color]] : '#fff'; ctx.fillText(txt, sx, sy + 34.5 * z); }
  }
  ctx.textAlign = 'left';
  // full-screen event animations (events.dat): 640x480 screen space scaled to the stage
  for (const fx of FX.screen) {
    const f = Math.max(0, Math.min(Math.floor((performance.now() - fx.t0) / FX.msPerFrame), fx.e.nf - 1)); const sc = VW / 640, oy = (VH - 480 * sc) / 2;
    for (const it of fx.e.frames[f]) { const im = IMG['spr' + it.s]; if (!im) continue; blendMode(it.l); ctx.drawImage(im, (it.x + 40) * sc, oy + it.y * sc, im.sw * sc, im.sh * sc); blendMode(0); }
  }
}
function labelOf(kind) { return (LANG === 'vi' ? { shop: 'CỬA HÀNG', mine: 'MỎ', minigame: 'TRÒ CHƠI', rollagain: 'ĐI TIẾP', warp: 'CỔNG', fine: 'PHẠT', finepot: 'HŨ PHẠT', rentpot: 'HŨ THUÊ', jackpot: 'ĐỘC ĐẮC', sage: 'TIÊN NHÂN', trap: 'BẪY' }
    : { shop: 'SHOP', mine: 'MINE', minigame: 'GAME', rollagain: 'AGAIN', warp: 'WARP', fine: 'FINE', finepot: 'POT', rentpot: 'RENT POT', jackpot: 'JACKPOT', sage: 'SAGE', trap: 'TRAP' })[kind] || ''; }
// building.dat: 4 colour blocks of 57 sprites (FUN_0047f5a2(board, colour*0x39 + …)): 0 = owned plate, 1–4 level-1 plate, 5–8 small ball,
// 9–12 ball, 13–40 = statue of the OWNER'S CHARACTER (13 + char*4: Doraemon, Nobita, Dorami, Shizuka, Suneo, Gian, Yellow Doraemon), 41–56 unused;
// the +0..3 is the lot's orientation towards the road (FUN_0047edd1), not an animation. Formula from FUN_0044a3?? @44263 / FUN_00415b?? @7163.
function markerIndex(p, level, lot) { const o = lotOrient(lot); return level === 0 ? 0 : level < 4 ? 1 + (level - 1) * 4 + o : 13 + CHAR_INFO[p.char].slot * 4 + o; }
function lotOrient(l) {
  if (l.orient !== undefined) return l.orient;
  const B = G.board, r = (x, y) => B.isRoad(x, y);
  let b = (r(l.x, l.y - 1) ? 1 : 0) | (r(l.x, l.y + 1) ? 2 : 0) | (r(l.x - 1, l.y) ? 4 : 0) | (r(l.x + 1, l.y) ? 8 : 0);
  if (b !== 1 && b !== 2 && b !== 4 && b !== 8) {   // several road sides: face the axis with less open ground
    let v = 0, h = 0;
    for (let k = 1; l.y - k >= 0 && !r(l.x, l.y - k); k++) v++; for (let k = 1; l.y + k < B.h && !r(l.x, l.y + k); k++) v++;
    for (let k = 1; l.x - k >= 0 && !r(l.x - k, l.y); k++) h++; for (let k = 1; l.x + k < B.w && !r(l.x + k, l.y); k++) h++;
    b = v < h ? b & 3 : b & 0xc;
  }
  return l.orient = b & 1 ? 0 : b & 2 ? 1 : b & 4 ? 2 : b & 8 ? 3 : 0;
}

// ---------------------------------------------------------------- economy (decompiled)
function basePrice(lot) { return F(lot.price * G.inflation); }
function lotValue(lot) { return F(basePrice(lot) * RULES.levelFactor[lot.level]); }
function upgradeCost(lot) { return F(basePrice(lot) * RULES.levelFactor[lot.level]); }
function sellValue(lot) { return F(basePrice(lot) * RULES.levelFactor[lot.level] / 2); }
function cluster(lot) { // same-owner lots connected through 4-neighbourhood (exe FUN_0043958b flood fill)
  const seen = new Set([lot.id]); const q = [lot]; const out = [];
  while (q.length) { const l = q.shift(); out.push(l);
    for (const [dx, dy] of DIRS) { const n = G.board.lotAt[(l.x + dx) + ',' + (l.y + dy)]; if (n && n.owner === lot.owner && !seen.has(n.id)) { seen.add(n.id); q.push(n); } } }
  return out;
}
function rentOf(lot) {
  const c = cluster(lot);
  if (c.length < 2) return F(basePrice(lot) * RULES.rentFactor[lot.level]);
  return F(c.length * c.reduce((s, l) => s + basePrice(l) * RULES.rentFactor[l.level], 0));
}
function worth(p) { const me = G.players.indexOf(p); return p.out ? -1 : F(p.money + p.deposit + p.accrued + G.board.lots.filter(l => l.owner === me).reduce((s, l) => s + lotValue(l), 0)); } // FUN_0044fc48
function lotsOf(p) { const me = G.players.indexOf(p); return G.board.lots.filter(l => l.owner === me); }
// abilities (FUN_0043a3c3): base 0xfff, shrunk removes TOOLS/COLLECT/MINIGAME/ATTACKABLE, each effect ANDs its mask and ORs its status bits
function abilities(p) {
  let a = 0xfff;
  if (p.sky) return A.MOVE;   // on the sky road (flag 0x800 of +0x2fc, FUN_0043a3c3): nothing but moving
  if (p.shrunk) a &= ~(A.TOOLS | A.COLLECT | A.MINIGAME | A.ATTACKABLE);
  for (const e of p.effects) a = (a & (e.abil | 0xfffff000)) | (e.or || 0);
  return a >>> 0;
}
function has(p, bit) { return (abilities(p) & bit) !== 0; }
function hasStatus(p, name) { return p.effects.some(e => e.status === name); }
function addEffect(p, e) { p.effects.push({ abil: 0xffffffff, or: 0, days: RULES.effectDays, ...e }); }
function toolCount(p) { return Object.values(p.tools).reduce((s, n) => s + n, 0); }

const FT = { last: 0, hist: [], show: QS.has('perf') };   // frame-time history for the F2 overlay
function loop() {
  G.tick++;
  const t0 = performance.now(); const dt = FT.last ? Math.min(100, t0 - FT.last) : 16.7; if (FT.last) { FT.hist.push(t0 - FT.last); if (FT.hist.length > 180) FT.hist.shift(); } FT.last = t0;
  const k = 1 - Math.pow(0.82, dt / 16.7);   // camera ease measured in time, not frames: the same motion at 30, 60 or 120 fps
  cam.x += (cam.tx - cam.x) * k; cam.y += (cam.ty - cam.y) * k;
  draw();
  if (FT.show) {
    const h = FT.hist.slice().sort((a, b) => a - b); const n = h.length || 1; const avg = h.reduce((a, b) => a + b, 0) / n, p95 = h[Math.floor(n * 0.95)] || 0, mx = h[n - 1] || 0, slow = h.filter(v => v > 33).length;
    const dd = performance.now() - t0; const ua = /Safari/.test(navigator.userAgent) && !/Chrome/.test(navigator.userAgent) ? 'Safari' : /Chrome/.test(navigator.userAgent) ? 'Chrome' : 'other';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.fillRect(8, 230, 440, 78); ctx.fillStyle = '#9f9'; ctx.font = '12px monospace'; ctx.textAlign = 'left';
    [`v${VERSION} ${ua} dpr ${DPR.toFixed(2)} canvas ${canvas.width}x${canvas.height} zoom ${cam.zoom.toFixed(2)} HD ${HD.ok ? L('on', 'bật') : L('off', 'tắt')}`,
     `frame avg ${avg.toFixed(1)} ms  p95 ${p95.toFixed(1)}  max ${mx.toFixed(1)}  >33ms: ${slow}/${n}  (${(1000 / avg).toFixed(0)} fps)`,
     `draw() ${dd.toFixed(1)} ms  items ${PERF.lastItems || 0}  chunks ${GC.chunks.size}  imgs ${Object.keys(IMG).length}`,
     `mem ${performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) + ' MB heap' : 'n/a'}  F2 hides this`].forEach((l, i) => ctx.fillText(l, 14, 248 + i * 17));
  }
  requestAnimationFrame(loop);
}
window.addEventListener('keydown', e => { if (e.key === 'F2') { FT.show = !FT.show; e.preventDefault(); } });
function focusOn(x, y) { cam.tx = isoX(x, y); cam.ty = isoY(x, y) - 40; }

// ---------------------------------------------------------------- UI helpers
function S(group, i) { const v = DATA.str[group][i]; return v === undefined && group === 'tools' && TOOLS[i] && TOOLS[i].text ? TOOLS[i].text : v; }   // remake gadgets carry their own text
function E(i) { return DATA.str.sage_events[i]; }
function line(p, slot) { const l = DATA.str[CHAR_INFO[p.char].lines][slot]; return (l && !l.startsWith('--')) ? l : ''; }
// voices (voice.dat, tools/export_voice.py): the exe's say-line method FUN_0044dcc9 plays clip <line index> of the character's
// group 0 (lines 0..83); FUN_0048fd3c plays group 2 clip <tool id> when a gadget is used. say() looks the line up by its text.
const VOICE = { el: null };
function voice(p, file) {
  if (MUSIC.muted || !p) return;
  try { if (VOICE.el) { VOICE.el.pause(); } const a = new Audio(`assets/voice/${p.char === 'yellowdora' ? 'doraemon' : p.char}/${file}.ogg`); a.volume = 0.8; VOICE.el = a; a.play().catch(() => {}); } catch (e) {}
}
function voiceForText(p, text) {
  const arr = DATA.str[CHAR_INFO[p.char].lines];
  for (let i = 0; i < 84; i++) { const l = arr[i]; if (l && !l.startsWith('--') && text.startsWith(l)) return i; }
  return -1;
}
function name(p) { return CHAR_INFO[p.char].name; }
function say(p, text, alt) {
  $('who').textContent = p ? `${name(p)} (P${G.players.indexOf(p) + 1})` : L('Sage', 'Tiên nhân');
  $('say').textContent = text.replace(/\\N/g, ' ');
  const u = p ? `${AP()}portraits/${alt ? ALT_PORTRAIT[p.char] : p.char}_${COLORS[p.color]}${alt ? '_alt' : ''}.png` : `${AP()}portraits/sage.png`;
  const cur = $('pimg'); const im = PORTRAIT[u];
  if (im && im !== cur) { im.id = 'pimg'; im.className = cur.className; im.alt = ''; cur.replaceWith(im); } else if (!im) cur.src = u;
  log(($('who').textContent) + ': ' + text.replace(/\\N/g, ' '));
  if (p) { const v = voiceForText(p, text); if (v >= 0) voice(p, `l_${String(v).padStart(3, '0')}`); }
}
function log(t) { G.log.push(t); if (G.log.length > 80) G.log.shift(); }
const ICON = (n) => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
function setActions(list) {
  const a = $('actions'); a.innerHTML = '';
  for (const it of list) { const b = document.createElement('button'); b.innerHTML = (it.icon ? ICON(it.icon) : it.img ? `<img class="ticon" src="${it.img}" alt="">` : '') + '<span></span>'; b.lastChild.textContent = it.label; if (it.cls) b.className = it.cls; b.onclick = it.fn; a.appendChild(b); }
}
function ask(p, text, options) { say(p, text); return new Promise(res => setActions(options.map((o, i) => ({ label: o.label, cls: o.cls, icon: o.icon, img: o.img, fn: () => { setActions([]); res(i); } })))); }
const TICON = (id, hl) => `${AP()}tools/icon_${String(id).padStart(2, '0')}${hl ? '_hl' : ''}.png`;   // shop icons: sprite2.dat 94+id / 628+id (exe FUN_0048f5f2)
function modal(html, buttons) {
  const m = $('modal'); m.innerHTML = html; $('overlay').classList.add('show');
  return new Promise(res => {
    const bar = document.createElement('div'); bar.className = 'mbar';
    buttons.forEach((b, i) => { const el = document.createElement('button'); el.textContent = b.label; if (b.cls) el.className = b.cls; el.onclick = () => { $('overlay').classList.remove('show'); res(i); }; bar.appendChild(el); });
    m.appendChild(bar);
  });
}
function pickCell(cells) { // wait for a click on one of the highlighted cells
  G.highlight = {}; cells.forEach(k => G.highlight[k] = 2);
  return new Promise(res => { G.onCell = (k) => { if (G.highlight && G.highlight[k]) { G.highlight = null; G.onCell = null; res(k); } }; });
}
function statusText(p) {
  const s = [];
  if (p.out) s.push(L('OUT', 'BỊ LOẠI')); if (p.sleeping) s.push(L('asleep', 'đang ngủ')); if (p.shrunk) s.push(L('tiny', 'tí hon'));
  for (const e of p.effects) s.push(`${effectName(e.name)}${e.days < 99 ? ' ' + e.days + L('d', ' ngày') : ''}`);
  return s.join(' · ');
}
function updateHUD() {
  const h = $('hud'); h.innerHTML = '';
  G.players.forEach((p, i) => {
    const d = document.createElement('div'); d.className = 'pcard' + (G.turn === i ? ' active' : '') + (p.out ? ' out' : ''); d.style.setProperty('--pc', COLOR_HEX[COLORS[p.color]]);
    d.innerHTML = `<img class="av" src="${AP()}portraits/${p.char}_${COLORS[p.color]}.png" alt=""><div style="min-width:0"><div class="name"><span class="dot"></span>${name(p)}${p.ai ? L('<span class="tag">AI</span>', '<span class="tag">MÁY</span>') : ''}${typeof NET !== 'undefined' ? NET.tag(i) : ''}</div>
      <div class="stats"><span class="money">${ICON('dorayaki')} ${F(p.money)}</span><span>${ICON('mine')} <b>${F(p.deposit + p.accrued)}</b></span><span>${ICON('house')} <b>${lotsOf(p).length}</b></span><span>${ICON('tools')} <b>${toolCount(p)}</b></span></div><div class="status">${statusText(p)}</div></div>`;
    h.appendChild(d);
  });
  const d = G.date;
  $('calendar').innerHTML = `<div>${ICON('cal')} <b>${fmtDate(d)}</b> · ${L('day', 'ngày')} ${G.dayIndex + 1}</div><div>${MAPS[G.mapId]} · ${L('ends', 'kết thúc')} ${fmtDay(G.endDate)}</div>
    <div class="chips"><span class="chip">${L('inflation', 'lạm phát')} ×${G.inflation.toFixed(2)}</span><span class="chip">${L('jackpot', 'độc đắc')} ${G.jackpot}</span><span class="chip">${L('fine pot', 'hũ phạt')} ${G.finePot}</span><span class="chip">${L('rent pot', 'hũ thuê')} ${G.rentPot}</span>${G.shopDiscountDays ? L('<span class="chip warn">shop −40%</span>', '<span class="chip warn">cửa hàng −40%</span>') : ''}${G.mineClosedDays ? L('<span class="chip warn">mine closed</span>', '<span class="chip warn">mỏ đóng cửa</span>') : ''}</div>`;
}

// ---------------------------------------------------------------- game flow
async function setup(preset) {   // preset: the picks made in the online lobby (js/net.js) — skips the local setup window
  const names = Object.keys(CHAR_INFO);   // Yellow Doraemon always selectable (player's choice, v0.10.20); the unlock / GO2HIDDENCHAR logic is kept but no longer gates him
  const defaults = ['doraemon', ...names.filter(n => n !== 'doraemon').sort(() => Math.random() - 0.5).slice(0, 3)];
  const html = `<h2>${L('Doraemon Monopoly — players', 'Doraemon Cờ Tỷ Phú — người chơi')} <small>v${VERSION}</small></h2><p>${L('Four players, as in the original: set each one to Human (hot-seat on this keyboard) or Computer and pick a character. Currency: dorayaki.', 'Bốn người chơi như bản gốc: chọn mỗi ô là Người (chơi chung một bàn phím) hoặc Máy rồi chọn nhân vật. Tiền tệ: bánh rán.')}</p>
    <div class="opts"><label>${L('Board', 'Bàn cờ')} <select id="mapsel">${MAPS.map((m, i) => `<option value="${i}">${i}. ${m}</option>`).join('')}</select></label><label>${L('Length', 'Độ dài')} <select id="len"><option value="3">${L('3 months (quick)', '3 tháng (nhanh)')}</option><option value="6">${L('6 months', '6 tháng')}</option><option value="12">${L('1 year (original default)', '1 năm (mặc định bản gốc)')}</option></select></label>
    <label class="chk"><input type="checkbox" id="track" checked> ${L('Classic track — mostly walk straight, turn at corners and now and then at forks (uncheck: random exit at every square, as the alpha exe)', 'Đường đi cổ điển — chủ yếu đi thẳng, rẽ ở góc và thỉnh thoảng rẽ ở ngã ba (bỏ chọn: mỗi ô rẽ ngẫu nhiên như bản alpha)')}</label>
    <label class="chk"><input type="checkbox" id="cheat"> ${L('GO2DOCTOR2 cheat — steer by clicking a destination', 'Mã GO2DOCTOR2 — bấm chuột để chọn ô đến')}</label></div><div class="players">` +
    [0, 1, 2, 3].map(i => `<div class="prow" style="--pc:${COLOR_HEX[COLORS[i]]}"><img class="av" id="pav${i}" src="${AP()}portraits/${defaults[i]}_${COLORS[i]}.png" alt=""><b>P${i + 1}</b>
      <select id="ptype${i}"><option value="h" ${i === 0 ? 'selected' : ''}>${L('Human', 'Người')}</option><option value="c" ${i ? 'selected' : ''}>${L('Computer', 'Máy')}</option></select>
      <select id="pchar${i}">${names.map(n => `<option value="${n}" ${n === defaults[i] ? 'selected' : ''}>${CHAR_INFO[n].name}</option>`).join('')}</select>
      <select id="plevel${i}" title="${L('Computer skill', 'Trình độ của máy')}"><option value="normal">${L('Normal (original AI)', 'Thường (AI bản gốc)')}</option><option value="hard">${L('Hard', 'Khó')}</option></select></div>`).join('') + `</div>`;
  const picks = preset || await new Promise(res => {
    modal(html, [{ label: L('Start', 'Bắt đầu'), cls: 'gold' }]).then(() => {
      const chars = [0, 1, 2, 3].map(i => $('pchar' + i).value); const ai = [0, 1, 2, 3].map(i => $('ptype' + i).value === 'c'); const level = [0, 1, 2, 3].map(i => $('plevel' + i).value);
      // duplicate characters: later rows get a free one (the original has no duplicate characters)
      for (let i = 1; i < 4; i++) if (chars.indexOf(chars[i]) < i) chars[i] = names.find(n => !chars.includes(n));
      if (ai.every(Boolean)) ai[0] = false;   // at least one human
      RULES.months = +$('len').value; G.mapSel = +$('mapsel').value; G.cheatSteer = $('cheat').checked; G.trackMode = $('track').checked; if (G.cheatSteer) sfx('cheat'); res({ chars, ai, level });
    });
    [0, 1, 2, 3].forEach(i => { $('pchar' + i).onchange = () => { $('pav' + i).src = `${AP()}portraits/${$('pchar' + i).value}_${COLORS[i]}.png`; };
      const lv = () => { $('plevel' + i).style.visibility = $('ptype' + i).value === 'c' ? 'visible' : 'hidden'; }; $('ptype' + i).onchange = lv; lv(); });
  });
  G.humans = picks.ai.filter(a => !a).length;
  loadingSay(L('Loading the board and character animations...', 'Đang tải bàn cờ và hoạt ảnh nhân vật...')); await Promise.all([loadMap(G.mapSel), loadCharAnims(picks.chars)]);
  G.players = picks.chars.map((c, i) => {
    const st = G.board.starts[i];
    return { char: c, color: i, ai: picks.ai[i], aiLevel: picks.ai[i] ? picks.level[i] : undefined, x: st.x, y: st.y, dir: st.dir, run: 1, anim: null, money: CHAR_INFO[c].startMoney || RULES.startMoney, deposit: 0, accrued: 0, steps: 0,
      tools: startingTools(c), effects: [], shrunk: false, sleeping: 0, out: false, shopVisited: false, luckyGun: 0, aiw: DATA.ai.chars[c].tools.slice(),
      net: (picks.owners && picks.owners[i]) || null };   // net: id of the online guest who plays this slot (null = this computer)
  });
  const now = new Date(); G.date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  G.endDate = new Date(G.date); G.endDate.setMonth(G.endDate.getMonth() + RULES.months);
  G.inflation = RULES.inflation; G.mineRate = RULES.mineRate;
  focusOn(G.players[0].x, G.players[0].y); cam.x = cam.tx; cam.y = cam.ty;
  updateHUD(); say(G.players[0], S('system', 3)); await sleep(1200);
  for (const p of G.players) { say(p, line(p, 0)); await sleep(700); }
  snapshot(); boardMusic();
  mainLoop();
}

async function mainLoop(startAt = 0) {
  while (true) {
    let restarted = false;
    for (let i = startAt; i < G.players.length; i++) {
      const p = G.players[i]; if (p.out) continue;
      G.turn = i; updateHUD(); focusOn(p.x, p.y);
      await playTurn(p);
      updateHUD();
      if (G.players.filter(q => !q.out).length <= 1) return gameOver();
      if (G.timeMachine) { G.timeMachine = false; restarted = true; break; }
    }
    startAt = 0;
    if (restarted) continue;
    G.rounds++;
    if (G.crazyDays && G.rounds < 2) continue;   // Crazy Timer: two rounds per day (exe DAT_004c84cc)
    G.rounds = 0;
    await dayEnd();
    if (G.date >= G.endDate) return gameOver();
  }
}

// --- turn (exe state 0 → 2 → 7 → 9 ...)
async function playTurn(p) {
  tickEffects(p);
  if (p.sleeping) {
    if (p.anim.state !== ST.sleep) setAnim(p, ST.sleep);
    if (hasStatus(p, 'robot')) { say(p, L('zzz... (the Mini Robot Helper plays for me: it can only buy and upgrade)', 'khò khò... (Robot tí hon chơi thay tớ: nó chỉ biết mua đất và nâng cấp)')); await sleep(600); p.robotTurn = true; await moveOnce(p); p.robotTurn = false; setAnim(p, ST.sleep); return; }   // [per text]
    say(p, line(p, 75) || 'zzz...'); await sleep(700); return;
  }
  if (p.anim.state === ST.sleep) setAnim(p, idleState(p));
  if (!has(p, A.MOVE)) { say(p, L(`${name(p)} cannot move this turn.`, `${name(p)} không thể đi lượt này.`)); await sleep(700); return; }
  const moves = has(p, A.TWICE) ? 2 : 1;
  for (let m = 0; m < moves; m++) {
    if (m === 1) { say(p, line(p, 90) || L('Moving twice!', 'Được đi hai lần!')); await sleep(600); }
    if (!p.ai) {
      while (true) {
        const opts = [{ label: L('Move', 'Đi'), icon: 'dice' }, { label: L(`Tools (${toolCount(p)})`, `Bảo bối (${toolCount(p)})`), cls: 'alt', icon: 'tools' }, { label: L('Log', 'Nhật ký'), cls: 'alt', icon: 'log' }, { label: L('System', 'Hệ thống'), cls: 'alt', icon: 'gear' }];
        const i = await ask(p, G.humans > 1 ? L(`${name(p)} — your turn.`, `${name(p)} — đến lượt bạn.`) : L('Your turn.', 'Đến lượt bạn.'), opts);
        voice(p, `m_${String([11, 12, 15, 13][i]).padStart(3, '0')}`);   // menu voices (FUN_0043c3d0, group 1): 11 Move, 12 Use Tool, 13 System, 14 Map, 15 Statistics
        if (i === 1) { sfx('tools'); const used = await useToolMenu(p); if (p.out) return; if (used) { G.turnsPlayed++; return; } continue; }   // a used gadget ends the turn (no move)
        if (i === 0) sfx('confirm');
        if (i === 2) { await showLog(); continue; }
        if (i === 3) { await systemMenu(p); continue; }
        break;
      }
    } else if (await aiTools(p)) { G.turnsPlayed++; return; }
    await moveOnce(p);
    if (p.out) return;
    G.turnsPlayed++;
  }
}
function tickEffects(p) {
  for (const e of p.effects) e.days--;
  const ended = p.effects.filter(e => e.days <= 0);
  p.effects = p.effects.filter(e => e.days > 0);
  if (ended.some(e => e.status === 'sleep') && !p.effects.some(e => e.status === 'sleep')) { p.sleeping = 0; setAnim(p, idleState(p)); }   // a second, longer sleep keeps them asleep
}

// Choice Dice: a human picks 1..max; the AI scores each count by where it could land (free lot / own lot / jackpot good, enemy lot / fine / hole bad)
async function chooseSteps(p, max) {
  if (!p.ai) return 1 + await ask(p, L('Choice Dice: how many steps?', 'Xúc xắc tùy chọn: đi mấy bước?'), Array.from({ length: max }, (_, i) => ({ label: String(i + 1), cls: 'gold' })));
  const B = G.board; const me = G.players.indexOf(p); let best = 1, bestSc = -1e9;
  for (let n = 1; n <= max; n++) {
    const paths = B.paths(p.x, p.y, p.dir, p.run, n, p.shrunk); if (!paths.length) continue;
    let sc = 0;
    for (const pt of paths) {
      const [x, y] = pt[n - 1]; const k = x + ',' + y; const b = B.beside[k]; const kind = B.special[k];
      if (b && b.lot) sc += b.lot.owner === null ? (p.money > basePrice(b.lot) ? 3 : 0) : b.lot.owner === me ? 2 : -(1 + b.lot.level);
      if (kind === 'jackpot' || kind === 'finepot' || kind === 'rentpot') sc += 3; else if (kind === 'fine' || kind === 'trap') sc -= 3; else if (kind === 'sage') sc += has(p, A.SAGE) ? 1 : 0;
    }
    sc /= paths.length; if (sc > bestSc) { bestSc = sc; best = n; }
  }
  say(p, L(`Choice Dice: ${best}!`, `Xúc xắc tùy chọn: ${best}!`)); await sleep(400); return best;
}
// dice + walk (exe FUN_0043c8eb state 2, FUN_0043daf5 state 7)
async function moveOnce(p) {
  const B = G.board;
  const max = p.shrunk ? RULES.diceShrunk : RULES.dice;
  let n = 1 + rnd(max);
  const cd = p.effects.find(e => e.status === 'choicedice');   // Choice Dice (remake gadget 42): pick the number instead of rolling
  if (cd) { p.effects = p.effects.filter(e => e !== cd); n = await chooseSteps(p, max); }
  let paths = [];
  for (; n > 0; n--) { paths = B.paths(p.x, p.y, p.dir, p.run, n, p.shrunk); if (paths.length) break; }
  if (n === 0) { p.dir = OPP[p.dir]; setAnim(p, idleState(p)); say(p, L('Dead end! Turning around.', 'Đường cụt! Quay đầu lại.')); await sleep(600); return; }
  const ends = [...new Set(paths.map(pt => pt[n - 1][0] + ',' + pt[n - 1][1]))];
  G.highlight = {}; ends.forEach(k => G.highlight[k] = 1);
  say(p, L(`Rolled ${n}${p.shrunk ? ' (tiny: dice 1–3)' : ''}!`, `Đổ được ${n}${p.shrunk ? ' (tí hon: xúc xắc 1–3)' : ''}!`)); await sleep(p.ai ? 400 : 700);
  let path;
  if (G.cheatSteer && !p.ai && ends.length > 1) {
    say(p, L(`Rolled ${n} — click a highlighted square (GO2DOCTOR2 cheat).`, `Đổ được ${n} — bấm vào một ô được tô sáng (mã GO2DOCTOR2).`));
    const k = await pickCell(ends); path = paths.filter(pt => pt[n - 1][0] + ',' + pt[n - 1][1] === k)[rnd(paths.filter(pt => pt[n - 1][0] + ',' + pt[n - 1][1] === k).length)];
  } else {
    // random direction at every square (exe: controller mask only used with the GO2DOCTOR2 cheat; otherwise rand(4) among allowed exits)
    path = []; let cx = p.x, cy = p.y, cd = p.dir, cr = p.run;
    for (let s = 0; s < n; s++) {
      let ex = B.exits(cx, cy, cd, cr, p.shrunk);
      if (hasStatus(p, 'badge')) ex = ex.filter(d => !alive().some(q => q !== p && hasStatus(q, 'badge') && q.x === cx + DIRS[d][0] && q.y === cy + DIRS[d][1]));   // North-South Pole Badge: repelled [per text]
      // "Classic track" (default): keep going straight while the road continues, choose only at forks / corners — the feel of the
      // released game; "alpha exe": rand(4) among the exits at every square (FUN_0043daf5)
      let d = ex.length ? (G.trackMode && ex.includes(cd) && rnd(4) !== 0 ? cd : ex[rnd(ex.length)]) : OPP[cd];   // track: 3-in-4 straight at a fork   // dead end → turn around (state 7: exits mask 0 → opposite direction)
      if (!B.isRoad(cx + DIRS[d][0], cy + DIRS[d][1])) break;
      cx += DIRS[d][0]; cy += DIRS[d][1]; cr = d === cd ? cr + (p.shrunk ? 0.5 : 1) : 0; cd = d; path.push([cx, cy, d]);   // exe +0x134: a shrunk player adds 0.5 per square → two straight squares before the next turn
    }
  }
  G.highlight = null;
  p.shopVisited = false;
  G.lotsThisMove = new Set(); let stopped = false;
  for (const [nx, ny, d] of path) {
    await walkStep(p, nx, ny, d);
    p.steps++;
    // while passing: shop (type 5) and mine (type 6) next to the road are entered right away (state 7)
    const tun = G.objects.find(o => o.kind === 'tunnel' && o.x === nx && o.y === ny);
    if (tun) { p.shrunk = !p.shrunk; p.tunnelShrunk = p.shrunk ? nx + ',' + ny : false;   // remembers which tunnel did it: the shrink ends when that tunnel is gone (dayEnd)
      say(p, p.shrunk ? (line(p, 119) || L('Shrunk by the tunnel!', 'Bị đường hầm thu nhỏ rồi!')) : L('Back to normal size!', 'Trở lại kích thước bình thường!')); setAnim(p, ST.walk); p.anim.walking = true; p.anim.from = [nx, ny]; p.anim.to = [nx, ny]; p.anim.t0 = performance.now(); await sleep(400); }
    const beside = B.beside[nx + ',' + ny];
    if (!p.robotTurn) {
      if (beside && beside.kind === 'shop' && !p.shopVisited) { p.shopVisited = true; if (has(p, A.SHOP)) await shop(p); else { say(p, L('Cannot buy tools right now.', 'Lúc này không mua bảo bối được.')); await sleep(500); } }
      if (beside && beside.kind === 'mine') await mine(p);
    }
    if (p.out) return;
    for (const [ddx, ddy] of DIRS) { const o = B.objAt[(nx + ddx) + ',' + (ny + ddy)]; if (o && o.kind === 15 && !B.inRect(1, o.x, o.y)) playMapObj(o.x, o.y); }   // kind 15 beside the road: its animation plays once as you pass (state 0xF case 0xf)
    if (await skyCheck(p, nx, ny)) { stopped = true; break; }   // hidden sky road: entry (shrine, shrunk, poorest) or its exit
  }
  // only the LANDING square counts: its own event (hole, warp, fine, jackpot, pots, Sage) and the lot beside it (buy / upgrade / rent).
  // Squares merely walked across are not processed (released-game rule) — only shop, mine and tunnels react while passing.
  setAnim(p, idleState(p));
  if (path.length) { const [lx, ly] = path[path.length - 1]; if (await processSquare(p, lx, ly)) stopped = true; if (p.out) return; }
  // Clone Potion / Split-in-Two Knife: the look-alikes walking behind also land next to lots and buy or upgrade them for their owner
  // (released-game rule reported by the player; they do not pay rent, trigger squares or fight cannons — buy/upgrade only [to be confirmed])
  if (!stopped && !p.robotTurn) {
    const nClones = p.effects.reduce((n, e) => Math.max(n, e.clones || 0), 0); const me = G.players.indexOf(p);
    for (let k = 0; k < nClones && p.trail && k < p.trail.length; k++) {
      const [cx, cy] = p.trail[k]; const b = B.beside[cx + ',' + cy]; if (!b || !b.lot || b.lot.obj) continue;
      if (b.lot.owner !== null && b.lot.owner !== me) continue;
      if (G.lotsThisMove.has(b.lot.id)) continue; G.lotsThisMove.add(b.lot.id);
      focusOn(cx, cy); say(p, L(`My clone #${k + 1} stops by a lot!`, `Phân thân số ${k + 1} của tớ ghé một lô đất!`)); await sleep(500);
      await handleLot(p, b.lot); if (p.out) return;
    }
    focusOn(p.x, p.y);
  }
  setAnim(p, idleState(p));
  const rope = p.effects.find(e => e.status === 'rope');   // Return Rope (remake gadget 43): back to the square it was tied on, whatever happened
  if (rope && !p.out && !p.sky) { p.effects = p.effects.filter(e => e !== rope); say(p, L('The Return Rope pulls me back!', 'Dây quay về kéo tớ trở lại!')); sfx('teleport'); await setAnim(p, ST.vanish, true); p.x = rope.x; p.y = rope.y; p.dir = rope.dir; p.run = 1; if (p.shrunk && !B.inUnlucky(p.x, p.y) && !hasStatus(p, 'shrink') && !p.tunnelShrunk) p.shrunk = false; focusOn(p.x, p.y); await setAnim(p, ST.appear, true); setAnim(p, idleState(p)); }
  // leaving the Unlucky Zone un-shrinks (state 9 enter: outside rect 3 → clear flag 0x400)
  if (!stopped && p.shrunk && !B.inUnlucky(p.x, p.y) && !hasStatus(p, 'shrink') && !p.tunnelShrunk) p.shrunk = false;
  updateHUD();
}
// Suneo's perk (status 0x8000000, walk handler FUN_0043daf5 @ 0x36388): whenever Suneo and another player cross paths on a square —
// either one walking through the other — the other pays Suneo 20 × inflation (float 0x4b9ab0). Flyers are exempt.
async function suneoToll(p) {
  if (has(p, A.FLY)) return;
  for (const q of alive()) {
    if (q === p || q.x !== p.x || q.y !== p.y || has(q, A.FLY)) continue;
    const suneo = p.char === 'suneo' ? p : q.char === 'suneo' ? q : null; if (!suneo) continue;
    const payer = suneo === p ? q : p; const toll = F(20 * G.inflation);
    payer.money -= toll; suneo.money += toll;
    say(payer, (line(payer, 5 + rnd(4)) || L('Oh!', 'Ối!')) + L(` (−${toll} dorayaki toll to ${name(suneo)})`, ` (−${toll} bánh rán phí qua đường cho ${name(suneo)})`)); await sleep(600);
    say(suneo, line(suneo, 0) || L('Heh heh!', 'He he!')); await sleep(500); updateHUD();
  }
}
async function walkStep(p, nx, ny, d) {
  p.run = (p.dir === d) ? p.run + (p.shrunk ? 0.5 : 1) : 0; p.dir = d;
  // one continuous clock across squares: the next step starts exactly where the previous one ended (setTimeout drift is not accumulated
  // and the sprite never pauses at the square border), so a 6-square move is one unbroken slide
  const now = performance.now(); const t0 = p.walkClock && now >= p.walkClock && now - p.walkClock < 80 ? p.walkClock : now;
  setAnim(p, has(p, A.FLY) ? ST.fly : ST.walk); p.anim.t0 = t0; p.anim.walking = true; p.anim.from = [p.x, p.y]; p.anim.to = [nx, ny];   // 16 original frames per square; the sprite slides by time (draw)
  p.walkClock = t0 + RULES.stepMs * (G.timeScale || 1);
  // no focusOn(nx, ny) here: draw() aims the camera at the sliding sprite every frame; aiming it at the destination square first made
  // the camera lurch ahead and then pull back on every square (the stutter reported up to v0.10.16)
  await new Promise(r => setTimeout(r, Math.max(0, p.walkClock - performance.now())));
  (p.trail = p.trail || []).unshift([p.x, p.y]); if (p.trail.length > 4) p.trail.length = 4;   // cells behind the player: the Clone Potion / Split Knife look-alikes walk there
  p.x = nx; p.y = ny; setAnim(p, idleState(p));   // stand still between squares (the walk cycle must not run in place)
  await suneoToll(p);
}
async function processSquare(p, x, y) {
  const B = G.board; const k = x + ',' + y; const kind = B.special[k];
  if (p.robotTurn) { const b = B.beside[k]; if (b && b.lot && (b.lot.owner === null || b.lot.owner === G.players.indexOf(p))) await handleLot(p, b.lot); return; }
  if (kind && !['shop', 'mine', 'deco', 'minigame'].includes(kind)) {
    if (has(p, A.FLY)) { say(p, L('Flying over it with the Bamboo Copter!', 'Bay qua bằng Chong chóng tre!')); await sleep(500); }
    else if (kind === 'fine') await punish(p);
    else if (kind === 'sage') { if (has(p, A.SAGE)) await sageEvent(p); else { say(p, L('The Sage ignores you.', 'Tiên nhân làm lơ bạn.')); await sleep(500); } }
    else if (kind === 'jackpot') await jackpot(p);
    else if (kind === 'finepot') await collectPot(p, 'fine');
    else if (kind === 'rentpot') await collectPot(p, 'rent');
    else if (kind === 'rollagain') { say(p, line(p, 90) || L('Roll again!', 'Được đổ thêm lần nữa!')); await sleep(600); await moveOnce(p); return true; }
    else if (kind === 'warp') { await warp(p); return true; }
    else if (kind === 'trap') { await trap(p); return true; }
  }
  const beside = B.beside[k];
  if (beside && beside.lot && beside.lot.obj) { if (await triggerObject(p, beside.lot)) return true; }
  if (beside && beside.lot) {   // 12 lots on map 0 border two road squares: the exe would ask to buy, then to upgrade the same lot in one move — handle each lot once per move [remake addition]
    if (!(G.lotsThisMove instanceof Set && G.lotsThisMove.has(beside.lot.id))) { if (!(G.lotsThisMove instanceof Set)) G.lotsThisMove = new Set(); G.lotsThisMove.add(beside.lot.id); await handleLot(p, beside.lot); }
  }
  else if (beside && beside.kind === 'minigame') { if (has(p, A.MINIGAME)) { await miniGame(p); return true; } say(p, line(p, 116) || L('No mini-games for you.', 'Bạn không được chơi trò chơi nhỏ.')); await sleep(500); }   // exe state 0xF case 4 → state 0x14 mini-game
}

// placed tools on a lot: Invincible Cannon fires opponents to the Unlucky Zone; Homemade Missile (owner passing) fires a random opponent — both send the
// victim to map point 3, the Unlucky Zone entry (FUN_004a43be / FUN_004a522a: FUN_004804c4(map,3) then FUN_004385f2 on the target)
async function triggerObject(p, lot) {
  const o = lot.obj; const me = G.players.indexOf(p);
  if (o.kind === 'cannon' && lot.owner !== me && !has(p, A.FLY)) { say(p, L(`${name(G.players[lot.owner])}'s Invincible Cannon fires me to the Unlucky Zone!`, `Pháo bất bại của ${name(G.players[lot.owner])} bắn tớ bay tới Khu xui xẻo!`)); await sendToUnlucky(p); return true; }
  if (o.kind === 'missile' && lot.owner === me) {
    const c = attackTargets(p); if (!c.length) { say(p, line(p, 77) || L('The missile finds no target!', 'Tên lửa không tìm thấy mục tiêu!')); await sleep(500); return false; }
    const q = c[rnd(c.length)]; say(p, L(`Homemade Missile! ${name(q)} is blasted to the Unlucky Zone!`, `Tên lửa tự chế! ${name(q)} bị thổi bay tới Khu xui xẻo!`)); lot.obj = null; await sendToUnlucky(q); focusOn(p.x, p.y); return false;
  }
  return false;
}
// ----- land (exe state 9 → 0xA buy / 0xB upgrade / 0xD sell / 0xE rent)
async function handleLot(p, lot) {
  const me = G.players.indexOf(p);
  if (lot.owner === null) {
    const price = basePrice(lot);
    if (p.money <= price) { say(p, line(p, 76) || L('Not enough dorayaki...', 'Không đủ bánh rán...')); sfx('poor'); await sleep(600); return; }   // exe: money must exceed price
    if (!has(p, A.BUY)) { say(p, L('Cannot buy land right now.', 'Lúc này không mua đất được.')); await sleep(500); return; }
    let buy;
    if (p.ai) { buy = isHard(p) ? hardBuy(p, lot) : aiLandScore(p, lot) > 0; say(p, line(p, 44)); await sleep(500); }   // exe FUN_0044b4e8 (AI table, per character) / Hard AI
    else buy = (await ask(p, `${S('system', 4)}${price}${S('system', 5)}`, [{ label: L(`Buy (${price} dorayaki)`, `Mua (${price} bánh rán)`), cls: 'gold' }, { label: L('No thanks', 'Thôi khỏi'), cls: 'alt' }])) === 0;
    if (buy) { p.money -= price; lot.owner = me; lot.level = 0; lot.invested = price; say(p, line(p, 47)); sfx('buy'); await emote(p, ST.happy); } else { say(p, line(p, 48)); sfx('confirm'); await sleep(500); }
  } else if (lot.owner === me) {
    if (!has(p, A.UPGRADE)) { say(p, L('Cannot upgrade right now.', 'Lúc này không nâng cấp được.')); await sleep(400); return; }
    const cost = upgradeCost(lot), sell = sellValue(lot);
    const canUp = lot.level < RULES.maxLevel && p.money > cost;   // FUN_0044257a: level>3 or money<=cost → sell-only dialog
    let up;
    if (p.ai) { up = isHard(p) ? hardUpgrade(p, lot, canUp) : aiUpgrade(p, lot, canUp); }   // exe FUN_0044ba36 / Hard AI
    else if (canUp) up = await ask(p, `${S('system', 6)}${cost}${S('system', 7)}`, [{ label: L(`Upgrade (${cost} dorayaki)`, `Nâng cấp (${cost} bánh rán)`), cls: 'gold' }, { label: L(`Sell (${sell} dorayaki)`, `Bán (${sell} bánh rán)`), cls: 'red' }, { label: L('Keep as is', 'Giữ nguyên'), cls: 'alt' }]);
    else up = (await ask(p, L(`${line(p, 53) || 'Keep it or sell it?'} (Max level or not enough dorayaki to upgrade.)`, `${line(p, 53) || 'Giữ hay bán?'} (Đã tối đa cấp hoặc không đủ bánh rán để nâng cấp.)`), [{ label: L(`Sell (${sell} dorayaki)`, `Bán (${sell} bánh rán)`), cls: 'red' }, { label: L('Keep', 'Giữ'), cls: 'alt' }])) === 0 ? 1 : 2;
    if (up === 0) { p.money -= cost; lot.level++; lot.invested += cost; say(p, line(p, 51) || L('Upgraded!', 'Đã nâng cấp!')); sfx('upgrade'); }
    else if (up === 1) { p.money += sell; lot.owner = null; lot.level = 0; lot.invested = 0; lot.obj = null; say(p, L(`${line(p, 52) || ''} Sold the land for ${sell} dorayaki.`, `${line(p, 52) || ''} Bán đất được ${sell} bánh rán.`)); sfx('sell'); }
    else say(p, line(p, 52));
    await sleep(500);
  } else {
    const owner = G.players[lot.owner]; if (owner.out) { lot.owner = null; return; }
    if (has(p, A.FLY)) return;
    if (!has(p, A.PAYRENT)) { say(p, hasStatus(p, 'robot') ? (line(p, 63) || S('system', 25)) : L('No rent to pay!', 'Không phải trả tiền thuê!')); await sleep(600); return; }
    if (!has(owner, A.COLLECT)) { say(owner, L('Cannot collect rent right now...', 'Lúc này không thu tiền thuê được...')); await sleep(600); return; }
    let rent = rentOf(lot); if (has(owner, A.COLLECT2)) rent *= 2; if (has(p, A.PAY2)) rent *= 2;
    const rac = p.effects.find(e => e.status === 'raccoon'); const payee = rac && !G.players[rac.who].out ? G.players[rac.who] : owner;   // Raccoon-Dog Suit: rent goes to the suit's user (exe FUN_00443bb1 tool 15)
    const rev = p.effects.find(e => e.status === 'reverse');
    if (rev) { p.effects = p.effects.filter(e => e !== rev); owner.money -= rent; p.money += rent; say(p, L(`Reverse Pen! ${name(owner)} pays me ${rent}!`, `Bút đảo ngược! ${name(owner)} phải trả cho tớ ${rent}!`)); await sleep(700); await checkBankrupt(owner); return; }   // FUN_00443bb1: flag 0x40000, used up
    p.money -= rent; payee.money += rent; G.rentPot += rent; sfx('rent');   // DAT_004cda3c accumulates every rent paid (collected on cell type 13)
    const n = cluster(lot).length;
    say(p, L(`${line(p, 127) || 'Rent!'} (−${rent} dorayaki to ${name(payee)}${payee !== owner ? ' — Raccoon-Dog Suit!' : ''}${n > 1 ? `, ${n}-lot street bonus` : ''})`, `${line(p, 127) || 'Tiền thuê!'} (−${rent} bánh rán cho ${name(payee)}${payee !== owner ? ' — Bộ đồ chồn!' : ''}${n > 1 ? `, thưởng dãy ${n} lô` : ''})`)); await sleep(600);
    say(payee, line(payee, 64) || L(`+${rent} rent!`, `+${rent} tiền thuê!`)); await sleep(400);
    if (hasStatus(p, 'soldiers') && !owner.sleeping && !hasStatus(owner, 'soldiers')) { owner.sleeping = 1; addEffect(owner, { name: 'sleeping', status: 'sleep', days: 5 }); setAnim(owner, ST.sleep); say(owner, L('The Toy Soldiers attack! ', 'Lính đồ chơi tấn công! ') + (line(owner, 118) || 'zzz')); await sleep(600); }   // exe FUN_00494bd0: the landlord gets effect 42 (sleep, 5 days)
    await checkBankrupt(p);
  }
  updateHUD();
}
async function checkBankrupt(p) { // exe: going into debt is allowed; the day-end check (debtCheck) counts the days in the red
  if (p.money < 0 && !p.debtWarned) { p.debtWarned = true; say(p, L(`In debt! Get back above zero within ${RULES.debtDays} days or lose everything.`, `Mắc nợ rồi! Phải về trên số 0 trong ${RULES.debtDays} ngày, nếu không sẽ mất tất cả.`)); await sleep(700); }
  if (p.money >= 0) p.debtWarned = false;
  updateHUD();
}
// FUN_00474525 (new day) → FUN_0043b38c: money < 0 → debt counter +1 (else reset); 15 → FUN_00453d9c eliminates the player:
// every lot is freed (marker and cannon/missile removed), tools and effects are cleared, the others cheer (line 59)
async function debtCheck() {
  for (const p of alive()) {
    if (p.money >= 0) { p.debtDays = 0; continue; }
    p.debtDays = (p.debtDays || 0) + 1;
    if (p.debtDays < RULES.debtDays) { say(p, L(`Still in debt (day ${p.debtDays} of ${RULES.debtDays})...`, `Vẫn còn nợ (ngày ${p.debtDays}/${RULES.debtDays})...`)); await sleep(500); continue; }
    for (const lot of lotsOf(p)) { lot.owner = null; lot.level = 0; lot.invested = 0; lot.obj = null; }
    p.tools = {}; p.effects = []; p.out = true; setAnim(p, ST.sad);
    say(p, (line(p, 25) || 'I lost...') + L(' (bankrupt: 15 days in debt)', ' (phá sản: nợ 15 ngày)')); sfx('bad'); await sleep(900);
    for (const q of alive()) { say(q, line(q, 59) || 'Ha!'); await sleep(400); }
  }
  updateHUD();
}

// ----- special squares (FUN_0044442d)
async function punish(p) {
  if (hasStatus(p, 'bee')) { say(p, line(p, 78) || L('The Savings Bee protects my dorayaki!', 'Ong tiết kiệm giữ bánh rán giúp tớ!')); await sleep(600); return; }   // tool 20 skips the fine
  const fine = F((RULES.fineBase + rnd(RULES.fineRange)) * G.inflation);
  p.money -= fine; G.finePot += fine; say(p, L(`${S('system', 21)} (−${fine} dorayaki into the punishment pot, now ${G.finePot})`, `${S('system', 21)} (−${fine} bánh rán vào hũ phạt, hiện có ${G.finePot})`)); sfx('bad'); await emote(p, ST.sad); await checkBankrupt(p);
}
async function jackpot(p) {
  let amt = G.jackpot; if (p.sky || hasStatus(p, 'lucky')) amt *= 3;   // flag 0x800 (set only by the sky trip) triples jackpot / pots
  G.jackpot += RULES.jackpotStep; if (G.jackpot > RULES.jackpotCap) G.jackpot = RULES.jackpotStart;
  p.money += amt; say(p, L(`${S('system', 20)} (+${amt} dorayaki)`, `${S('system', 20)} (+${amt} bánh rán)`)); sfx('good'); await emote(p, ST.happy);
}
async function emote(p, state) { if (p.sleeping) { await sleep(600); return; } await setAnim(p, state, true); setAnim(p, idleState(p)); }
async function collectPot(p, which) {
  const pot = which === 'fine' ? G.finePot : G.rentPot;
  if (pot <= 0) { say(p, line(p, 83) || L('Nothing here.', 'Ở đây không có gì.')); await sleep(500); return; }
  const amt = (p.sky || hasStatus(p, 'lucky')) ? pot * 3 : pot; if (which === 'fine') G.finePot = 0; else G.rentPot = 0;
  p.money += amt; say(p, L(`${S('system', 24)} (+${amt} dorayaki)`, `${S('system', 24)} (+${amt} bánh rán)`)); sfx('good'); await sleep(700);
}
// ----- the hidden sky road (exe states 0x16 FUN_004462ba / 0x17 FUN_004466f8, checked from state 9 FUN_00440a13)
// Entry: a player standing inside rect 1 (the shrine on maps 6/7) while shrunk, who is the poorest player alive (nobody has a lower worth),
// is wiped away by the bell animation (events.dat 0x12, marker 0x6f = the swap) and set down at point 1 facing east, flag 0x800 set:
// only moving is allowed and every jackpot / pot on the way pays triple. Exit: reaching point 2 plays the bell again and drops the player
// on a random plain square (same picker as Warp) facing a direction that square can be left in; the flag is cleared.
function isPoorest(p) { return !alive().some(q => q !== p && worth(q) < worth(p)); }
function playMapObj(x, y) { const o = G.board.objAt[x + ',' + y]; if (o && !o.loop && !o.playing) { o.playing = true; o.t0 = performance.now(); const e = DATA.mapAnim && DATA.mapAnim.entries[o.id]; if (e) for (const [f, n] of e.sfx) setTimeout(() => sfxId(n), f * FX.msPerFrame); } }
async function skyCheck(p, x, y) {
  const B = G.board; if (!B.hasSky) return false;
  if (p.sky) { if (x === B.skyExit.x && y === B.skyExit.y) { await skyExit(p); return true; } return false; }
  if (B.inRect(1, x, y) && p.shrunk && isPoorest(p)) { await skyTrip(p); return true; }
  return false;
}
async function skyTrip(p) {
  const B = G.board; say(p, L('The shrine glows... I am being carried up to the sky!', 'Ngôi đền phát sáng... Tớ đang được đưa lên trời!')); await sleep(800);
  await playScreenFx(0x12, async () => {
    p.effects = p.effects.filter(e => e.status !== 'shrink');   // the Shrink Flashlight (gadget 0x27) is removed on the way up
    p.x = B.skyEntry.x; p.y = B.skyEntry.y; p.dir = 3; p.run = 1; p.sky = true; setAnim(p, idleState(p)); focusOn(p.x, p.y);
  });
  say(p, L('The sky road! Every treasure here pays triple — but that is all I can do up here.', 'Con đường trên trời! Kho báu ở đây trả gấp ba — nhưng trên này tớ chỉ làm được vậy thôi.')); await sleep(900); updateHUD();
}
async function skyExit(p) {
  const B = G.board; say(p, L('End of the sky road. Back down to earth!', 'Hết đường trên trời. Trở về mặt đất!')); await sleep(600);
  await playScreenFx(0x12, async () => {
    let cands = B.warpTargets(p.x, p.y); if (!cands.length) cands = B.mainList.filter(([x, y]) => !B.inUnlucky(x, y));
    const [x, y] = cands[rnd(cands.length)]; p.x = x; p.y = y; p.run = 1; p.sky = false;
    const ex = [0, 1, 2, 3].filter(d => B.isRoad(x + DIRS[d][0], y + DIRS[d][1])); p.dir = ex.length ? ex[rnd(ex.length)] : 0;   // FUN_004466f8: a facing the square can be left in
    setAnim(p, idleState(p)); focusOn(x, y);
  });
  updateHUD();
}
// full-screen animation from events.dat (drawn in screen space over the board, 640x480 scaled to the stage); `atMarker` runs at marker 0x6f
async function playScreenFx(id, atMarker) {
  const e = DATA.efx && DATA.efx.entries[id]; if (!e) { if (atMarker) await atMarker(); return; }
  const ids = new Set(); for (const fr of e.frames) for (const it of fr) ids.add(it.s);
  await loadSprs(ids);
  const fx = { e, t0: performance.now() }; FX.screen.push(fx);
  for (const [f, n] of e.sfx) setTimeout(() => sfxId(n), f * FX.msPerFrame);
  const mark = e.events.find(ev => ev[1] === 0x6f); const mf = mark ? mark[0] : Math.floor(e.nf / 2);
  await sleep(mf * FX.msPerFrame); if (atMarker) await atMarker();
  await sleep(Math.max(0, (e.nf - mf) * FX.msPerFrame)); FX.screen = FX.screen.filter(f => f !== fx);
}
async function warp(p) { // FUN_0043b478: random plain road square outside the Unlucky Zone bands (see Board.warpTargets)
  let cands = G.board.warpTargets(p.x, p.y); if (!cands.length) cands = G.board.mainList.filter(([x, y]) => (x - p.x) ** 2 + (y - p.y) ** 2 >= 20 && !G.board.inUnlucky(x, y));
  const [x, y] = cands[rnd(cands.length)]; say(p, line(p, 54) || L('Whoa!', 'Oái!')); sfx('teleport'); await setAnim(p, ST.vanish, true);
  p.x = x; p.y = y; p.run = 1; focusOn(x, y); await setAnim(p, ST.appear, true); setAnim(p, idleState(p)); await processSquare(p, x, y);
}
async function trap(p) { // FUN_0043c073: fall into the hole → Unlucky Zone entry (map point 3), shrunk (flag 0x400) until you leave the zone
  const e = G.board.unluckyEntry; say(p, (line(p, 54) || L('Ah......!', 'Á......!')) + L(' Fell into the Unlucky Zone!', ' Rơi xuống Khu xui xẻo rồi!')); sfx('teleport'); await setAnim(p, ST.fall, true);
  p.x = e.x; p.y = e.y; p.dir = e.dir; p.run = 1; focusOn(e.x, e.y); await setAnim(p, ST.appear, true); await setAnim(p, ST.sad, true); setAnim(p, idleState(p));
  p.shrunk = true;   // exe order: fall → teleport → appear → sad → idle, and only then flag 0x400 — the player keeps his size until his next move
}
async function sendToUnlucky(p) { const e = G.board.unluckyEntry; sfx('teleport'); await setAnim(p, ST.vanish, true); p.x = e.x; p.y = e.y; p.dir = e.dir; p.run = 1; p.sky = false; p.shrunk = true; await setAnim(p, ST.appear, true); setAnim(p, idleState(p)); }

// ----- mine (type 6, exe state 0x11): deposit dorayaki; it earns mineRate/365 per day (FUN_00438332)
async function mine(p) {
  { const b = G.board.beside[p.x + ',' + p.y]; const k = Object.keys(G.board.objAt).find(k => { const o = G.board.objAt[k]; return o.kind === 6 && Math.abs(o.x - p.x) + Math.abs(o.y - p.y) === 1; }); if (k) { const [ox, oy] = k.split(',').map(Number); playMapObj(ox, oy); } }   // the ore cart rolls out
  if (G.mineClosedDays || G.date.getDay() === 0) { say(p, line(p, 63) ? L('The mine is closed', 'Mỏ đóng cửa') + (G.date.getDay() === 0 ? L(' on Sundays.', ' vào Chủ nhật.') : '.') : L('The mine is closed.', 'Mỏ đóng cửa.')); await sleep(500); return; }
  if (p.ai) {   // exe FUN_0044bed2: keep at least w[7] cash, put w[8]% (w[9]% after the 15th) of cash+deposit into the mine
    const w = DATA.ai.chars[p.char].w; const total = p.money + p.deposit; let cash = total - F(w[G.date.getDate() > 14 ? 9 : 8] * total / 100);
    if (cash < w[7]) cash = Math.min(total, w[7]);
    if (isHard(p)) cash = Math.min(total, hardCashTarget(p));   // Hard AI: keep the reserve (plus money for land ahead), bank the rest
    const dep = F(total - cash) - F(p.deposit);
    if (dep > 0 && p.money >= dep) { p.money -= dep; p.deposit += dep; say(p, L(`Hides ${dep} dorayaki in the mine.`, `Giấu ${dep} bánh rán vào mỏ.`)); await sleep(500); }
    else if (dep < 0) { p.money -= dep; p.deposit += dep; say(p, L(`Takes ${-dep} dorayaki out of the mine.`, `Lấy ${-dep} bánh rán ra khỏi mỏ.`)); await sleep(500); }
    return;
  }
  music(7);
  const i = await ask(p, L(`The Mine. Cash ${F(p.money)}, in the mine ${F(p.deposit)} + ${F(p.accrued)} interest (rate ${Math.round((G.mineRate) * 100)}%/year, paid daily).`, `Mỏ. Tiền mặt ${F(p.money)}, trong mỏ ${F(p.deposit)} + ${F(p.accrued)} tiền lãi (lãi suất ${Math.round((G.mineRate) * 100)}%/năm, trả hằng ngày).`),
    [{ label: L('Put in 200', 'Gửi 200'), cls: 'gold' }, { label: L('Put in half', 'Gửi một nửa'), cls: 'gold' }, { label: L('Take all out', 'Rút hết') }, { label: L('Leave', 'Rời đi'), cls: 'alt' }]);
  if (i === 0 && p.money >= 200) { p.money -= 200; p.deposit += 200; } else if (i === 1) { const h = F(p.money / 2); p.money -= h; p.deposit += h; } else if (i === 2) { p.money += p.deposit + p.accrued; p.deposit = p.accrued = 0; }
  if (i !== 3) sfx('confirm'); boardMusic(); updateHUD();
}

// ----- Sage (type 14 square → state 8, FUN_004166fd): uniform random event among 35, re-rolled while not applicable;
// Lucky Charm forces a good one; NOGOOD/NOBAD status (bad luck / luck blessing) block the opposite kind.
// reply indexes the speaker's own lines. Without a matching line, keep the event announcement.
const SAGE = [
  { id: 0, good: 1, reply: 89, ok: p => true, run: async p => { const ids = Object.keys(TOOLS).map(Number).filter(i => i !== 33); const t = ids[rnd(ids.length)]; p.tools[t] = (p.tools[t] || 0) + 1; say(null, `${E(0)}${TOOLS[t].name}${E(1)}`); } },
  { id: 1, good: 1, reply: 90, ok: p => true, run: async p => { addEffect(p, { name: 'moves ×2', or: A.TWICE }); say(null, E(2)); } },
  { id: 2, good: 1, reply: 92, ok: p => true, run: async p => { addEffect(p, { name: 'rent ×2', or: A.COLLECT2 }); say(null, E(3)); } },
  { id: 3, good: 1, reply: 94, ok: p => G.board.lots.some(l => l.owner === null), run: async p => { const free = G.board.lots.filter(l => l.owner === null); const l = free[rnd(free.length)]; l.owner = G.players.indexOf(p); l.level = 0; l.invested = basePrice(l); say(null, E(4) + ` (${l.x},${l.y})`); } },
  { id: 4, good: 1, reply: 95, ok: p => lotsOf(p).some(l => l.level < RULES.maxLevel), run: async p => { const c = lotsOf(p).filter(l => l.level < RULES.maxLevel); c[rnd(c.length)].level++; say(null, E(5)); } },
  { id: 5, good: 1, reply: 96, all: true, ok: p => true, run: async (p, all) => { for (const q of all ? alive() : [p]) addEffect(q, { name: 'luck', or: A.COLLECT2 | A.NOBAD }); say(null, all ? E(6) : E(7)); } },
  { id: 6, good: 1, reply: 97, ok: p => true, run: async p => { addEffect(p, { name: 'skips rent', abil: ~A.PAYRENT }); say(null, E(8)); } },
  { id: 7, good: 1, reply: 99, ok: p => true, run: async p => { addEffect(p, { name: 'protected', abil: ~A.ATTACKABLE }); say(null, E(9)); } },
  { id: 8, good: 1, reply: 100, all: true, ok: p => true, run: async (p, all) => { const amt = F(RULES.sageGift * G.inflation); for (const q of all ? alive() : [p]) q.money += amt; say(null, all ? `${E(10)}${amt}${E(11)}` : `${E(12)}${amt}${E(13)}`); sfx('good'); } },
  { id: 9, good: 1, ok: p => true, run: async p => { G.mineRate += (rnd(10) + 1) / 100; say(null, E(14) + L(` (now ${Math.round(G.mineRate * 100)}%)`, ` (hiện là ${Math.round(G.mineRate * 100)}%)`)); } },
  { id: 10, good: 1, ok: p => alive().some(q => q.sleeping), run: async p => { for (const q of alive()) { q.sleeping = 0; q.effects = q.effects.filter(e => e.status !== 'sleep'); } say(null, E(15)); } },
  { id: 11, good: 1, ok: p => alive().filter(q => has(q, A.MINIGAME) && !q.sleeping).length >= 2, run: async p => { say(null, E(16)); await sleep(800); await miniGame(p); } },
  { id: 12, good: 1, reply: 104, ok: p => true, run: async p => { const n = lotsOf(p).filter(l => l.level > 0).length; const amt = F(RULES.sagePerBuilding * G.inflation); p.money += n * amt; say(null, `${E(17)}${amt}${E(18)} (${n} ${L('buildings', 'công trình')} → +${n * amt})`); } },
  { id: 13, good: 1, reply: 105, ok: p => true, run: async p => { G.shopDiscountDays = RULES.shopDiscountDays; say(null, E(19)); } },
  { id: 14, good: 0, reply: 106, val: 500, all: true, ok: p => true, run: async (p, all) => { for (const q of all ? alive() : [p]) addEffect(q, { name: 'no tools', abil: ~A.TOOLS }); say(null, all ? E(20) : E(21)); } },
  { id: 15, good: 0, reply: 107, val: 700, ok: p => true, run: async p => { addEffect(p, { name: 'skips turns', abil: ~A.MOVE }); say(null, L('Hmph! You cannot move for a while!', 'Hừ! Ngươi tạm thời không được di chuyển!')); } },
  { id: 16, good: 0, reply: 108, val: 1000, ok: p => true, run: async p => { addEffect(p, { name: 'no rent income', abil: ~A.COLLECT }); say(null, E(23)); } },
  { id: 17, good: 0, reply: 110, val: 800, ok: p => true, run: async p => { addEffect(p, { name: 'no buying', abil: ~A.BUY }); say(null, E(24)); } },
  { id: 18, good: 0, reply: 112, val: 800, ok: p => true, run: async p => { addEffect(p, { name: 'no upgrading', abil: ~A.UPGRADE }); say(null, E(25)); } },
  { id: 19, good: 0, reply: 114, val: 500, ok: p => true, run: async p => { addEffect(p, { name: 'no shopping', abil: ~A.SHOP }); say(null, E(26)); } },
  { id: 20, good: 0, reply: 116, val: 500, ok: p => true, run: async p => { addEffect(p, { name: 'no Sage', abil: ~(A.MINIGAME | A.SAGE) }); say(null, E(27)); } },
  { id: 21, good: 0, reply: 118, val: 2000, ok: p => true, run: async p => { p.sleeping = 1; addEffect(p, { name: 'sleeping', status: 'sleep' }); setAnim(p, ST.sleep); say(null, E(28)); } },
  { id: 22, good: 0, reply: 119, val: 800, all: true, ok: p => true, run: async (p, all) => { for (const q of all ? alive() : [p]) { q.shrunk = true; addEffect(q, { name: 'shrunk', status: 'shrink', abil: ~(A.TOOLS | A.SHOP | A.MINIGAME) }); } say(null, all ? E(29) : E(30)); } },
  { id: 23, good: 0, reply: 120, val: 1000, all: true, ok: p => true, run: async (p, all) => { for (const q of all ? alive() : [p]) addEffect(q, { name: 'bad luck', or: A.PAY2 | A.NOGOOD }); say(null, all ? E(31) : E(32)); } },
  { id: 24, good: 0, reply: 122, val: 1000, all: true, ok: p => true, run: async (p, all) => { for (const q of all ? alive() : [p]) addEffect(q, { name: 'pays rent ×2', or: A.PAY2 }); say(null, all ? E(33) : E(34)); } },
  { id: 25, good: 0, reply: 123, val: 800, all: true, ok: p => true, run: async (p, all) => { const amt = F(RULES.sageFine * G.inflation); for (const q of all ? alive() : [p]) q.money -= amt; say(null, all ? `${E(35)}${amt}${E(36)}` : `${E(37)}${amt}${E(38)}`); sfx('bad'); } },
  { id: 26, good: 0, reply: 124, val: 500, all: true, ok: p => toolCount(p) > 0, run: async (p, all) => { for (const q of all ? alive() : [p]) { const ids = Object.keys(q.tools).filter(t => q.tools[t] > 0); if (ids.length) { const t = ids[rnd(ids.length)]; q.tools[t]--; } } say(null, all ? E(39) : E(40)); } },
  { id: 27, good: 0, val: 2000, ok: p => G.board.lots.some(l => l.obj), run: async p => { const ow = [...new Set(G.board.lots.filter(l => l.obj).map(l => l.owner))]; const v = ow[rnd(ow.length)]; G.board.lots.forEach(l => { if (l.owner === v) l.obj = null; }); say(null, E(41) + L(` ${name(G.players[v])}'s cannons and missiles are destroyed!`, ` Pháo và tên lửa của ${name(G.players[v])} bị phá hủy!`)); } },
  { id: 28, good: 0, val: 200, ok: p => true, run: async p => { G.mineRate = Math.max(0, G.mineRate - (rnd(20) + 1) / 100); say(null, E(42) + L(` (now ${Math.round(G.mineRate * 100)}%)`, ` (hiện là ${Math.round(G.mineRate * 100)}%)`)); } },
  { id: 29, good: 0, reply: 127, val: 1000, ok: p => lotsOf(p).some(l => l.obj), run: async p => { const n = lotsOf(p).filter(l => l.obj).length; const amt = F(100 * G.inflation); p.money -= n * amt; say(null, `${E(43)}${amt}${E(44)} (${n} → −${n * amt})`); } },
  { id: 30, good: 0, reply: 128, val: 500, all: true, ok: p => true, run: async (p, all) => { for (const q of all ? alive() : [p]) await sendToUnlucky(q); say(null, all ? E(45) : E(46)); focusOn(p.x, p.y); } },
  { id: 31, good: 0, val: 100, ok: p => true, run: async p => { G.mineClosedDays = RULES.mineClosedDays; say(null, E(47)); } },
  { id: 32, good: 0, reply: 130, val: 1000, ok: p => lotsOf(p).some(l => l.level > 0 || l.obj), run: async p => { const tax = F(lotsOf(p).reduce((s, l) => s + RULES.sageBuildingTax[l.level] + (l.obj ? (l.obj.kind === 'cannon' ? 200 : 250) : 0), 0) * G.inflation); p.money -= tax; say(null, E(48) + ` (−${tax})`); } },
  { id: 33, good: 0, val: 0, ok: p => G.saves.length > 1, run: async p => { say(null, E(49)); await sleep(1200); restoreSnapshot(G.saves[rnd(G.saves.length - 1)]); } },
  { id: 34, good: 0, val: 1000, ok: p => true, run: async p => { const al = alive(); const each = F(al.reduce((s, q) => s + q.money, 0) / al.length); al.forEach(q => q.money = each); say(null, E(50) + ` (${each} each)`); } },
];

function sageReply(ev, player) {
  if (ev.reply == null) return '';
  // A building bonus can be zero when the player only owns empty land.
  if (ev.id === 12 && !lotsOf(player).some(l => l.level > 0)) return '';
  return line(player, ev.reply);
}
function alive() { return G.players.filter(q => !q.out); }
// The Sage's visit, after the exe's scene object (FUN_00415d50 constructor, FUN_004166fd state machine, events.dat animations 0–10):
// the Sage rides in on his cloud beside the player (entry 0, player turns to face him), idles (1), greets (text 8); on a click he gestures (2)
// and at its marker 0x6f three treasure chests (9) pop up one after the other; text 9; the player picks a chest (red arrow 10, AI rnd(3));
// the Sage casts (4) and the other chests vanish; the chosen chest opens good (7) or bad (6) with the event text; a click closes it (8, 9
// reversed) and the Sage leaves in a puff (5). Good or bad: NOGOOD → bad, NOBAD → good, otherwise rand(1000) < 667 → BAD (one in three
// visits is good), then a random event of that class whose precondition holds.
async function waitPlayer(p, text) { if (text) say(null, text); if (p.ai) await sleep(1100); else await new Promise(res => setActions([{ label: L('Continue', 'Tiếp tục'), cls: 'gold', fn: () => { setActions([]); res(); } }])); }
async function sageEvent(p) {
  // The player faces down-left. Keep the cloud in the foreground, clear of the player's face.
  const ms = FX.msPerFrame;
  const cloud = { dx: -2 * TW - 200, dy: 3 * TH - 180, scale: 1.2 };
  const at = (id, o = {}) => playFx('ev:' + id, p.x, p.y, { hold: true, sage: true, ...(id <= 5 ? cloud : {}), ...o });
  const chestPos = i => ({ dx: 166 - 54 * i, dy: -48 + 24 * i });
  const charm = hasStatus(p, 'charm'), grudge = hasStatus(p, 'grudge');
  const wantGood = has(p, A.NOGOOD) || grudge ? false : has(p, A.NOBAD) || charm ? true : rnd(1000) >= 667;
  let ev = null; const pool = SAGE.filter(e => !!e.good === wantGood && e.ok(p));
  if (pool.length) ev = pool[rnd(pool.length)];
  focusOn(p.x, p.y); sfx('sage');
  const heading = p.dir, startX = p.x, startY = p.y;
  p.dir = 1; setAnim(p, idleState(p));
  const arrive = await at(0); await fxWait(arrive); fxStop(arrive);
  let idle = await at(1, { loop: true });
  await waitPlayer(p, S('system', 8));
  fxStop(idle); const talk = await at(2); await sleep((fxMarker(talk, 0x6f) || 45) * ms);
  const chests = []; for (let i = 0; i < 3; i++) chests.push(await at(9, { ...chestPos(i), rev: true, f0: -6 * i }));   // FUN_00401767(obj, 0): beam down, land as a closed chest
  await fxWait(talk); fxStop(talk); idle = await at(3, { loop: true });
  await fxWait(chests[2]);
  await waitPlayer(p, S('system', 9));
  let sel;
  if (p.ai) { sel = rnd(3); const arrow = await at(10, { ...chestPos(sel), dy: chestPos(sel).dy - 30, loop: true }); await sleep(800); fxStop(arrow); }
  else { const arrow = await at(10, { ...chestPos(0), dy: chestPos(0).dy - 30, loop: true }); sel = await ask(null, L('Which chest?', 'Chọn rương nào?'), [{ label: L('Right chest', 'Rương phải') }, { label: L('Middle chest', 'Rương giữa') }, { label: L('Left chest', 'Rương trái') }]); fxStop(arrow); sfx('confirm'); }
  fxStop(idle); const cast = await at(4); await sleep((fxMarker(cast, 0x6f) || 25) * ms);
  for (let i = 0; i < 3; i++) if (i !== sel) { fxStop(chests[i]); const v = await at(9, chestPos(i)); fxWait(v).then(() => fxStop(v)); }   // the others beam back up
  await fxWait(cast); fxStop(cast); idle = await at(3, { loop: true });
  // the reveal
  if (!ev) { say(null, S('system', 14)); await sleep(600); }
  else {
    const open = await at(ev.good ? 7 : 6, chestPos(sel)); sfx(ev.good ? 'good' : 'bad');
    if (!ev.good && has(p, A.NOBAD)) { for (const e of p.effects) if (e.or & A.NOBAD) e.or &= ~A.NOBAD; p.effects = p.effects.filter(e => e.or || e.abil !== undefined || e.status); await waitPlayer(p, L('Your luck blessing absorbs the bad event!', 'Vận may của bạn hóa giải điều xui!')); ev = null; }   // the 0x20000 bit is used up
    else {
      const all = ev.all && rnd(1000) < 501;   // "everyone" variant: rand(1000) < 0x1f5 in the event constructors
      let victim = p;
      if (!ev.good) {
        const dia = p.effects.find(e => e.status === 'diamond'); if (dia && !G.players[dia.who].out) { victim = G.players[dia.who]; say(null, L(`The Bad-Luck Diamond passes this to ${name(victim)}!`, `Kim cương xui xẻo chuyển điều này sang ${name(victim)}!`)); await sleep(700); }   // [per text]
        if (hasStatus(victim, 'meter') && ev.val) { const c = F(ev.val * G.inflation); victim.money += c; say(victim, L(`Misfortune Meter: +${c} dorayaki compensation.`, `Máy đo vận rủi: +${c} bánh rán tiền bồi thường.`)); await sleep(600); }   // exe: event value [0xe] x inflation (FUN_0043a8bf tool 0x22)
      }
      await ev.run(victim, all);
      await waitPlayer(p);
      const reply = sageReply(ev, victim);
      if (reply) say(victim, reply, true);
      await emote(victim, ev.good ? ST.happy : ST.sad); for (const q of alive()) { if (q.sleeping && q.anim.state !== ST.sleep) setAnim(q, ST.sleep); else if (!q.sleeping && q.anim && q.anim.state === ST.sleep) setAnim(q, idleState(q)); await checkBankrupt(q); }
    }
    fxStop(open);
  }
  fxStop(chests[sel]); const close = await at(8, chestPos(sel)); await fxWait(close); fxStop(close);
  const gone = await at(9, chestPos(sel)); await fxWait(gone); fxStop(gone);
  fxStop(idle); const leave = await at(5); await fxWait(leave); fxStop(leave);
  if (p.x === startX && p.y === startY && p.dir === 1) p.dir = heading;
  updateHUD();
}

// ----- shop (exe FUN_004a64d7: price = table * inflation * discount% / 100; sell-back = table2 * inflation)
function shopTable() { return DATA.map.shops[0].prices; }
function tablePrice(id) { return TOOLS[id].price !== undefined ? TOOLS[id].price : shopTable()[1 + id]; }
function shopPrice(id) { return F(tablePrice(id) * G.inflation * (G.shopDiscountDays ? 60 : 100) / 100); }
function sellBack(id) { return F((TOOLS[id].sell !== undefined ? TOOLS[id].sell : shopTable()[43 + id]) * G.inflation); }
function shopItems(p) { return Object.keys(TOOLS).map(Number).filter(id => tablePrice(id) > 0 && !(p && (CHAR_INFO[p.char].noTools || []).includes(id))); }
async function shop(p) {
  if (p.ai) {   // exe FUN_0044c33f: tools sorted by the character's weight, budget = w[11]% of cash, at most w[10] items, only tools not already held
    const w = DATA.ai.chars[p.char].w; let budget = isHard(p) ? Math.max(0, p.money - reserveCash(p)) * 0.6 : w[11] * p.money / 100; let n = 0; const bought = [];
    const order = isHard(p) ? hardShopOrder(p) : shopItems(p).sort((a, b) => (p.aiw[b] || 0) - (p.aiw[a] || 0));
    for (const id of order) {
      const pr = shopPrice(id); if (pr <= 0 || (p.tools[id] || 0) > 0 || pr > budget) continue;
      budget -= pr; p.money -= pr; p.tools[id] = 1; bought.push(TOOLS[id].name); if (++n >= (isHard(p) ? 3 : w[10])) break;
    }
    if (bought.length) { say(p, line(p, 13) + L(` (bought ${bought.join(', ')})`, ` (đã mua ${bought.join(', ')})`)); sfx('shopBuy'); } else say(p, line(p, 14));
    await sleep(600); return;
  }
  await shopUI(p);
  say(p, line(p, 14) || L('Shopping done!', 'Mua sắm xong!')); boardMusic();
}
// the human shop window; buys and sells on `p` directly and returns what was done ([{buy: id} | {sell: id}]) — online, the window runs on
// the shopper's own computer and the host replays that list
async function shopUI(p) {
  const ops = [];
  music(8); sfx('shop');
  const render = () => `<h2>${L('Tool Shop', 'Cửa hàng bảo bối')}${G.shopDiscountDays ? L(' <span class="chip warn">40% off</span>', ' <span class="chip warn">giảm 40%</span>') : ''}</h2><p class="chips"><span class="chip">${ICON('dorayaki')} ${F(p.money)}</span><span class="chip">${ICON('tools')} ${Object.keys(p.tools).filter(t => p.tools[t] > 0).map(t => `${TOOLS[t].name} ×${p.tools[t]}`).join(', ') || L('nothing', 'chưa có gì')}</span></p><div class="shoplist">` +
    shopItems(p).map(id => `<div class="tool"><img class="ticon big" src="${TICON(id, p.tools[id] > 0)}" alt=""><div class="d"><b>${TOOLS[id].name}</b> <span class="price">${shopPrice(id)} ${L('dorayaki · sells back', 'bánh rán · bán lại')} ${sellBack(id)}</span><br>${S('tools', id).split('\\N').slice(2).join(' ').replace(/\s+/g, ' ')}</div><button data-i="${id}" ${p.money < shopPrice(id) ? 'disabled' : ''}>${L('Buy', 'Mua')}</button>${p.tools[id] ? `<button class="alt" data-s="${id}">${L('Sell', 'Bán')}</button>` : ''}</div>`).join('') + '</div>';
  await new Promise(res => {
    const bind = () => {
      $('modal').querySelectorAll('button[data-i]').forEach(b => b.onclick = () => { const id = +b.dataset.i; if (p.money >= shopPrice(id)) { p.money -= shopPrice(id); p.tools[id] = (p.tools[id] || 0) + 1; ops.push({ buy: id }); sfx('shopBuy'); redraw(); } });
      $('modal').querySelectorAll('button[data-s]').forEach(b => b.onclick = () => { const id = +b.dataset.s; if (p.tools[id] > 0) { p.tools[id]--; p.money += sellBack(id); ops.push({ sell: id }); sfx('shopSell'); redraw(); } });
    };
    const redraw = () => { modal(render(), [{ label: L('Leave shop', 'Rời cửa hàng'), cls: 'alt' }]).then(res); bind(); updateHUD(); };
    redraw();
  });
  return ops;
}

// ----- tools
async function useToolMenu(p) {
  if (!has(p, A.TOOLS)) { say(p, L('You cannot use tools right now.', 'Lúc này bạn không dùng bảo bối được.')); await sleep(600); return; }
  const ids = Object.keys(p.tools).filter(t => p.tools[t] > 0).map(Number).filter(id => !(CHAR_INFO[p.char].noTools || []).includes(id));   // FUN_0040b809: Gian cannot use 10/19/27
  if (!ids.length) { say(p, L('You have no tools. Visit a SHOP square.', 'Bạn chưa có bảo bối nào. Hãy ghé ô CỬA HÀNG.')); await sleep(600); return; }
  const sel = await chooseTool(p, ids); if (sel === null || !(p.tools[sel] > 0)) return false;
  const why = canUseTool(p, sel); if (why) { sfx('deny'); say(p, why); await sleep(1000); return false; }   // refused: gadget kept, turn continues
  p.tools[sel]--; await applyTool(p, sel); return true;
}
// the tool window itself: resolves to the chosen gadget id, or null (Back). Online, it runs on the computer of the player whose turn it is.
async function chooseTool(p, ids) {
  // the original tool window (bitmaps.dat 20 = tool_panel.png, 431×480): 128×128 picture (sprite2 30+id) top-left, description below it,
  // 2×5 slots of 40×40 icons (sprite2 94+id, 628+id when selected) with the count, arrows to page through
  let page = 0, sel = ids[0]; const PER = 10;
  const desc = id => { const parts = S('tools', id).split('\\N'); const dur = parts.find(x => /^(Duration|Thời hạn)/.test(x)); const durVal = dur ? parts[parts.indexOf(dur) + 1] : null; return `<b>${TOOLS[id].name}</b><br>${parts.slice(1).filter(x => x && x !== durVal && !/^Duration|^Source|^Manga|^Instant|days?$|^Thời hạn|^Nguồn|^Truyện|^Tức thì|\d ngày$/.test(x)).join(' ')}${dur ? `<br><i>${durVal || ''}</i>` : ''}`; };
  const html = `<div class="tpanel" style="background-image:url('${AP()}ui/tool_panel.png')">
    <img class="tbig" id="tbig" src="${AP()}tools/big_${String(sel).padStart(2, '0')}.png" alt="">
    <div class="tdesc" id="tdesc">${desc(sel)}</div>
    <div class="tarrow l t" id="tprev" title="${L('previous page', 'trang trước')}"></div><div class="tarrow r t" id="tnext" title="${L('next page', 'trang sau')}"></div><div class="tarrow l b" id="tprev2"></div><div class="tarrow r b" id="tnext2"></div>
    <div id="tslots"></div><div class="tpage" id="tpage"></div></div>`;
  const r = await new Promise(res => {
    modal(html, [{ label: L('Use', 'Dùng'), cls: 'gold' }, { label: L('Back', 'Quay lại'), cls: 'alt' }]).then(res);
    const slots = $('tslots'); const npages = Math.ceil(ids.length / PER);
    const draw = () => {
      slots.innerHTML = ids.slice(page * PER, page * PER + PER).map((id, k) => `<div class="tslot${id === sel ? ' on' : ''}" data-id="${id}" style="left:${208 + (k % 2) * 88}px;top:${95 + Math.floor(k / 2) * 52.5}px"><img src="${TICON(id, id === sel)}" alt=""><span>×${p.tools[id]}</span></div>`).join('');
      $('tpage').textContent = npages > 1 ? `${page + 1} / ${npages}` : '';
      slots.querySelectorAll('.tslot').forEach(el => { el.onclick = () => { const id = +el.dataset.id; if (id === sel) { $('overlay').classList.remove('show'); res(0); return; } sel = id; $('tbig').src = `${AP()}tools/big_${String(sel).padStart(2, '0')}.png`; $('tdesc').innerHTML = desc(sel); draw(); }; });
    };
    $('tprev').onclick = $('tprev2').onclick = () => { page = (page + npages - 1) % npages; draw(); }; $('tnext').onclick = $('tnext2').onclick = () => { page = (page + 1) % npages; draw(); };
    draw();
  });
  return r === 0 ? sel : null;
}
function attackTargets(p) { // opponents an attack tool may hit: attackable, not a Friendship-Ring friend of the attacker
  return alive().filter(q => q !== p && has(q, A.ATTACKABLE) && q.char !== CHAR_INFO[p.char].cannotAttack && !q.effects.some(e => e.status === 'friend' && e.who === G.players.indexOf(p)));
}
function besideLot(p) { const b = G.board.beside[p.x + ',' + p.y]; return b && b.lot ? b.lot : null; }
async function pickLot(p, filter, prompt) {
  const cells = G.board.lots.filter(filter).map(l => l.x + ',' + l.y); if (!cells.length) return null;
  if (p.ai) return G.board.lotAt[cells[rnd(cells.length)]];
  say(p, prompt); const k = await pickCell(cells); return G.board.lotAt[k];
}
// Pre-use validation — returns the refusal line (string) or '' when the gadget may be used. Mirrors the exe's per-tool
// "can use" checks: Homemade Missile / Cannon (FUN_004a4c9b) need a lot beside the player (0x2c "Looks like there's no
// building!"), owned by the player (0x2b "This land isn't mine!") and still at level 0 (0x2a "There's already a building here!").
function canUseTool(p, id) {
  const t = TOOLS[id]; if (!t) return L('Unknown gadget.', 'Bảo bối không xác định.');
  if ((CHAR_INFO[p.char].noTools || []).includes(id)) return L('I cannot use this one.', 'Tớ không dùng được bảo bối này.');   // Gian: 10 / 19 / 27 (the computer got around the tool window's filter)
  if (t.instant === 'restore') { const l = besideLot(p); if (!l || (l.level === 0 && !l.obj)) return L('Nothing to restore here.', 'Ở đây không có gì để phục hồi.'); }
  if (t.instant === 'timecloth') { const l = besideLot(p); if (!l || l.owner === null) return L('No building beside me.', 'Bên cạnh không có công trình nào.'); }
  if (t.instant === 'relocate') { const mine = lotsOf(p); if (!mine.length) return L('You own no land.', 'Bạn chưa có lô đất nào.'); if (!G.board.lots.some(l => l.owner !== null && l !== mine[0])) return L('There is no second building to swap with.', 'Không có công trình thứ hai để đổi chỗ.'); }
  if (t.place === 'cannon' || t.place === 'missile') {
    const l = besideLot(p);
    if (!l) return line(p, 43) || L("Looks like there's no building!", 'Hình như ở đây không có công trình nào!');
    if (l.owner !== G.players.indexOf(p)) return line(p, 42) || L("This land isn't mine!", 'Đất này đâu phải của tớ!');
    if (l.level > 0 || l.obj) return line(p, 41) || L("There's already a building here!", 'Ở đây đã có công trình rồi!');
  }
  if (t.place === 'tunnel' && G.objects.some(o => o.kind === 'tunnel' && o.x === p.x && o.y === p.y)) return L('There is already a tunnel here!', 'Ở đây đã có đường hầm rồi!');
  if (t.target) { const cands = t.target === 'swappos' || t.target === 'friend' ? alive().filter(q => q !== p) : attackTargets(p); if (!cands.length) return L('No valid target!', 'Không có mục tiêu hợp lệ!'); }
  return '';
}
async function applyTool(p, id) {
  const t = TOOLS[id]; const me = G.players.indexOf(p);
  voice(p, `t_${String(id).padStart(3, '0')}`); await sleep(500);   // the character calls out the gadget's name (FUN_0048fd3c, voice group 2)
  const fxIds = DATA.tfx && DATA.tfx.tools[id]; const fxMax = p.ai ? 3000 : 6000;
  if (fxIds && fxIds[0] && t.place !== 'tunnel' && id !== 37 && !t.target) { focusOn(p.x, p.y); await playFx(fxIds[0], p.x, p.y, { maxMs: fxMax }); }
  // result cut-scenes the exe plays at screen centre (FUN_00480db7(obj,10,2,…)): Lucky Gun 0x3e good / 0x3d bad, Go-Anywhere Cannon 0x44 shot + 0x45 blast
  if (id === 12) { const good = rnd(1000) >= 251; p._lucky = good; await playFx(good ? 0x3e : 0x3d, p.x, p.y, { maxMs: 2000 }); }
  if (t.instant === 'teleport') {
    say(p, `${t.name}! ${p.ai ? '' : L('Click any road square.', 'Bấm vào một ô đường bất kỳ.')}`);
    const k = p.ai ? (isHard(p) ? hardTeleportCell(p) : G.board.dropList[rnd(G.board.dropList.length)].join(',')) : await pickCell([...G.board.dropCells]);
    const [x, y] = k.split(',').map(Number); if (id === 13) await playFx(0x44, p.x, p.y, { maxMs: 1000 }); sfx('teleport'); await setAnim(p, ST.vanish, true); p.x = x; p.y = y; p.run = 1; focusOn(x, y); if (id === 13) await playFx(0x45, x, y, { maxMs: 600 }); await setAnim(p, ST.appear, true); setAnim(p, idleState(p)); p.sky = false; G.lotsThisMove = new Set(); await processSquare(p, x, y);   // a fresh "move": the lot beside the landing square was skipped when the previous mover had just handled it
  } else if (t.instant === 'monthend') { say(p, S('tools', 5).split('\\N')[0] + L('! Collecting my month-end income now...', '! Nhận thu nhập cuối tháng ngay bây giờ...')); await sleep(500); await settle([p]); }   // FUN_00492dcf sets flag 0x10 → FUN_00474525 jumps to state 300 (month-end screen) for this player only (FUN_00475a8d)
  else if (t.instant === 'luckygun') { const good = p._lucky; delete p._lucky; addEffect(p, good ? { name: 'lucky', or: A.COLLECT2 | A.NOBAD, days: t.days } : { name: 'unlucky', or: A.PAY2 | A.NOGOOD, days: t.days }); say(p, L(`${t.name}: ${good ? 'LUCKY! Rent ×2 and the next bad event is blocked' : 'Bad luck... pay ×2 and no good events'} for ${t.days} days.`, `${t.name}: ${good ? 'MAY MẮN! Tiền thuê ×2 và chặn được điều xui kế tiếp' : 'Xui rồi... trả ×2 và không gặp điều may'} trong ${t.days} ngày.`)); sfx(good ? 'good' : 'bad'); }
  else if (t.instant === 'choicedice') { addEffect(p, { name: 'Choice Dice', status: 'choicedice', days: t.days }); say(p, L(`${t.name}: next move I choose the number myself!`, `${t.name}: lượt đi tới tớ tự chọn số bước!`)); }
  else if (t.instant === 'rope') { addEffect(p, { name: 'Return Rope', status: 'rope', days: t.days, x: p.x, y: p.y, dir: p.dir }); say(p, L(`${t.name} tied here: I will come back to this square after my next move.`, `Đã buộc ${t.name} ở đây: sau lượt đi tới tớ sẽ quay về ô này.`)); }
  else if (t.instant === 'crazytimer') { G.crazyDays = 5; say(p, L(`${t.name}! Everyone needs two rounds to pass one day, for 5 days.`, `${t.name}! Trong 5 ngày, mọi người phải đi hai vòng mới hết một ngày.`)); }
  else if (t.instant === 'restore') {   // [per text] lowers the building beside you by one level / removes a cannon or missile there
    const l = besideLot(p);
    if (!l || (l.level === 0 && !l.obj)) { say(p, L('Nothing to restore here.', 'Ở đây không có gì để phục hồi.')); }
    else if (l.obj) { say(p, L(`${t.name}: the ${l.obj.kind} is gone.`, `${t.name}: ${l.obj.kind === 'cannon' ? 'khẩu pháo' : 'quả tên lửa'} đã biến mất.`)); l.obj = null; }
    else { l.level--; say(p, L(`${t.name}: the building beside me drops to level ${l.level}.`, `${t.name}: công trình bên cạnh tụt xuống cấp ${l.level}.`)); }
  } else if (t.instant === 'timecloth') {   // [per text] the lot beside you becomes empty land again
    const l = besideLot(p);
    if (!l || l.owner === null) say(p, L('No building beside me.', 'Bên cạnh không có công trình nào.'));
    else { say(p, L(`${t.name}: ${name(G.players[l.owner])}'s land here is empty again!`, `${t.name}: đất của ${name(G.players[l.owner])} ở đây lại thành đất trống!`)); l.owner = null; l.level = 0; l.invested = 0; l.obj = null; }
  } else if (t.instant === 'relocate') {   // [per text] swap two buildings (owner + level)
    const a = await pickLot(p, l => l.owner === me, L(`${t.name}: click one of your buildings.`, `${t.name}: bấm vào một công trình của bạn.`));
    if (!a) { say(p, L('You own no land.', 'Bạn chưa có lô đất nào.')); }
    else { const b = await pickLot(p, l => l !== a && l.owner !== null, L('Now click the building to swap it with.', 'Giờ bấm vào công trình muốn đổi chỗ.'));
      if (b) { [a.owner, b.owner] = [b.owner, a.owner]; [a.level, b.level] = [b.level, a.level]; [a.invested, b.invested] = [b.invested, a.invested]; [a.obj, b.obj] = [b.obj, a.obj]; say(p, L(`${t.name}: buildings swapped!`, `${t.name}: đã đổi chỗ hai công trình!`)); } }
  } else if (t.place) {
    if (t.place === 'tunnel') { G.objects.push({ kind: 'tunnel', x: p.x, y: p.y, days: t.days, by: me, dir: p.dir & 3 }); await playFx(0x15 + (p.dir & 3), p.x, p.y, { maxMs: 2000 }); say(p, L(`${t.name} placed here: whoever passes through shrinks (or grows back).`, `Đã đặt ${t.name} ở đây: ai đi qua sẽ bị thu nhỏ (hoặc lớn trở lại).`)); }
    else { const l = besideLot(p); l.obj = { kind: t.place, by: me }; say(p, L(`${t.name} placed on my land!`, `Đã đặt ${t.name} trên đất của tớ!`)); }   // checked by canUseTool()
  } else if (t.target) {
    let cands = t.target === 'swappos' || t.target === 'friend' ? alive().filter(q => q !== p) : attackTargets(p);
    if (!cands.length) { say(p, L('No valid target!', 'Không có mục tiêu hợp lệ!')); await sleep(500); return; }
    const ti = p.ai ? Math.max(0, cands.indexOf(p.aiTarget)) : await ask(p, L(`${t.name}: choose a target.`, `${t.name}: chọn mục tiêu.`), cands.map(q => ({ label: name(q) })));
    let q = cands[ti];
    const voo = q.effects.find(e => e.status === 'voodoo');   // Voodoo Camera: the attack lands on whoever was photographed
    if (voo && t.target !== 'friend' && t.target !== 'swappos') { const v = G.players[voo.who]; const holder = q; if (v && !v.out && v !== p) { say(q, L(`Voodoo Camera! The attack goes to ${name(v)} instead!`, `Máy ảnh yểm bùa! Đòn tấn công chuyển sang ${name(v)}!`)); await sleep(700); q = v; } holder.effects = holder.effects.filter(e => e !== voo); }   // one use: taken off the one who held it
    // the gadget's animation plays over the TARGET (the exe shows these as centre-screen cut-scenes: Cold Phone 0x23, Air Gun 0x59 hit / 0x58 miss,
    // Sleepiness Gun 0x51 sleep / 0x50 wake, Situation Swap 0x21 on both); the camera moves to the target first
    const hitRoll = t.hit !== undefined ? (CHAR_INFO[p.char].airGunAlwaysHits || Math.random() < t.hit) : true; p._hit = hitRoll;
    focusOn(q.x, q.y); say(p, `${t.name} → ${name(q)}!`);
    const fxAtTarget = id === 36 ? (hitRoll ? 0x59 : 0x58) : id === 26 ? 0x51 : id === 4 ? 0x23 : id === 33 ? 0x21 : (fxIds && fxIds[0]) || 0;
    if (fxAtTarget) await playFx(fxAtTarget, q.x, q.y, { maxMs: fxMax });
    if (t.target === 'shrink') { q.shrunk = true; addEffect(q, { name: 'shrunk', status: 'shrink', days: t.days, abil: ~(A.TOOLS | A.SHOP | A.MINIGAME) }); say(q, line(q, 119) || L('Shrunk!', 'Bị thu nhỏ rồi!')); }
    else if (t.target === 'sleep' || t.target === 'sleepswap') {
      if (!hitRoll) { say(p, L(`${t.name}... missed!`, `${t.name}... trượt rồi!`)); await sleep(600); return; }
      if (t.target === 'sleepswap') { const z = G.players.find(r => !r.out && r.sleeping && r !== q); if (z) { z.sleeping = 0; z.effects = z.effects.filter(e => e.status !== 'sleep'); setAnim(z, idleState(z)); say(z, L(`${t.name} sucks the sleep out of ${name(z)}...`, `${t.name} hút cơn buồn ngủ ra khỏi ${name(z)}...`)); await sleep(600); } }
      q.sleeping = 1; addEffect(q, { name: 'sleeping', status: 'sleep', days: t.days }); setAnim(q, ST.sleep); say(q, line(q, 118) || 'zzz'); }
    else if (t.target === 'voodoo') { addEffect(p, { name: 'voodoo', status: 'voodoo', who: G.players.indexOf(q), days: t.days }); say(p, L(`${t.name}: photographed ${name(q)}. The next attack on me hits them.`, `${t.name}: đã chụp ${name(q)}. Đòn tấn công kế tiếp vào tớ sẽ trúng người đó.`)); }
    else if (t.target === 'raccoon') { addEffect(q, { name: 'raccoon suit', status: 'raccoon', who: me, days: t.days }); say(q, L(`${name(q)} sees ${name(p)} everywhere and pays rent to them!`, `${name(q)} nhìn đâu cũng thấy ${name(p)} nên trả tiền thuê cho người đó!`)); }
    else if (t.target === 'diamond') { addEffect(p, { name: 'diamond → ' + name(q), status: 'diamond', who: G.players.indexOf(q), days: t.days }); say(p, L(`${t.name} given to ${name(q)}: my bad events go to them.`, `Đã tặng ${t.name} cho ${name(q)}: điều xui của tớ chuyển sang người đó.`)); }
    else if (t.target === 'amnesia') { addEffect(q, { name: 'amnesia', abil: ~A.COLLECT, days: t.days }); say(q, L(`${name(q)} forgets to collect rent...`, `${name(q)} quên thu tiền thuê...`)); }
    else if (t.target === 'friend') { addEffect(p, { name: 'friend: ' + name(q), status: 'friend', who: G.players.indexOf(q), days: t.days }); say(p, L(`${name(q)} is my friend now and cannot attack me.`, `${name(q)} giờ là bạn của tớ và không thể tấn công tớ.`)); }
    else if (t.target === 'grudge') { addEffect(q, { name: 'grudge ghost', status: 'grudge', or: A.NOGOOD | A.PAY2, days: t.days }); say(q, L(`A grudge ghost follows ${name(q)}: only bad luck ahead...`, `Một hồn ma oán hận bám theo ${name(q)}: phía trước chỉ toàn xui xẻo...`)); }
    else if (t.target === 'swappos') { [p.x, q.x] = [q.x, p.x]; [p.y, q.y] = [q.y, p.y]; [p.dir, q.dir] = [q.dir, p.dir]; [p.sky, q.sky] = [!!q.sky, !!p.sky];   /* "on the sky road" goes with the place */ p.run = q.run = 1; setAnim(p, idleState(p)); setAnim(q, idleState(q)); focusOn(p.x, p.y); sfx('teleport'); say(p, L(`${t.name}: swapped places with ${name(q)}!`, `${t.name}: đã đổi chỗ với ${name(q)}!`)); }
    else if (t.target === 'swapall') {
      for (const k of ['money', 'deposit', 'accrued', 'tools']) [p[k], q[k]] = [q[k], p[k]];
      const qi = G.players.indexOf(q); for (const l of G.board.lots) { if (l.owner === me) l.owner = qi; else if (l.owner === qi) l.owner = me; }
      say(p, L(`${t.name}: swapped everything with ${name(q)}!`, `${t.name}: đã hoán đổi mọi thứ với ${name(q)}!`));
    }
  } else { addEffect(p, { name: t.name, days: t.days, abil: t.abil ?? 0xffffffff, or: t.or || 0, status: t.status, clones: t.clones }); say(p, line(p, t.line) || L(`${t.name} activated${t.days < 99 ? ` for ${t.days} days` : ''}!`, `Đã kích hoạt ${t.name}${t.days < 99 ? ` trong ${t.days} ngày` : ''}!`)); }
  await sleep(700); updateHUD();
}
// ----- AI (decompiled from the per-character tables FUN_00446c4a… and the state handlers)
// land score (FUN_0044b4e8 / FUN_0044ba36): -20 + w[0] if price<26, w[1] if price<51, + w[2] if price>49, + w[3] if cash<800; >0 yes, 0 coin flip, <0 no
function aiLandScore(p, lot) {
  const w = DATA.ai.chars[p.char].w; const price = basePrice(lot); let sc = -20;
  if (price < 26) sc += w[0]; else if (price < 51) sc += w[1];
  if (price > 49) sc += w[2];
  if (p.money < 800) sc += w[3];
  if (sc === 0) sc = rnd(2) ? 1 : -1;
  if (sc > 0 && p.money < price) sc = -1;
  return sc;
}
function aiUpgrade(p, lot, canUp) { // 0 upgrade, 1 sell, 2 keep. Not sell-only → always upgrade; sell-only → sell when cash < w[4] or mine < w[5], unless fewer than w[6] lots
  if (canUp) return 0;
  const w = DATA.ai.chars[p.char].w;
  let r = 2;
  if (p.money < w[4] || p.deposit < w[5]) r = 1;
  if (lotsOf(p).length < w[6]) r = 2;
  return r;
}
// tool use (FUN_00446f89): look 8 squares ahead, pick a tool category by the character's odds, score the tools held
async function aiTools(p) {
  if (!has(p, A.TOOLS)) return;
  if (isHard(p)) return hardTools(p);
  const ai = DATA.ai.chars[p.char]; const w = ai.w; const me = G.players.indexOf(p);
  const roll = rnd(100); let cat = 0, acc = 0;
  for (let i = 1; i <= 3; i++) { if (roll >= acc && roll < acc + ai.b5[i]) cat = i; acc += ai.b5[i]; }
  if (cat === 0) cat = 3; else if (lotsOf(p).length < 10 && rnd(2) === 0) cat = 0;
  if (cat === 0) { p.aiw = p.aiw.map(x => x + 1); return; }
  // look-ahead along the facing direction
  let x = p.x, y = p.y, total = 0, free = 0, own = 0, others = 0, aheadLot = null;
  for (let i = 0; i < 8; i++) {
    x += DIRS[p.dir][0]; y += DIRS[p.dir][1]; if (!G.board.isRoad(x, y)) break;
    const b = G.board.beside[x + ',' + y]; if (!b || !b.lot) continue;
    total++; if (b.lot.owner === null) free++; else if (b.lot.owner === me) own++; else others++;
    if (i === 0) aheadLot = b.lot;
  }
  const pct = { free, own, others }; const pc = k => total ? pct[k] * 100 / total : 0;
  const byWorth = alive().slice().sort((a, b) => worth(b) - worth(a)); const myRank = byWorth.indexOf(p);
  const richOthers = byWorth.filter(q => q !== p);
  const ax = p.x + DIRS[p.dir][0], ay = p.y + DIRS[p.dir][1];
  const order = Object.keys(TOOLS).map(Number).sort((a, b) => (p.aiw[b] || 0) - (p.aiw[a] || 0));
  let used = false;
  for (const c of (cat === 3 ? [3] : [cat, 3])) {
    for (const id of order) {
      if (!(p.tools[id] > 0) || !((DATA.ai.cat[id] ?? 3) === c || DATA.ai.cat[id] === 2)) continue;
      let score = -10, target = null, ok = true;
      if (id === 42 && pc('free') > 0 && p.money > 300) score = 10;   // remake gadgets: Choice Dice when free land lies ahead
      if (id === 43 && pc('own') >= 50) score = 10;                   // Return Rope when the road ahead is mostly my own street
      for (const r of (DATA.ai.rules[id] || [])) {
        if (r[0] === 'pct' && pc(r[1]) >= w[r[2]]) score = 10;
        else if (r[0] === 'moneyLT' && p.money < w[r[1]]) score = 10;
        else if (r[0] === 'moneyGT' && p.money > w[r[1]]) score = 10;
        else if (r[0] === 'rankGE' && myRank >= w[r[1]] - 1) score = 10;
        else if (r[0] === 'rankLE' && myRank < w[r[1]] - 1) score = 10;
        else if (r[0] === 'bonusPay2' && has(p, A.PAY2)) score += w[r[1]];
        else if (r[0] === 'bonusCrazy' && G.crazyDays) score += w[r[1]];
        else if (r[0] === 'needPayRent' && !has(p, A.PAYRENT)) ok = false;
        else if (r[0] === 'canPlaceAhead' && !(G.board.isRoad(ax, ay) && !G.objects.some(o => o.x === ax && o.y === ay))) ok = false;
        else if (r[0] === 'targetRaccoon') { const t = alive().find(q => q !== p && q.effects.some(e => e.status === 'raccoon')); if (t) { target = t; score = 10; } }
        else if (r[0] === 'targetSel') { const sel = w[r[1]]; const pool = sel === 1 ? richOthers.slice(0, 2) : sel === 2 ? richOthers.slice(-2) : richOthers; if (pool.length) { target = pool[0]; score = 10; } }
        else if (r[0] === 'lotAheadLevel') { const hl = besideLot(p); if (hl && hl.owner !== null && hl.owner !== me && hl.level > 0) { const k = r[1][hl.level]; if (k !== undefined) score = w[k] - 10; } }   // the lot the gadget will really hit (it used to score the lot one square ahead and then hit its own building)
      }
      if (!ok || score <= 0 || canUseTool(p, id)) continue;
      p.tools[id]--; p.aiw[id] = (p.aiw[id] || 0) - 16; say(p, L(`Uses ${TOOLS[id].name}!`, `Dùng ${TOOLS[id].name}!`)); await sleep(500);
      p.aiTarget = target; await applyTool(p, id); p.aiTarget = null; used = true; break;
    }
    if (used) break;
  }
  p.aiw = p.aiw.map(x => x + 1);
  return used;
}
// ----- Hard AI (a remake addition, not in the exe): the same per-character flavour, but decisions based on expected rent, traffic,
// clusters, cash reserve and the opponents' standing instead of the alpha's fixed thresholds and dice rolls
const HARD_PERSONA = { doraemon: { aggr: 0.5, risk: 0.5 }, nobita: { aggr: 0.45, risk: 0.7 }, dorami: { aggr: 0.3, risk: 0.25 }, shizuka: { aggr: 0.2, risk: 0.4 },
  gian: { aggr: 0.95, risk: 0.8 }, suneo: { aggr: 0.75, risk: 0.6 }, yellowdora: { aggr: 0.6, risk: 0.5 } };
function isHard(p) { return !!p.ai && p.aiLevel === 'hard'; }
function persona(p) { return HARD_PERSONA[p.char] || { aggr: 0.5, risk: 0.5 }; }
function daysLeft() { return Math.max(1, Math.round((G.endDate - G.date) / 86400000)); }
function lotTraffic(lot) { let n = 0; for (const [dx, dy] of DIRS) if (G.board.isRoad(lot.x + dx, lot.y + dy)) n++; return n / G.board.roadList.length; }
function myNeighbours(p, lot) { const me = G.players.indexOf(p); return DIRS.map(([dx, dy]) => G.board.lotAt[(lot.x + dx) + ',' + (lot.y + dy)]).filter(n => n && n.owner === me); }
function rentIfOwned(p, lot, level) {   // rent an opponent would pay beside `lot` if I owned it at `level`, with the cluster bonus of my adjacent lots
  const base = basePrice(lot) * RULES.rentFactor[level]; const nb = myNeighbours(p, lot); if (!nb.length) return F(base);
  const c = cluster(nb[0]); return F((c.length + 1) * (c.reduce((s, l) => s + basePrice(l) * RULES.rentFactor[l.level], 0) + base));
}
function reserveCash(p) {   // cash to keep on hand: the biggest rent I could meet, scaled by how much risk the character takes
  const me = G.players.indexOf(p); const rents = G.board.lots.filter(l => l.owner !== null && l.owner !== me && !G.players[l.owner].out).map(rentOf);
  const top = rents.length ? Math.max(...rents) : 0; return F((120 * G.inflation + top * 1.3) * (1.5 - persona(p).risk * 0.9));
}
function expectedIncome(p, lot, level) { const opp = alive().filter(q => q !== p).length; return lotTraffic(lot) * 3.5 * opp * daysLeft() * rentIfOwned(p, lot, level); }
function hardBuy(p, lot) {
  const price = basePrice(lot); if (p.money - price < reserveCash(p) * 0.5) return false;
  const dl = daysLeft(); const nb = myNeighbours(p, lot).length;
  const value = expectedIncome(p, lot, 0) + price * (dl > 15 ? 0.35 : 0) + nb * price * 0.4;   // land keeps its value (worth counts it) and rises with inflation; clusters multiply rent
  return value > price * (dl < 8 ? 0.8 : 0.3);
}
function hardUpgrade(p, lot, canUp) {   // 0 upgrade, 1 sell, 2 keep
  if (!canUp) return (p.money < 0 && lotsOf(p).length > 1 && lot.level === 0) ? 1 : 2;   // in debt: shed an empty lot rather than go bankrupt
  const cost = upgradeCost(lot); if (p.money - cost < reserveCash(p)) return 2;
  const gain = expectedIncome(p, lot, lot.level + 1) - expectedIncome(p, lot, lot.level);
  const bestTraffic = Math.max(...lotsOf(p).map(lotTraffic)); const good = lotTraffic(lot) >= bestTraffic * 0.75 || myNeighbours(p, lot).length;
  return (gain > cost * 0.25 && good) || (daysLeft() > 25 && good && p.money - cost > reserveCash(p) * 2) ? 0 : 2;
}
function hardCashTarget(p) {   // keep the reserve plus the price of the cheapest free lot ahead; the rest earns interest in the mine
  const ahead = aheadLots(p, 10).filter(a => a.lot && a.lot.owner === null); const want = ahead.length ? Math.min(...ahead.map(a => basePrice(a.lot))) : 0;
  return reserveCash(p) + want;
}
function aheadLots(p, n) {   // lots beside the next n squares in my facing direction (what the alpha AI also looks at)
  const out = []; let x = p.x, y = p.y, d = p.dir;
  for (let i = 1; i <= n; i++) {
    let nx = x + DIRS[d][0], ny = y + DIRS[d][1];
    if (!G.board.isRoad(nx, ny)) { const ex = [0, 1, 2, 3].filter(k => k !== OPP[d] && G.board.isRoad(x + DIRS[k][0], y + DIRS[k][1])); if (!ex.length) break; d = ex[0]; nx = x + DIRS[d][0]; ny = y + DIRS[d][1]; }
    x = nx; y = ny; const b = G.board.beside[x + ',' + y]; if (b && b.lot) out.push({ lot: b.lot, dist: i }); if (b && b.kind) out.push({ kind: b.kind, dist: i });
  }
  return out;
}
function richest(p) { const r = alive().filter(q => q !== p).sort((a, b) => worth(b) - worth(a)); return r[0] || null; }
function hardShopOrder(p) {   // what to buy, by need: pressure from enemy lots → escapes; behind → attacks; leading → protection; always a few economy tools
  const me = G.players.indexOf(p); const rank = alive().sort((a, b) => worth(b) - worth(a)).indexOf(p); const { aggr } = persona(p);
  const enemyAhead = aheadLots(p, 10).filter(a => a.lot && a.lot.owner !== null && a.lot.owner !== me).length;
  const want = [];
  if (enemyAhead >= 2) want.push(9, 18, 38, 11, 29, 1);
  if (rank > 0 || aggr > 0.6) want.push(4, 26, 15, 35, 17, 39, 36, 25);
  if (rank === 0) want.push(19, 27, 10, 23, 7);
  want.push(28, 12, 20, 31, 2, 41, 40, 13, 37, 42, 43);   // + remake gadgets (Choice Dice, Return Rope)
  if (worth(richest(p) || p) > worth(p) * 1.6) want.unshift(33);
  const items = shopItems(p); return [...new Set(want)].filter(id => items.includes(id));
}
function hardTeleportCell(p) {   // Go-Anywhere Cannon / Anywhere Door: a square beside the best affordable free lot, else beside a jackpot
  const me = G.players.indexOf(p); let best = null, bs = -1;
  for (const [x, y] of G.board.mainList) {
    const b = G.board.beside[x + ',' + y]; if (!b) continue; let sc = 0;
    if (b.lot && b.lot.owner === null && basePrice(b.lot) < p.money - reserveCash(p) * 0.5) sc = expectedIncome(p, b.lot, 0) / basePrice(b.lot) + myNeighbours(p, b.lot).length;
    else if (b.kind === 'jackpot') sc = 0.5; else if (b.kind === 'rentpot' && G.rentPot > 0) sc = 0.4; else if (b.kind === 'finepot' && G.finePot > 0) sc = 0.4;
    if (b.lot && b.lot.owner !== null && b.lot.owner !== me) sc -= 1; if (G.board.inUnlucky(x, y)) sc -= 5;
    if (sc > bs) { bs = sc; best = [x, y]; }
  }
  return (best || G.board.mainList[rnd(G.board.mainList.length)]).join(',');
}
async function hardTools(p) {   // pick the single most useful gadget this turn, or none
  const me = G.players.indexOf(p); const { aggr } = persona(p); const rich = richest(p); if (!rich) return false;
  const ahead = aheadLots(p, 8); const enemy = ahead.filter(a => a.lot && a.lot.owner !== null && a.lot.owner !== me);
  const danger = enemy.reduce((s, a) => s + rentOf(a.lot), 0); const sageAhead = ahead.some(a => a.kind === 'sage'); const fineAhead = ahead.some(a => a.kind === 'fine');
  const rank = alive().sort((a, b) => worth(b) - worth(a)).indexOf(p); const lead = worth(rich) / Math.max(1, worth(p));
  const attackers = attackTargets(p); const target = attackers.includes(rich) ? rich : attackers[0] || null;
  const beside = besideLot(p); const cand = [];
  const add = (id, score, tgt) => { if (p.tools[id] > 0 && score > 0 && !canUseTool(p, id)) cand.push({ id, score, tgt }); };
  const free = () => Math.max(0, p.money - reserveCash(p));
  // escapes: enemy rent ahead
  if (danger > reserveCash(p) * 0.4) { add(9, 3 + danger / 200); add(18, 2 + danger / 300); add(11, 1.5 + danger / 300); add(29, 1.5 + danger / 300); add(1, 1 + danger / 300); add(10, 1.5 + danger / 300); add(38, (free() < 200 ? 2 : 0.5) + danger / 400); add(8, 1 + danger / 400); }
  if (beside && beside.owner !== null && beside.owner !== me && beside.level >= 1) add(2, 2 + beside.level);   // Time Cloth: wipe the building beside me
  if (beside && beside.owner !== null && beside.owner !== me && beside.level >= 2) add(0, 1 + beside.level);
  // attacks on the leader (or the only attackable one)
  if (target) {
    const base = (lead > 1.2 ? 2 : 1) * (0.5 + aggr);
    if (!target.sleeping) { add(4, base + 1.5, target); add(26, base + 1.2, target); add(36, base * (CHAR_INFO[p.char].airGunAlwaysHits ? 1.5 : 0.4), target); }
    add(15, base + 1, target); add(35, base + 0.8, target); add(17, base + 0.5, target); add(39, base + 0.7, target); add(25, base + (lotsOf(target).length > 3 ? 1 : 0), target);
    if (lead > 1.6) add(33, 4 + lead, target);   // Situation Swap: trade places with someone much richer
    if (rank === 0) { add(27, 1.5 + aggr, rich); add(19, 1.2); add(7, 1, rich); }
  }
  // luck management
  if (sageAhead) { add(28, 2.2); add(22, hasStatus(p, 'grudge') ? 2.5 : 0.8); }
  if (fineAhead) { add(20, 1.2); add(31, 1.2); }
  if (free() > 1500 && rank > 0) add(12, 1.1);
  if (beside && beside.owner === me && beside.level === 0) { add(41, 1.5 + aggr, null); add(40, 1.5 + aggr, null); }
  const useful = ahead.some(a => a.lot && a.lot.owner === null && basePrice(a.lot) < free()); if (!useful && free() > 300) { add(13, 1.3); add(37, 1.3); }
  if (useful && !hasStatus(p, 'choicedice')) add(42, 1.6);   // remake gadgets: Choice Dice when free land is within reach, Return Rope on my own street
  if (!hasStatus(p, 'rope') && ahead.filter(a => a.lot && a.lot.owner === me).length >= 3) add(43, 1.4);
  if (!cand.length) return false;
  cand.sort((a, b) => b.score - a.score); const pick = cand[0]; if (pick.score < 1.2) return false;
  p.tools[pick.id]--; say(p, L(`Uses ${TOOLS[pick.id].name}!`, `Dùng ${TOOLS[pick.id].name}!`)); await sleep(500);
  p.aiTarget = pick.tgt; await applyTool(p, pick.id); p.aiTarget = null; return true;
}
// ----- mini-games (exe state 0x14, FUN_00445ca5): one of the 8 games, never the same one twice until all 8 were played;
// everyone alive, awake and allowed (ability 0x100) joins; the prizes go straight into the players' money
async function miniGame(p) {
  if (G.mgMask === undefined || G.mgMask === 0xff) G.mgMask = 0;
  let id; do { id = rnd(8); } while (G.mgMask & (1 << id)); G.mgMask |= 1 << id;
  const who = G.players.map(q => (!q.out && !q.sleeping && has(q, A.MINIGAME)) ? { slot: CHAR_INFO[q.char].slot, ai: q.ai, hard: isHard(q), name: name(q) } : null);
  say(p, line(p, 16) || L("Let's all play together!", 'Mọi người cùng chơi nào!')); await sleep(600);
  setActions([]); say(null, L(`Mini-game: ${MG.NAMES[id]}`, `Trò chơi nhỏ: ${MG.NAMES[id]}`));
  const res = await MG.run(id, who, { auto: !!G.autoMiniGame });
  let best = -1, bi = -1;
  G.players.forEach((q, i) => { if (!who[i]) return; q.money += res.prize[i]; G.log.push(L(`${name(q)} wins ${res.prize[i]} dorayaki in ${res.name}`, `${name(q)} thắng ${res.prize[i]} bánh rán trong ${res.name}`)); if (res.prize[i] > best) { best = res.prize[i]; bi = i; } });
  if (bi >= 0) { const w = G.players[bi]; say(w, (line(w, 17) || L('Victory!', 'Chiến thắng!')) + L(` (+${best} dorayaki in ${res.name})`, ` (+${best} bánh rán trong ${res.name})`)); if (w === p) sfx('good'); }
  boardMusic(); updateHUD(); await sleep(900);
}
async function showLog() { await modal(`<h2>${L('Log', 'Nhật ký')}</h2><div class="log">${G.log.slice().reverse().map(l => `<div>${l}</div>`).join('')}</div>`, [{ label: L('Close', 'Đóng') }]); }

// ----- calendar (FUN_00474525): one round of turns per day, real month lengths; new month → inflation up + settlement
async function dayEnd() {
  for (const p of alive()) p.accrued += p.deposit * G.mineRate / 365;      // FUN_00438332
  if (G.shopDiscountDays) G.shopDiscountDays--;
  if (G.crazyDays) G.crazyDays--;
  G.objects = G.objects.filter(o => { if (o.days !== undefined) o.days--; return o.days === undefined || o.days > 0; });
  // a tunnel's shrink lasts as long as the tunnel: once it has expired its victims grow back (outside the Unlucky Zone / Shrink Flashlight)
  for (const p of alive()) if (p.tunnelShrunk && !G.objects.some(o => o.kind === 'tunnel' && o.x + ',' + o.y === p.tunnelShrunk)) {
    p.tunnelShrunk = false;
    if (p.shrunk && !G.board.inUnlucky(p.x, p.y) && !hasStatus(p, 'shrink')) { p.shrunk = false; setAnim(p, p.sleeping ? ST.sleep : idleState(p)); }
  }
  if (G.mineClosedDays) G.mineClosedDays--;
  const prevMonth = G.date.getMonth(); const ended = new Date(G.date);
  G.date = new Date(G.date); G.date.setDate(G.date.getDate() + 1); G.dayIndex++;
  if (G.cheatMoney || G.cheatTools) { const h = G.players.find(q => !q.ai && !q.out) || G.players[0]; if (G.cheatMoney) h.money += 1000; if (G.cheatTools) for (const i of Object.keys(TOOLS)) h.tools[i] = (h.tools[i] || 0) + 1; G.cheatMoney = G.cheatTools = false; }
  await debtCheck();
  if (G.date.getMonth() !== prevMonth) {
    G.inflation += (rnd(20) + 40) / 100;
    boardMusic();
    say(null, L(`A new month! Prices rise: inflation is now ×${G.inflation.toFixed(2)}.`, `Sang tháng mới! Giá cả tăng: lạm phát hiện là ×${G.inflation.toFixed(2)}.`)); await sleep(900);
    await settle(alive(), ended);
  }
  snapshot(); updateHUD();
}
async function settle(players, when = G.date) {   // when: a day of the month being settled (dayEnd passes the month that just ended) // FUN_004832a8 month-end income
  const rows = [];
  for (const p of players) {
    const income = F(lotsOf(p).reduce((s, l) => s + basePrice(l) * RULES.incomeFactor[l.level], 0));
    const walk = p.steps * RULES.stepBonus; p.steps = 0;
    p.money += income + walk; rows.push({ p, income, walk });
  }
  music(9);
  const ranked = G.players.map((p, i) => ({ p, i, worth: worth(p) })).sort((a, b) => b.worth - a.worth);
  await modal(`<h2>${L('Month end', 'Cuối tháng')} — ${fmtMonth(when)}</h2><table class="rank"><tr><th>${L('Player', 'Người chơi')}</th><th>${L('Land income', 'Thu nhập từ đất')}</th><th>${L('Walking bonus', 'Thưởng số bước')}</th><th>${L('Mine', 'Mỏ')}</th><th>${L('Net worth', 'Tổng tài sản')}</th></tr>` +
    rows.map(r => `<tr><td style="color:${COLOR_HEX[COLORS[r.p.color]]}">${name(r.p)}</td><td>+${r.income}</td><td>+${r.walk}</td><td>${F(r.p.deposit + r.p.accrued)}</td><td>${worth(r.p)}</td></tr>`).join('') + `</table><p>${L('Ranking', 'Xếp hạng')}: ${ranked.map((r, k) => `${k + 1}. ${name(r.p)}`).join(' · ')}</p>`, [{ label: L('Continue', 'Tiếp tục') }]);
  for (const r of rows) { say(r.p, line(r.p, 55)); await sleep(400); }
  boardMusic(); updateHUD();
}
// autosave snapshots (the original keeps 6 rotating autosaves; "Time Machine out of control" reloads one)
function snapshotData() {
  return JSON.stringify({ players: G.players, lots: G.board.lots.map(l => [l.owner, l.level, l.invested, l.obj || null]), objects: G.objects, crazyDays: G.crazyDays, date: G.date.getTime(), dayIndex: G.dayIndex, inflation: G.inflation, mineRate: G.mineRate, jackpot: G.jackpot, finePot: G.finePot, rentPot: G.rentPot, shopDiscountDays: G.shopDiscountDays, mineClosedDays: G.mineClosedDays });
}
function snapshot() {
  G.saves.push(snapshotData()); if (G.saves.length > RULES.autosaves) G.saves.shift();
  saveSlot(5);   // Auto slot (exe: Save005.dat rewritten at every new day)
}
function restoreSnapshot(s) { applySnapshot(JSON.parse(s)); G.timeMachine = true; log(L(`Time Machine: back to ${G.date.toDateString()}`, `Cỗ máy thời gian: quay về ${fmtDate(G.date)}`)); updateHUD(); }
// ---- import of an ORIGINAL save (Save000–005.dat / Database000X.dat, writer FUN_0048bccf, reader FUN_0048c440):
// 0x50-byte header: 'L', "Doraemon save data", u32 version 0x102, date {month, day, year, weekday, dayIndex} (DAT_004cc7a0), u32 map id (DAT_004cda20),
// 4 × u32 character id; then the body XOR-ed byte-by-byte with its index: u32 total, then 10 blocks of (u32 len, bytes) built by FUN_00406880:
// block 0 globals (0x98: dates, map, rounds/day, crazy-timer days, inflation, mine rate, game length, flags, rent pot, fine pot, jackpot, shop
// discount %, discount days, mine-closed days, 4 + 4 stats, current player, turn counter), blocks 1–4 players (FUN_0044fec0 / FUN_00450449:
// +4 char, +0x10 facing, +0x18 colour, +0x24 money, +0x28 deposit, +0x2c interest, +0x34 x/y floats, +0x3c 42 gadget counts, +0xe4 asleep, +0x114
// abilities, +0x118 flags, +0x124/+0x128/+0x12c counts of gadget effects (0x144 each) / Sage effects (0x110 each) / lots (0x118 each: x, y, ?, type
// 1 building 2 missile 3 cannon, level, orientation) from +0x13f0), block 5 map objects (tunnels/doors). Active effects are not carried over.
function parseOriginalSave(buf) {
  const b = new Uint8Array(buf), dv = new DataView(buf); const txt = String.fromCharCode(...b.slice(4, 22));
  if (txt !== 'Doraemon save data') throw new Error('Not an original Doraemon save');
  const ver = dv.getUint32(0x24, true); if (ver !== 0x102) throw new Error('Incorrect save ver. (' + ver.toString(16) + ')');
  const date = [0, 1, 2, 3, 4].map(i => dv.getInt32(0x28 + i * 4, true)); const mapId = dv.getUint32(0x3c, true);
  const body = b.slice(0x50).map((v, i) => v ^ (i & 0xff)); const bd = new DataView(body.buffer);
  let pos = 4; const blocks = []; for (let k = 0; k < 10 && pos + 4 <= body.length; k++) { const len = bd.getUint32(pos, true); blocks.push(body.slice(pos, pos + 4 + len)); pos += 4 + len; }
  const g = new DataView(blocks[0].buffer, blocks[0].byteOffset); const gi = o => g.getInt32(o, true), gf = o => g.getFloat32(o, true);
  const SLOT2CHAR = ['doraemon', 'nobita', 'dorami', 'shizuka', 'suneo', 'gian', 'yellowdora'];
  const players = []; const lotsIn = [];
  for (let i = 1; i <= 4; i++) {
    const v = new DataView(blocks[i].buffer, blocks[i].byteOffset); const vi = o => v.getInt32(o, true), vf = o => v.getFloat32(o, true);
    const tools = {}; for (let t = 0; t < 42; t++) { const n = vi(0x3c + t * 4); if (n > 0) tools[t] = n; }
    players.push({ char: SLOT2CHAR[vi(4)] || 'doraemon', color: i - 1, dir: vi(0x10) & 3, money: Math.round(vf(0x24)), deposit: Math.round(vf(0x28)), accrued: Math.round(vf(0x2c)), x: Math.round(vf(0x34)), y: Math.round(vf(0x38)), tools, sleeping: vi(0xe4) ? 1 : 0, abil: vi(0x114) >>> 0, flags: vi(0x118) >>> 0 });
    const nLots = vi(0x12c); let q = 0x13f0;
    for (let k = 0; k < nLots && q + 0x118 <= blocks[i].length; k++, q += 0x118) lotsIn.push({ owner: i - 1, x: vi(q), y: vi(q + 4), type: vi(q + 0xc), level: vi(q + 0x10), orient: vi(q + 0x14) });
  }
  return { date: { month: date[0], day: date[1], year: date[2], dayIndex: date[4] }, mapId, roundsPerDay: gi(0x34), crazyDays: gi(0x3c), inflation: gf(0x40), mineRate: gf(0x44), years: gi(0x4c), flags: gi(0x54),
    rentPot: gf(0x5c), finePot: gf(0x60), jackpot: gi(0x64), shopDiscount: gi(0x68), shopDiscountDays: gi(0x6c), mineClosedDays: gi(0x70), turn: gi(0x94), players, lots: lotsIn };
}
// turn a parsed original save into a remake save-slot record (same shape as saveData()); the board is needed for lot ids
async function convertOriginalSave(o) {
  const map = await fetch(`data/map${o.mapId}.json`, { cache: 'no-cache' }).then(r => r.json()); const lotIdx = {}; map.lots.forEach((l, i) => lotIdx[l.x + ',' + l.y] = i);
  const lots = map.lots.map(() => [null, 0, 0, null]);
  for (const l of o.lots) { const i = lotIdx[l.x + ',' + l.y]; if (i === undefined) continue; const price = F(map.lots[i].price * o.inflation);
    lots[i] = [l.owner, l.type === 1 ? l.level : 0, F(price * RULES.levelFactor[l.type === 1 ? l.level : 0]), l.type === 2 ? { kind: 'missile', by: l.owner } : l.type === 3 ? { kind: 'cannon', by: l.owner } : null]; }
  const date = new Date(o.date.year, o.date.month - 1, o.date.day); const start = new Date(date); start.setDate(start.getDate() - o.date.dayIndex); const end = new Date(start); end.setFullYear(end.getFullYear() + Math.max(1, o.years || 1));
  const players = o.players.map((p, i) => ({ char: p.char, color: i, ai: i > 0, aiLevel: i > 0 ? 'normal' : undefined, x: p.x, y: p.y, dir: p.dir, run: 1, anim: null, money: p.money, deposit: p.deposit, accrued: p.accrued, steps: 0, tools: p.tools, effects: [],
    shrunk: !!(p.flags & 0x400), sleeping: p.sleeping, out: false, shopVisited: false, luckyGun: 0, aiw: (DATA.ai.chars[p.char] || DATA.ai.chars.doraemon).tools.slice() }));
  const snap = JSON.stringify({ players, lots, objects: [], crazyDays: o.crazyDays, date: date.getTime(), dayIndex: o.date.dayIndex, inflation: o.inflation || 1, mineRate: o.mineRate || RULES.mineRate, jackpot: o.jackpot, finePot: o.finePot, rentPot: o.rentPot, shopDiscountDays: o.shopDiscountDays, mineClosedDays: o.mineClosedDays });
  return JSON.stringify({ ver: VERSION, saved: Date.now(), imported: 'original', mapId: o.mapId, months: Math.max(1, o.years || 1) * 12, cheatSteer: false, trackMode: true, turn: Math.max(0, Math.min(3, o.turn)), rounds: 0, endDate: end.getTime(), mgMask: 0,
    log: [L('Imported from an original Doraemon save (', 'Đã nhập từ file lưu Doraemon gốc (') + fmtDate(date) + ').'], snap, chars: players.map(p => p.char), date: date.getTime(), dayIndex: o.date.dayIndex });
}
// "Import file": a remake .json save or an original Save00N.dat; lands in Slot 5. Returns a message for the player.
async function importSaveFile() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,.dat,.DAT'; const file = await new Promise(res => { inp.onchange = () => res(inp.files[0] || null); inp.oncancel = () => res(null); inp.click(); });
  if (!file) return '';
  try {
    if (/\.dat$/i.test(file.name)) { const o = parseOriginalSave(await file.arrayBuffer()); const rec = await convertOriginalSave(o); localStorage.setItem(SAVE_KEY(4), rec); return L(`Original save imported into Slot 5 (${o.players.map(q => CHAR_INFO[q.char].name).join(', ')}, board ${o.mapId}, day ${o.date.dayIndex + 1}). Active gadget effects are not carried over.`, `Đã nhập file lưu gốc vào Ô 5 (${o.players.map(q => CHAR_INFO[q.char].name).join(', ')}, bàn ${o.mapId}, ngày ${o.date.dayIndex + 1}). Hiệu ứng bảo bối đang có không được giữ lại.`); }
    const txt = await file.text(); const d = JSON.parse(txt); if (d.snap && d.chars) { localStorage.setItem(SAVE_KEY(4), txt); return L('Imported into Slot 5.', 'Đã nhập vào Ô 5.'); } return L('Not a Doraemon Monopoly save.', 'Không phải file lưu của Doraemon Cờ Tỷ Phú.');
  } catch (e) { return L('Could not read that file: ', 'Không đọc được file đó: ') + e.message; }
}
function applySnapshot(d) {
  d.players.forEach((q, i) => { for (const k of ['sky', 'tunnelShrunk', 'debtDays', 'robotTurn', 'trail']) delete G.players[i][k];   // flags the snapshot may not carry must not survive the trip back
    Object.assign(G.players[i], q); G.players[i].anim = null; });
  d.lots.forEach(([o, lv, inv, obj], i) => Object.assign(G.board.lots[i], { owner: o, level: lv, invested: inv, obj: obj || null }));
  G.objects = d.objects || []; G.crazyDays = d.crazyDays || 0;
  G.date = new Date(d.date); G.dayIndex = d.dayIndex; G.inflation = d.inflation; G.mineRate = d.mineRate; G.jackpot = d.jackpot; G.finePot = d.finePot; G.rentPot = d.rentPot; G.shopDiscountDays = d.shopDiscountDays; G.mineClosedDays = d.mineClosedDays;
}
// ---- save slots (exe FUN_0048bccf / FUN_0048c440: Save000–005.dat, slot 5 = autosave written at every new day; header "Doraemon save data" v0x102,
// body = date + inflation/pot globals + 4 player blocks + lot table, XOR-obfuscated). Here: localStorage, slots 1–5 manual + Auto, same content as a snapshot.
const SAVE_KEY = i => `dora.save.${i}`;
function saveData() {
  return JSON.stringify({ ver: VERSION, saved: Date.now(), mapId: G.mapId, months: RULES.months, cheatSteer: G.cheatSteer, trackMode: G.trackMode !== false, turn: G.turn, rounds: G.rounds, endDate: G.endDate.getTime(), mgMask: G.mgMask || 0, log: G.log.slice(-30),
    snap: snapshotData(), chars: G.players.map(p => p.char), date: G.date.getTime(), dayIndex: G.dayIndex });
}
function saveSlot(i) { try { localStorage.setItem(SAVE_KEY(i), saveData()); return true; } catch (e) { return false; } }
function readSlot(i) { try { const s = localStorage.getItem(SAVE_KEY(i)); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
function slotLabel(i) {
  const d = readSlot(i); if (!d) return `<b>${i === 5 ? L('Auto', 'Tự động') : L('Slot ', 'Ô ') + (i + 1)}</b> <span class="muted">${L('EMPTY', 'TRỐNG')}</span>`;   // exe: "EMPTY" / "Incorrect save ver."
  return `<b>${i === 5 ? L('Auto', 'Tự động') : L('Slot ', 'Ô ') + (i + 1)}</b> <span class="muted">${fmtDate(new Date(d.date))} · ${L('day', 'ngày')} ${d.dayIndex + 1} · ${MAPS[d.mapId]} · ${d.chars.map(c => CHAR_INFO[c].name).join(', ')}</span>`;
}
async function loadSlot(i) {
  const d = readSlot(i); if (!d) return false;
  try { sessionStorage.setItem('dora.load', JSON.stringify(d)); } catch (e) { return false; }
  location.reload(); return true;
}
// resume a saved game (called from boot when sessionStorage holds a pending load)
async function resumeGame(d) {
  RULES.months = d.months; G.cheatSteer = !!d.cheatSteer; G.trackMode = d.trackMode !== false; G.mgMask = d.mgMask;
  loadingSay(L('Loading the board and character animations...', 'Đang tải bàn cờ và hoạt ảnh nhân vật...')); await Promise.all([loadMap(d.mapId), loadCharAnims(d.chars)]);
  G.players = d.chars.map((c, i) => ({ char: c, color: i, ai: i > 0, x: 0, y: 0, dir: 0, run: 1, anim: null, money: 0, deposit: 0, accrued: 0, steps: 0, tools: {}, effects: [], shrunk: false, sleeping: 0, out: false, shopVisited: false, luckyGun: 0, aiw: DATA.ai.chars[c].tools.slice() }));
  applySnapshot(JSON.parse(d.snap)); G.humans = G.players.filter(q => !q.ai).length; G.endDate = new Date(d.endDate); G.log = d.log || []; G.turn = d.turn; G.rounds = d.rounds || 0; G.timeMachine = false;
  const p = G.players[0]; focusOn(p.x, p.y); cam.x = cam.tx; cam.y = cam.ty;
  updateHUD(); say(p, L(`Game loaded — ${G.date.toDateString()}, day ${G.dayIndex + 1}.`, `Đã tải ván chơi — ${fmtDate(G.date)}, ngày ${G.dayIndex + 1}.`)); await sleep(900);
  snapshot(); boardMusic();
  mainLoop(G.turn);
}
// in-game System window (exe FUN_0048986e…: Save / Load / volume / Quit) — menu voice 13
async function systemMenu(p) {
  while (true) {
    const slots = [0, 1, 2, 3, 4, 5];
    const html = `<h2>${L('System', 'Hệ thống')}</h2><div class="slots">${slots.map(i => `<div class="slot"><div class="d">${slotLabel(i)}</div>${i < 5 ? `<button class="gold" data-save="${i}">${L('Save', 'Lưu')}</button>` : ''}<button class="alt" data-load="${i}" ${readSlot(i) ? '' : 'disabled'}>${L('Load', 'Tải')}</button></div>`).join('')}</div>
      <p class="muted">${L('Saves live in this browser (localStorage). The Auto slot is written at the start of every new day, like Save005.dat in the original. Export/Import moves a save between browsers.', 'File lưu nằm trong trình duyệt này (localStorage). Ô Tự động được ghi vào đầu mỗi ngày mới, giống Save005.dat của bản gốc. Xuất/Nhập file để chuyển ván lưu sang trình duyệt khác.')}</p>`;
    const r = await new Promise(res => {
      modal(html, [{ label: L('Export file', 'Xuất file') }, { label: L('Import file', 'Nhập file'), cls: 'alt' }, { label: L('Sound: ', 'Âm thanh: ') + (MUSIC.muted ? L('off', 'tắt') : L('on', 'bật')), cls: 'alt' }, { label: L('Quit to title', 'Về màn hình chính'), cls: 'red' }, { label: L('Back', 'Quay lại'), cls: 'alt' }]).then(i => res({ btn: i }));
      $('modal').querySelectorAll('button[data-save]').forEach(b => b.onclick = async () => { const i = +b.dataset.save; if (readSlot(i) && !(await confirmBox(line(p, 84) || L('The file already exists. Overwrite it?', 'File đã tồn tại. Ghi đè chứ?')))) return res({ again: true }); const ok = saveSlot(i); say(p, ok ? (line(p, 80) || L('Saved!', 'Đã lưu!')) : (line(p, 81) || L('An error occurred while saving!', 'Có lỗi khi lưu!'))); sfx(ok ? 'good' : 'bad'); $('overlay').classList.remove('show'); await sleep(900); res({ saved: true }); });
      $('modal').querySelectorAll('button[data-load]').forEach(b => b.onclick = async () => { const i = +b.dataset.load; if (!(await confirmBox(line(p, 85) || L('Are you sure?', 'Bạn chắc chứ?')))) return res({ again: true }); $('overlay').classList.remove('show'); loadSlot(i); res({ loading: true }); });
    });
    if (r.loading) { await new Promise(() => {}); }   // page reloads
    if (r.again) continue;
    if (r.saved) return;
    if (r.btn === 0) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([saveData()], { type: 'application/json' })); a.download = `doraemon-save-${G.date.toISOString().slice(0, 10)}.json`; a.click(); continue; }
    if (r.btn === 1) { const msg = await importSaveFile(); if (msg) say(p, msg); continue; }
    if (r.btn === 2) { $('mute').click(); continue; }
    if (r.btn === 3) { if (await confirmBox(line(p, 85) || L('Are you sure?', 'Bạn chắc chứ?'))) { try { sessionStorage.removeItem('dora.load'); } catch (e) {} location.reload(); await new Promise(() => {}); } continue; }
    return;
  }
}
async function confirmBox(text) { const r = await modal(`<p>${text}</p>`, [{ label: L('Yes', 'Có'), cls: 'gold' }, { label: L('No', 'Không'), cls: 'alt' }]); return r === 0; }
async function gameOver() {
  recordFinished();
  const ranked = G.players.map((p, i) => ({ p, i, worth: worth(p) })).sort((a, b) => b.worth - a.worth);
  music(ranked[0].p === G.players[0] ? 4 : 6, ranked[0].p === G.players[0]);
  await modal(L(`<h2>Game over — ${name(ranked[0].p)} wins!</h2><table class="rank">`, `<h2>Kết thúc ván — ${name(ranked[0].p)} thắng!</h2><table class="rank">`) + ranked.map((r, k) => `<tr><td>${k + 1}</td><td style="color:${COLOR_HEX[COLORS[r.p.color]]}">${name(r.p)}</td><td>${r.worth} ${L('dorayaki', 'bánh rán')}</td><td>${L('Rank', 'Hạng')} ${'SABCDE'[Math.min(5, k + (k ? 1 : 0))]}</td></tr>`).join('') + `</table>`, [{ label: L('Play again', 'Chơi lại') }]);
  location.reload();
}

// ----- sound. SFX ids from the exe call sites (FUN_004aaa70 / FUN_004aabf4): 11 confirm (menu "Move", buy box, mine),
// 12 tools menu, 13 shop open, 47 buy land, 52 upgrade, 53 sell, 54 teleport (warp/trap/tools), 74 rent paid, 75 cannot afford,
// 76/82 Sage dialog, 79 shop buy, 80 shop sell, 93 cheat accepted. good/bad are still guesses.
const SFX = { confirm: 11, tools: 12, shop: 13, buy: 47, upgrade: 52, sell: 53, teleport: 54, rent: 74, poor: 75, sage: 76, shopBuy: 79, shopSell: 80, cheat: 93, good: 4, bad: 5 };   // good/bad (4/5) are the remake's own jingles: the exe plays a voice line on jackpot/fine squares, no SFX
function sfx(n) { try { const a = new Audio(`assets/sfx/sfx_${String(SFX[n]).padStart(3, '0')}.wav`); a.volume = 0.5; a.play().catch(() => {}); } catch (e) {} }
// CD audio (tracks extracted from the disc by tools/extract_cd_audio.py). Exe FUN_00403f80(track, loop): board = 2 + (month % 2),
// 2 title/setup, 4 victory, 5 mini-game, 6 defeat jingle, 7 mine, 8 shop, 9 month end, 10 ranking, 11 credits.
const MUSIC = { el: null, track: 0, muted: false };
function music(track, loop = true) {
  if (MUSIC.track === track && MUSIC.el && !MUSIC.el.paused) return;
  if (MUSIC.el) { MUSIC.el.pause(); MUSIC.el = null; }
  MUSIC.track = track; if (!track || MUSIC.muted) return;
  try { const a = new Audio(`assets/music/track${String(track).padStart(2, '0')}.mp3`); a.loop = loop; a.volume = 0.35; a.play().catch(() => {}); MUSIC.el = a; } catch (e) {}
}
function boardMusic() { music(2 + (G.date.getMonth() % 2)); }

// ---------------------------------------------------------------- input
let drag = null;
canvas.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, cx: cam.tx, cy: cam.ty, moved: false }; });
canvas.addEventListener('mousemove', e => { if (!G || !G.board) return; const r = canvas.getBoundingClientRect(); const sc = r.width / VW; const [x, y] = toCell((e.clientX - r.left) / sc, (e.clientY - r.top) / sc); G.hoverCell = (x >= 0 && y >= 0 && x < G.board.w && y < G.board.h) ? [x, y] : null; });
canvas.addEventListener('mouseleave', () => { if (G) G.hoverCell = null; });
window.addEventListener('mousemove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true; const sc = window.__stageScale || 1; cam.tx = drag.cx - dx / cam.zoom / sc; cam.ty = drag.cy - dy / cam.zoom / sc; });
window.addEventListener('mouseup', e => {
  if (drag && !drag.moved && G && G.board && G.onCell) { const r = canvas.getBoundingClientRect(); const sc = r.width / VW; const [x, y] = toCell((e.clientX - r.left) / sc, (e.clientY - r.top) / sc); G.onCell(x + ',' + y); }
  drag = null;
});
canvas.addEventListener('wheel', e => { e.preventDefault(); cam.zoom = Math.min(2, Math.max(0.45, cam.zoom * (e.deltaY > 0 ? 0.9 : 1.1))); }, { passive: false });

// ---------------------------------------------------------------- boot
(async function boot() {
  $('say').textContent = L('Loading assets...', 'Đang tải dữ liệu...');
  await loadAll();
  G = { board: null, mapId: 0, mapSel: 0, players: [], turn: 0, dayIndex: 0, tick: 0, log: [], finePot: 0, rentPot: 0, jackpot: RULES.jackpotStart, highlight: null, onCell: null,
        inflation: 1, mineRate: 1.2, shopDiscountDays: 0, mineClosedDays: 0, crazyDays: 0, rounds: 0, objects: [], saves: [], timeMachine: false, turnsPlayed: 0, cheatSteer: false, trackMode: true };
  loop();
  let pending = null; try { pending = sessionStorage.getItem('dora.load'); sessionStorage.removeItem('dora.load'); } catch (e) {}
  if (pending) { try { await resumeGame(JSON.parse(pending)); return; } catch (e) { console.error(e); } }
  if (typeof NET !== 'undefined' && NET.autoJoin) { const c = NET.autoJoin; NET.autoJoin = null; if (await NET.lobby(c)) return; }   // opened from an invitation link (?room=CODE)
  const LANGBTN = { label: LANG === 'vi' ? '🌐 English' : '🌐 Tiếng Việt', cls: 'alt' };   // always offered in the OTHER language's own name
  while (true) {
    const anySave = [0, 1, 2, 3, 4, 5].some(i => readSlot(i));
    const r = await modal(`<div class="title"><img src="${AP()}ui/title.png" alt=""><h2>${L('Doraemon Monopoly', 'Doraemon Cờ Tỷ Phú')} <small>${L('English remake · prototype', 'bản làm lại · thử nghiệm')} v${VERSION}</small></h2><p>${L('Rebuilt from the 1998 Gameone disc data; rules decompiled from the original exe. Roll, walk (the road picks your direction, as in the original), buy land next to the road, upgrade statues, hide dorayaki in the Mine, dodge the Punishment Circles and the Trap holes, meet the Sage, shop for gadgets.', 'Dựng lại từ dữ liệu đĩa Gameone 1998; luật chơi lấy từ file exe gốc. Đổ xúc xắc, đi (đường tự chọn hướng như bản gốc), mua đất cạnh đường, nâng cấp tượng, giấu bánh rán trong Mỏ, né Vòng trừng phạt và Hố bẫy, gặp Tiên nhân, mua bảo bối.')}</p></div>`,
      anySave ? [{ label: L('New game', 'Ván mới'), cls: 'gold' }, { label: L('Load game', 'Tải ván'), cls: 'alt' }, { label: L('Import save file', 'Nhập file lưu'), cls: 'alt' }, { label: L('Play online', 'Chơi online') }, LANGBTN] : [{ label: L('Start', 'Bắt đầu'), cls: 'gold' }, { label: L('Import save file', 'Nhập file lưu'), cls: 'alt' }, { label: L('Play online', 'Chơi online') }, LANGBTN]);
    if (r === (anySave ? 4 : 3)) { setLang(LANG === 'vi' ? 'en' : 'vi'); await new Promise(() => {}); }   // language: saved, page reloads
    if (r === (anySave ? 3 : 2)) { if (typeof NET !== 'undefined' && await NET.lobby()) return; continue; }   // online play (js/net.js): the lobby starts the game itself
    if ((anySave && r === 2) || (!anySave && r === 1)) { const msg = await importSaveFile(); if (msg) { await modal(`<p>${msg}</p>`, [{ label: 'OK', cls: 'gold' }]); } continue; }
    if (r === 1) {   // title-screen load window (exe FUN_00419xxx: six slots save000–005)
      const slot = await new Promise(res => {
        modal(`<h2>${L('Load game', 'Tải ván')}</h2><div class="slots">${[0, 1, 2, 3, 4, 5].map(i => `<div class="slot"><div class="d">${slotLabel(i)}</div><button data-load="${i}" ${readSlot(i) ? '' : 'disabled'}>${L('Load', 'Tải')}</button></div>`).join('')}</div>`, [{ label: L('Back', 'Quay lại'), cls: 'alt' }]).then(() => res(null));
        $('modal').querySelectorAll('button[data-load]').forEach(b => b.onclick = () => { $('overlay').classList.remove('show'); res(+b.dataset.load); });
      });
      if (slot === null) continue;
      const d = readSlot(slot); music(2); await resumeGame(d); return;
    }
    break;
  }
  music(2);
  setup();
})();
