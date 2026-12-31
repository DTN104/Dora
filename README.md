# Doraemon Monopoly — English Remake (prototype v0.12.6)

A browser rewrite, in English, of **《叮噹大富翁》 (Doraemon Monopoly)**, the 1998 Windows CD game by
Gameone Systems Ltd. (Hong Kong), alpha build "v2.4a / Alpha 3.0" made for Soft-World (智冠).
All graphics, map layout and text come from the original disc, extracted with the tools in `../tools`;
the rules come from decompiling `Doraemon.exe` (REA + Ghidra), see `docs/doraemon-monopoly-analysis.md`.

v0.12.6 — mini-game fixes from a keyboard playtest of all eight games. **220 m Dash**: the finish line is a fixed place on the track (a very fast runner used to "finish" with most of the track left), and steps no longer count after the finish. **Birthday Cake Dash**: the cake or present in your lane always reaches you unless you jump — the random wobble no longer lets it slip past. **Trampoline to Space**: the background slides down as you rise and the ground no longer shows up a second time; a dorayaki needs a fresh ▶ press, holding the key no longer grabs them all. "Hurry Up" appears only in the last third of a game (10 s at most), so it no longer covers most of Sprint to the Camera. The result screen waits for a new key press — presses made before the prompt no longer close it. Releasing the mouse outside the mini-game canvas, or switching windows with a key held, no longer leaves a button stuck.

v0.12.5 — The Sage lands in front of the player, and scenery no longer hides his chests. The player responds to the actual chest outcome after the Sage announces it. Dialogue portraits now match the speaker, and Suneo and Gian use their own board animations. Gadget Ladder now distinguishes all 16 gadgets, registers a tap on either box in each human player's lane, and counts a correct choice immediately, including at the buzzer.

v0.12.4 — The board now matches the physical pixel size of the scaled window, including fullscreen on Retina displays. Ground tiles stay at their original HD or SD resolution in the cache across zoom and window size changes. Use `?dpr=2` to limit the board resolution on slower devices.

v0.12.3 — gadget fixes (code review against `docs/Doraemon-Monopoly-bao-boi.docx`, then all-computer soak games): the **Go-Anywhere Cannon / Anywhere Door** could drop you on a lone "road" square that connects to nothing (maps 1, 3, 6, 7) or on the sky road — a dead end for the rest of the game — and skipped the lot beside the landing square when the previous mover had just handled it; the **Voodoo Camera** was never used up by the attack it redirected and lasted 99 days instead of 10; a second, shorter sleep woke a sleeper early; the "on the sky road" flag stuck after the Sage's exile, a Magic Cloth swap or the Time Machine; the Normal computer scored the lot one square ahead for the **Restoring Light / Time Cloth** and then hit the lot beside it (its own building); Restoring Light, Time Cloth and Relocation Map are refused (gadget kept) when there is nothing to act on; the computer-played Gian can no longer use the three friendship gadgets.
v0.12.1 — **faster start**: a new game waited for about 4 700 images (every animation of the four characters, all 298 buildings); it now waits only for what the first screen draws — ground tiles, map elements, normal-size walk + idle sprites, about 400 files — and shows a percentage. Everything else (emotes, sleep, tiny size, Mini Robot, idle fidgets, buildings, animated map objects) loads in the background forty at a time (v0.12.2: ten took minutes on the deployed site); a character whose current animation has not arrived yet is drawn standing, and a sprite whose download fails is retried twice. `vercel.json` lets browsers keep `/assets/` for a week, so a second visit does not ask the server about every file again. Also: the jackpot / rent-pot rewards and the lot hover tag are translated.
v0.12.0 adds a **language choice** (remake addition, `js/i18n.js`): the title screen has a 🌐 button that switches between English and **Vietnamese** (saved in the browser; `?lang=vi` / `?lang=en` forces one). Dialogue, gadget texts and Sage events come from `data/strings_vi.json` (same layout as `strings_en.json`, so the voice clips still match by line index); menus and messages written in the code carry both texts side by side as `L('English', 'Tiếng Việt')`; gadget, board and mini-game names are swapped once at start-up. Character names stay Nobita / Shizuka / Gian / Suneo. Voices and the text inside the original bitmaps (title art, mini-game result panel) are untouched. Online, speech and windows sent by the host appear in the host's language. The title picture is a little smaller so the button row fits without scrolling.
v0.11.0 adds **online play** (remake addition, `js/net.js`): title screen → *Play online* → one player **hosts a room** and gets a 5-character code (and an invitation link `?room=CODE`), up to three others **join** with it, each on their own computer. The host's browser runs the whole game exactly as a local one; the guests only show what the host sends (state + speech, animations, effects, sounds, in order) and answer when it is their player's turn — the turn menu, buy / upgrade, the tool window, the shop, targets and square picks all open on that player's screen. Rows can be mixed freely: this computer (hot-seat), online player, computer. A guest who leaves is replaced by the computer; if the host leaves the game ends. No saving / loading online. **Mini-games**: every computer plays its own copy from the same seed — you control your character, the others are computer stand-ins on your screen — then the real scores are collected and shown on everyone's result screen. Connections are peer-to-peer WebRTC through PeerJS (`js/vendor/peerjs.min.js`, MIT); the public PeerJS server is used only to introduce the browsers, so the game still needs no server of its own. `?net=local` swaps the transport for a BroadcastChannel (several tabs of one browser — for testing), `?netdebug=1` prints the PeerJS log. Also restored: CD tracks 04 / 06 / 11 (the victory / defeat jingles were silent) and the complete `assets/hd2` set.
v0.10.22 — playtest fixes: a **Shrinking Tunnel**'s shrink now ends when that tunnel expires (its victims stayed tiny for the rest of the game); the month-end table is titled with the month that ended, not the new one; the **Gadget Ladder** computer players pick the box that holds the marked gadget (they chose by the arrow's side — a coin flip); the **Flag** computer players roll their mistake once per move instead of every tick (they were all out within a few referee moves); the **Trampoline** calls a late press "late" (it said "early"); the mini-game screen fits short / phone-landscape windows.
v0.10.21 adds two remake-only gadgets (ids 42–43, own icons in `assets/tools/`, own price / text in `TOOLS`): **Choice Dice** (180) — on your next move you pick the number of steps (1–6; AI scores each count by where it could land) — and **Return Rope** (140) — after your next move, whatever happened where you landed (hole included), you are pulled back to the square where it was tied. Both are in the shop and in the AI's shopping / use lists; Yellow Doraemon and GO2ALLTOOLS include them.
v0.10.20: Yellow Doraemon is always in the character lists (no cheat / unlock needed).
v0.10.19: the Sage gets a face in the speech bubble (`assets/portraits/sage.png`, cut from his events.dat sprite — the rank-S badge was shown before) and is drawn 1.7× in his scene (the alpha's 59×88 figure looked tiny next to the players). Falling into a hole no longer shrinks the player on the spot: as in the exe (FUN_0043c073 sets flag 0x400 only after fall → appear → sad → idle) he keeps his size until his next move, because an animation keeps the size table it started with.
v0.10.18: the Clone Potion / Split-in-Two Knife look-alikes walking behind the player now stop at the lots next to their own cells and buy or upgrade them for the player (released-game rule reported by the player; buy/upgrade only — no rent, no square events — to be confirmed). The speech-bubble portrait is swapped in as a preloaded element, so the bubble no longer shows the previous speaker's face while the new file loads.
v0.10.17 fixes the per-square stutter. Measured on the user's Mac with the new overlay: 120 fps, no slow frames — so it was logic, not rendering. (1) The walk frames of `anime.dat` carry the step inside their sprite offsets (item x/y = base + move[f], 0 → 40,−20 over 16 frames) and the time-based slide added since v0.10.16 moved the sprite a second time, so it ran at double speed and snapped back a whole square at every step; the baked displacement is now subtracted while walking. (2) `walkStep` aimed the camera at the destination square before each step, so the camera lurched ahead and then pulled back toward the sprite on every square (measured: camera moving backwards while the sprite moved forwards). The camera now only follows the sliding sprite; the walk uses one continuous clock across squares (no setTimeout drift, no pause at the square border) and the camera ease is time-based (same motion at 30/60/120 fps). Also adds a performance overlay (press **F2** in game, or open with `?perf=1`): frame times, draw cost, item count, chunk cache, heap; `?sd=1` forces SD assets and `?dpr=1` a 1× canvas for comparison.
v0.10.16 smooths movement: the walking sprite now slides by elapsed time instead of the 16 discrete animation offsets, the camera tracks the sprite itself at a constant rate (no re-aim at every square), canvas filtering is bilinear (Chrome resampled every draw on the CPU with 'medium'), off-screen elements are skipped before sorting (about 40 % fewer draws) and the ground chunks ahead of the camera are pre-rendered one per frame instead of several at once when the view pans.
v0.10.15 — three decodes: (1) the **Sage's visit** is now the exe's full scene (`FUN_00415d50` / `FUN_004166fd`, `events.dat` 0–10): he rides in on his cloud, greets you, conjures three treasure chests, you pick one (the AI rolls), he casts, the chest opens with a star (good) or a bomb (bad) and the event text, then everything beams away and he leaves — and the odds are the exe's: one visit in three is good (`rand(1000) < 667` → bad), NOGOOD/NOBAD/Lucky Charm/Grudge decide outright; (2) **animated map objects**: cells whose flags&7 == 6 are animations from `mapElem[4]` (`tools/export_map_anim.py`), not buildings — every **mine is an ore cart rolling in and out of its cave** (the "blue plate" was the alpha's stand-in), map 0's T-rex head blinks (the "missing piece" was this animation; the static fix is gone), the hollow log's bat, the rock patch with hatching dinos, the tent, the water wheel…; decorations play once as you walk past, the cart when you use the mine; (3) **original saves**: "Import save file" (title screen and System window) reads `Save00N.dat` / `Database000X.dat` of the 1998 game (header, XOR body, globals, players, lots) into Slot 5 — active gadget effects are not carried over. Also: `anime.dat` entries 113/114 turned out to be Nobita's fall animation, dirs 2/3 (nothing missing).
v0.10.14 removes all text labels from the board (the original has none — the square discs say what they are); hovering a lot shows a small tag with its price, or owner / level / rent.
v0.10.13 draws every **mine** square as an ore cart on rails (`assets/ui/mine_cart.png`, remake art — the alpha disc has no cart, only the blue placeholder plate; the released game showed a cart there).
v0.10.12 hides the alpha's blue bell-plate stand-ins (elements 1/2) on the kind-15 "animated object" squares — they looked like the blue player's owned-land plates; the mine entrances keep theirs under the MINE label.
v0.10.11 fixes the seam in map 0's T-rex (its restored head strip is drawn one cell row lower, where the alpha's slicing expects it).
v0.10.10 adds a **Computer skill** per player on the setup screen: *Normal* is the original AI (the exe's per-character tables, unchanged), *Hard* is a remake addition that keeps each character's temperament (aggressiveness, appetite for risk) but decides from expected rent — traffic beside the lot × opponents × days left, cluster bonus of adjacent own lots, a cash reserve sized to the rents it may have to pay — upgrades the lots that earn, sheds an empty lot instead of going bankrupt, banks spare cash, buys gadgets by need (escapes when enemy buildings lie ahead, attacks on the leader when behind, protection when leading), uses them with a target in mind (Time Cloth on the building beside it, Situation Swap when far behind, Reverse Pen / Invisibility before enemy rent), aims Go-Anywhere Cannon / Anywhere Door at the best affordable free lot, and plays mini-games two skill steps better. In 150-second test games Hard players ended with roughly 2–3× the worth of Normal ones.
v0.10.9 adds the **hidden sky road** of the two 80×80 boards (Four Seasons, Sky Castle Land), decoded from exe states 0x16/0x17 (`FUN_004462ba`, `FUN_004466f8`): a player who stands in the shrine area (map rect 1) while **shrunk** and is the **poorest player alive** is wiped away by the bell animation (`events.dat` 0x12) and set down at the gate of a cloud kingdom in the top-left corner of the map — a one-way road of 11 squares that are nothing but jackpots and pots, each paying **triple** (flag 0x800), with no buying, gadgets or anything else allowed. At its end the bell plays again and the player is dropped on a random plain square. `events.dat` (19 animations: the Sage on his cloud, treasure chests, the bell wipe) is exported by `tools/export_events_anim.py`; the sprite decoder now handles frames over 64 KB (640×480 wipes).
v0.10.8 decodes `mapper.idx`: it is not a colour remap but two 256×256 blend look-up tables for the 8-bit renderer, built by `FUN_0042e1c7` from the palette (and cached to disk): table 0 = nearest palette colour to `dst + 0.4·(src − dst)` (a 40 % alpha blend), table 1 = `dst + src − 255` (linear burn). The "layer" column of every animation record is really the blit mode that picks them (sprite field +0x24, blitter `FUN_004d14a0`): character shadows and the Sage's cloud shadow are 40 % blends (the remake used 60 %), and the Shrink Flashlight's light cone is a linear burn (drawn with canvas `multiply`).
v0.10.7 audits the eight boards against the exe: every special square, start point, shop and Unlucky Zone entry checks out; two fixes — players now start facing the direction the map gives them (`aux[13..16]`), and the **Warp** square picks its destination like `FUN_0043b478`: a plain road square (no special, no gadget object) inside the board's playable diamond (rect 0), at least √20 squares away, and never in the column or row band of rect 1 or of the Unlucky Zone (the exe tests the x-range *or* the y-range, which the remake copies). The cannon/missile "to the Unlucky Zone" rule is now confirmed from the exe (map point 3), no longer marked [per text].
v0.10.6 uses the last three character animation states of `anime.dat`: state 2 (hovering in place with the Bamboo Copter — the exe picks it instead of the normal idle while gadget 0x26 is active), state 8 (an idle fidget, played once with a 10 % chance each time the idle loop ends, `FUN_0044fd5d`), and states 11/12, which the exe fills at runtime with the **Mini Robot Helper**'s own entries 0x71–0x78 when its owner falls asleep (`FUN_00438bc6`): the robot now walks the board in the sleeper's place (entries 115–118 walking, 119/120 idle). 2 623 more sprites exported (+HD).
v0.10.5 fixes gadget use: attack gadgets now play their animation over the **target** (the exe's centre-screen cut-scenes: Air Gun hit `0x59` / miss `0x58`, Sleepiness Gun `0x51`, Cold Phone `0x23`, Situation Swap `0x21`; Lucky Gun `0x3e`/`0x3d`, Go-Anywhere Cannon `0x44`→`0x45`, 17 cut-scene animations added, 382 sprites); the Invincible Cannon and Homemade Missile are refused *before* the gadget is spent, with the exe's own lines ("Looks like there's no building!", "This land isn't mine!", "There's already a building here!" — `FUN_004a4c9b`); a gadget that is actually used **ends the turn** (no move afterwards, for humans and AI alike), while Back or a refusal keeps the turn; and lots (buy / upgrade / rent) and square events (hole, warp, fine, jackpot, pots, Sage) happen only on the square the player **lands** on — shop, mine and tunnels still react while passing.
v0.10.4 restyles the web chrome (HUD cards, speech bubble, buttons, modals) in a cartoon board-game look; the board and mini-games are still drawn on canvas from the original assets.
v0.10.4 plays the original gadget-use animations (`Tools.dat`, 50 entries, 1 864 sprites) at the user's square, shows the Shrinking Tunnel, Invincible Cannon and Homemade Missile with their real sprites, and uses the exe's Flag Raising AI.
v0.9.3 adds save/load: the **System** button on your turn opens five save slots plus an Auto slot (written at the start of every day, like `Save005.dat` in the original), Export/Import of a save as a JSON file, sound toggle and Quit; the title screen offers **Load game** when a save exists. Saves live in the browser's localStorage.

## Run

macOS: double-click `run.command` (first time: right-click → Open). Windows: `run.bat` (needs Python 3). Or by hand:

```
cd doraemon-en
python3 -m http.server 8765
# open http://localhost:8765/
```
(Any static file server works; `file://` will not, because the game fetches JSON.) The version is shown on the title screen.

## How it plays (as in the original)

* Pick a **board** (all 8 maps of the original: Dinosaur Age, Snow Land, Jungle Camp, Wild West, Nobita's Town, Future City,
  Four Seasons, Sky Castle Land — the names are ours, the alpha build has none) and a character (you are P1 / blue;
  3 computer players join). Choose the game length: 3 or 6 months, or the
  original default of one year. One calendar day = one round of turns.
* **Move** → the dice shows 1–6 and every square you could end on lights up. Then you walk: at each junction
  **the road picks a random direction** (no U-turns, no two turns in a row). Tick *GO2DOCTOR2 cheat* on the start
  screen to steer by clicking a destination — that is what the original cheat code did.
* **Every square you pass** counts: the lot beside it is offered for sale, upgraded (your own) or charges rent
  (someone else's); special squares trigger on the way. Passing a **SHOP** or the **MINE** takes you inside.
* Land: 5 levels, upgrade cost = price × 1.5^level, sell = half the value, rent = price × 0.5 × 1.5^level —
  multiplied by the size of a street of adjacent same-owner lots.
* **MINE**: hide dorayaki there; it earns 120 %/year, paid daily (closed on Sundays and when the Sage shuts it).
* **Month end**: prices inflate by +0.40–0.59, and every lot pays you price × inflation × 5 × 1.5^level, plus
  10 dorayaki per square walked that month.
* Special squares: **SAGE** (one of 35 events, 14 good / 21 bad — see the docs), **FINE** (75–149 into the punishment
  pot), **POT** (collect it), **JACKPOT**, **AGAIN** (roll again), **WARP**, **TRAP** (falls you into the
  **Unlucky Zone** — tiny, dice 1–3, until you walk out), **GAME** (mini-game squares).
* **Mini-games**: all 8 of the original, with their own graphics (`MGame00–07`): Dorayaki Catch, Flag Up/Flag Down, 220 m
  Dash, Sprint to the Camera, Birthday Cake Dash, Janken Machine, Gadget Ladder, Trampoline to Space. A GAME square or the
  Sage's "let's all play" event starts one for everyone who is allowed to play; a game is never repeated until all 8 have
  been played. You play with ◀ (Left / Z / A) and ▶ (Right / X / S) or by tapping the left / right half of the screen; the
  rules are shown under the game. Prizes (original formulas × inflation) go straight into your money.
* **Tools**: all 42 gadgets work. 24 are sold in the shops (the same list and prices on every map) (and bought back); the Sage
  can gift any of them. Placed gadgets (Shrinking Tunnel on a road square, Invincible Cannon / Homemade Missile on your own
  land) show as labels on the map; cannons and missiles are what the Sage's earthquake / "per cannon" events hit.
* "The Time Machine is out of control" really does rewind the game to one of the last six daily autosaves.
* Characters use the **original animations** from `anime.dat` (walk cycles with shadows, idle, sleep, happy, sad,
  rising/landing when warped, falling into the trap, tiny sprites when shrunk).
* Sound: the original effects at the exe's call sites (confirm, buy, upgrade, sell, rent, teleport, shop, Sage…) and the
  **CD soundtrack** (10 tracks, `assets/music`): board music alternates between tracks 2 and 3 by month, the shop, mine,
  month-end and ending have their own tracks. 🔊 link top-left mutes it.
* **Debt**: you may go below zero. Each day you end in the red counts; 15 days in a row and you are out — all your land is
  freed, your gadgets are gone (the original's only bankruptcy rule).
* **Character perks** (from the original character classes): Gian starts with 2000 dorayaki but cannot buy or use the three
  friendship gadgets; Nobita's Air Gun always hits (30 % for everyone else) and he cannot attack Shizuka; Suneo collects a
  20-dorayaki toll (× inflation) from anyone who crosses his path.
* **Voices**: the original voice clips (`voice.dat`) — every speech line and the gadget call-outs — play with the text.
* Game ends on the end date (richest player wins) or when only one player is left.

## What is faithful, what is assumed

Faithful (from the disc data and the decompiled exe):
* All 8 maps (40×40 to 80×80 cells): tiles, decoration, road cells, lots and prices, shops, mine, special squares,
  the 4 start cells and the Unlucky Zone rectangle (map aux block) — `tools/export_map.py`.
* Character art, portraits in the 4 player colours, land markers (4 colours × 69 statues/plates).
* All 945 text strings, translated → `data/strings_en.json` (`strings_bilingual.json` keeps the original).
* Movement model, dice, path preview, square processing order, one-neighbour rule, land economy, rent streets,
  calendar and inflation, month-end income, mine interest, shop prices, the 35 Sage events with their exact
  effects/amounts/durations, status & ability bits, cheats, character animation tables, SFX ids, music track usage,
  the 8 mini-games' rules, timers, prize formulas and per-character skill table.

Assumptions (marked `[ASSUMPTION]` in `js/game.js`):
* Computer players use the original per-character AI tables (`data/ai.json`): land buying/upgrading scores, mine
  deposits, shop budgets, tool priorities and the 8-square look-ahead rules for when to use each gadget.
* The mini-game bonus column being paid out (the exe only shows it), Date Changer paying the month-end income at once (the exe
  only sets a calendar flag),
  the mini-game AI for the flag and janken games (the decompiler lost those branches; they are modelled on the skill table),
  the "good/bad" jingles (SFX 4/5), Sage event 15 duration (4 days per its text; exe field says 10),
  shrunk-by-Sage players drawn with the tiny sprites (the exe only switches sprites for the Shrinking Tunnel).

## Layout

```
index.html            page + styles (bump the ?v= tags with VERSION in js/game.js when deploying)
run.command / run.bat start a local server and open the game
js/game.js            whole board game (board, render, rules, AI, UI)
js/minigames.js       the 8 mini-games + lobby (canvas 640×480, 30 ticks/s)
js/i18n.js            language choice: LANG, L(en, vi), date helpers (loaded first)
js/net.js             online play: rooms, host → guest state / event mirroring, remote prompts, per-computer mini-games
js/vendor/peerjs.min.js  PeerJS 1.5.4 (MIT), loaded only when an online room is opened or joined
data/mapN.json        (N = 0..7) grid cells {t: ground tile, e: element, f: flags, p: price, s: special kind}, road list, lots,
                      specials, aux block (starts, Unlucky Zone), shop tables (buy prices [1..42], sell-back [43..84])
data/strings_vi.json  Vietnamese text tables (same keys and indexes as strings_en.json)
data/chars.json       character frame files + original hotspot (ox, oy)
data/strings_en.json  9 groups: system, tools, sage_events, doraemon, suneo, nobita, shizuka, dorami, gian
data/ai.json          the 7 characters' AI tables (buy/upgrade/mine/shop weights, tool weights, tool-use rules, tool categories)
data/mg.json          mini-game animation tables (MGame*.DAT / MiniGame.DAT decoded) and sprite hotspots
data/anim.json        anime.dat decoded: per-character state×direction entry tables, frames {s: sprite, x, y, l: shadow}, move offsets
assets/mapN           per map: tile_XX, elem_XXX (decor), bld_XXX (land markers: colour*69 + index)
assets/mg             mini-game graphics: L = lobby (MiniGame.SPR), 0–7 = MGame00–07 sprites and backgrounds
assets/anim           3 843 sprites used by the character animations (spr_NNNNN.png, Sprite1.dat index)
assets/voice          voice.dat as OGG: <char>/l_NNN (speech line NNN), t_NNN (gadget NNN call-out), m_NNN (menu voices)
assets/music          CD audio tracks 02–11 as MP3 (tools/extract_cd_audio.py)
assets/chars          walking / turning frames (v0.1 renderer, kept for reference)
assets/portraits      7 characters × 4 colours (+ alt expressions)
assets/ui             title, loading screens, shop background, panels, rank badges, mine…
assets/sfx            original WAVs
```
