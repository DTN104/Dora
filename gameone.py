"""GameOne container + LZW decoder (reverse engineered from Doraemon.exe sub_409247/sub_4093e2)."""
import struct
MAGIC=b'GameOne Systems Limited\nWritten by Samme NG'

def lzw_decode(data, out_size=None):
    """14-bit fixed-width MSB-first LZW, no clear code, end code 0x3fff."""
    bitbuf=0; nbits=0; pos=0
    def read14():
        nonlocal bitbuf, nbits, pos
        while nbits <= 24:
            b = data[pos] if pos < len(data) else 0
            pos += 1
            bitbuf |= b << (24 - nbits)
            nbits += 8
        v = (bitbuf >> 18) & 0x3fff
        bitbuf = (bitbuf << 14) & 0xffffffff
        nbits -= 14
        return v
    prefix=[0]*0x4000; suffix=bytearray(0x4000)
    out=bytearray()
    nxt=0x100
    prev=read14()
    out.append(prev)
    first=prev
    while True:
        if out_size is not None and len(out) >= out_size: break
        code=read14()
        if code==0x3fff: break
        if code >= nxt:
            # KwKwK
            s=bytearray(); c=prev
            while c>0xff:
                s.append(suffix[c]); c=prefix[c]
            s.append(c); s.reverse(); s.append(first)
        else:
            s=bytearray(); c=code
            while c>0xff:
                s.append(suffix[c]); c=prefix[c]
            s.append(c); s.reverse()
        out += s
        first=s[0]
        if nxt<=0x3ffe:
            prefix[nxt]=prev; suffix[nxt]=first; nxt+=1
        prev=code
    return bytes(out)

def parse_container(b):
    if b[2:2+len(MAGIC)]!=MAGIC: return None
    cnt=struct.unpack_from('<H', b, 0x42)[0]
    comp=b[0x46]
    offs=struct.unpack_from('<%dI'%(cnt+1), b, 0x66)
    return cnt, comp, [b[offs[i]:offs[i+1]] for i in range(cnt)]

def get_entries(b, decompress=True):
    r=parse_container(b)
    if r is None: return None
    cnt,comp,ents=r
    if comp and decompress:
        res=[]
        for e in ents:
            if len(e)<4: res.append(b''); continue
            sz=struct.unpack_from('<I',e,0)[0]
            res.append(lzw_decode(e[4:], sz))
        return comp, res
    return comp, ents

if __name__=='__main__':
    import sys
    b=open(sys.argv[1],'rb').read()
    comp,ents=get_entries(b)
    print("compressed" if comp else "raw", len(ents), "entries", [len(e) for e in ents[:10]])

def decode_sprite(e):
    """Decode 0x8002/0x8003 RLE sprite -> (w,h,extra,pixels(list of rows: list of (idx or None)))"""
    import struct
    t=struct.unpack_from('<H',e,0)[0]
    if t==0x8002:
        w,h=struct.unpack_from('<HH',e,2); extra=(); base=6
    elif t==0x8003:
        w,h,ex,ey=struct.unpack_from('<HHhh',e,2); extra=(ex,ey); base=10
    else:
        return None
    offs=struct.unpack_from('<%dH'%h, e, base)
    rows=[]
    p=base+2*h   # rows are stored back to back; the u16 offset table wraps past 64 KB (640x480 frames of events.dat), so walk sequentially
    for r in range(h):
        ln=struct.unpack_from('<H',e,p)[0]; p+=2; end=p+ln
        row=[]
        while p<end:
            n=struct.unpack_from('<h',e,p)[0]; p+=2
            if n<0: row += [None]*(-n)
            else:
                row += list(e[p:p+n]); p+=n
        p=end
        row=row[:w]+[None]*(w-len(row))
        rows.append(row)
    return w,h,extra,rows

def sprite_to_image(e, palette):
    from PIL import Image
    r=decode_sprite(e)
    if r is None: return None
    w,h,extra,rows=r
    img=Image.new('RGBA',(w,h),(0,0,0,0))
    px=img.load()
    for y,row in enumerate(rows):
        for x,v in enumerate(row):
            if v is not None and v!=0xff:
                c=palette[v*3:v*3+3]
                px[x,y]=(c[0],c[1],c[2],255)
    return img, extra
