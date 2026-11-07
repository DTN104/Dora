#!/usr/bin/env python3
"""Export events.dat (DAT_004cca28 in the exe, same entry format as anime.dat, sprites from Sprite1.dat) for the English remake.
19 entries: 0x12 (18) is the full-screen "sky trip" cloud played by states 0x16 / 0x17 (FUN_004462ba / FUN_004466f8), marker 0x6f (111) =
the moment the player is moved; entries 0 and 9 are used by FUN_00481116 callers (line 13308/13323 of the decompile).
Usage: python3 export_events_anim.py <Data_Files dir> <game dir>  → data/eventanim.json + assets/anim/spr_*.png
"""
import sys, os, json, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gameone import get_entries, sprite_to_image
SRC = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/doraemon/cab/Data_Files'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/home/claude/doraemon/game'
def rd(n): return open(os.path.join(SRC, n), 'rb').read()
comp, me = get_entries(rd('mapElem0000.dat')); pal = bytes(min(255, v * 4) for v in me[5])
comp, ents = get_entries(rd('events.dat')); comp, spr = get_entries(rd('Sprite1.dat'))
def parse(i):
    e = ents[i]; off, nf, a, b, ns = struct.unpack_from('<5I', e, 0); sl = struct.unpack_from('<%dI' % ns, e, 0x14)
    frames = [[] for _ in range(nf)]; move = [[0, 0] for _ in range(nf)]; sfx = []; events = []; p = off
    while p + 14 <= len(e):
        f, slot, x, y, layer, dx, dy = struct.unpack_from('<7h', e, p); p += 14; slot &= 0xffff
        if slot == 0xffff: break
        if f < 0 or f >= nf: continue
        if slot & 0x8000:
            n = slot & 0x7fff
            if n == 0 or n == 200: sfx.append([f, x])
            else: events.append([f, n])
            continue
        if slot >= ns: continue
        s = sl[slot]
        if s >= len(spr) or len(spr[s]) < 10: continue
        hx, hy = struct.unpack_from('<HH', spr[s], 6)
        frames[f].append({'s': s, 'x': x + hx - 40, 'y': y + hy, 'l': layer})
        if layer == 0: move[f] = [dx, dy]
    return {'nf': nf, 'frames': frames, 'move': move, 'sfx': sfx, 'events': events}
entries = {}; sprites = set()
entries = {}; sprites = {}
for i in range(len(ents)):
    d = parse(i); entries[i] = d
    for fr in d['frames']:
        for it in fr: sprites[it['s']] = None
print('entries', len(entries), 'sprites', len(sprites))
for s in sorted(sprites):
    im, extra = sprite_to_image(spr[s], pal)
    im.save(os.path.join(OUT, 'assets', 'anim', f'spr_{s:05d}.png'))
    sprites[s] = {'w': im.width, 'h': im.height}
json.dump({'entries': entries, 'sprites': sprites}, open(os.path.join(OUT, 'data', 'eventanim.json'), 'w'), separators=(',', ':'))
