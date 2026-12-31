// node test/sage-portraits.cjs [local game URL] [optional screenshot directory]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
  try {
    const expected = { doraemon:2524, nobita:344, dorami:338, shizuka:350, suneo:5417, gian:6871, yellowdora:7291 };
    const url = new URL(process.argv[2] || 'http://127.0.0.1:8765/');
    url.searchParams.set('lang','vi');
    const mode = url.searchParams.has('sd') ? 'sd' : 'hd';
    const cases = [];
    const scenarios = [
      { outcome:'good', id:1, effect:'moves ×2', slot:90 },
      { outcome:'rent', id:2, effect:'rent ×2', slot:92 },
      { outcome:'bad', id:17, effect:'no buying', slot:110 }
    ];
    for (const group of [['suneo','gian','yellowdora','nobita'], ['doraemon','dorami','shizuka']]) {
      const page = await browser.newPage({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 2 });
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await page.route('https://**/*', route => route.abort());
      await page.goto(url.href);
      const button = name => page.getByRole('button', { name, exact: true });
      const shot = async file => {
        if (process.argv[3]) await page.screenshot({ path: path.join(process.argv[3], file + '.png'), scale: 'css' });
      };
      await button('Bắt đầu').click();
      for (const [i,c] of group.entries()) {
        await page.selectOption('#pchar'+i, c);
        await page.selectOption('#ptype'+i, 'h');
      }
      await page.evaluate(() => { G.timeScale = 0.06; });
      await button('Bắt đầu').click();
      await button('Đi').waitFor({timeout:60000});
      const portraits = await page.evaluate(async () => {
        // Compare facial pixels against the normal HUD portrait, ignoring the outside border.
        const cv = document.createElement('canvas'); cv.width = cv.height = 64;
        const ctx = cv.getContext('2d', {willReadFrequently:true});
        const pixels = async im => {
          await im.decode();
          ctx.clearRect(0,0,64,64); ctx.drawImage(im,0,0,64,64);
          return ctx.getImageData(12,12,40,40).data;
        };
        window.facePixels = pixels;
        const result = {};
        for (const char of Object.keys(CHAR_INFO)) {
          result[char] = [];
          for (let color=0; color<4; color++) {
            const p = {...G.players[0], char, color};
            say(p, 'test', false); const normal = await pixels($('pimg'));
            say(p, 'test', true); const alt = await pixels($('pimg'));
            const error = normal.reduce((s, v, i) => s+Math.abs(v-alt[i]), 0) / normal.length;
            result[char].push(Number(error.toFixed(2)));
          }
        }
        return result;
      });
      assert.equal(await page.evaluate(()=>!!HD.ok),mode==='hd');
      assert.deepEqual(Object.keys(portraits).sort(),Object.keys(expected).sort());
      assert(Object.values(portraits).flat().every(n=>n<10));
      console.log(mode,'28 portrait pairs OK', group);
      if (!cases.length) {
        const checked = await page.evaluate(async () => {
          const original = DATA.str;
          const slots = [89,90,92,94,95,96,97,99,100,null,null,null,104,105,106,107,108,110,112,114,116,118,119,120,122,123,124,null,null,127,128,null,130,null,null];
          const lot = G.board.lots[0];
          const before = {owner:lot.owner,level:lot.level};
          let count = 0;
          try {
            for (const lang of ['vi','en']) {
              DATA.str = await fetch('data/strings_'+lang+'.json').then(r=>r.json());
              for (const char of Object.keys(CHAR_INFO)) {
                const p = G.players[0], saved = p.char;
                try {
                  p.char = char;
                  lot.owner=0; lot.level=0;
                  if (sageReply(SAGE[12],p)) throw Error('Unexpected reply for zero payout');
                  lot.level=1;
                  for (const ev of SAGE) {
                    const slot=slots[ev.id];
                    const expected=slot===null?'':DATA.str[CHAR_INFO[char].lines][slot];
                    if (sageReply(ev,p)!==expected || (slot!==null && (!expected || expected.startsWith('--'))))
                      throw Error([lang,char,ev.id,expected].join(' '));
                    count++;
                  }
                } finally { p.char=saved; }
              }
            }
          } finally { DATA.str=original; Object.assign(lot,before); }
          return count;
        });
        assert.equal(checked,490);
        console.log(mode,checked,'event/character/language checks passed');
      }
      const next = button('Tiếp tục');
      for (const [i,char] of group.entries()) for (const {outcome,id,effect,slot} of scenarios) {
        const prefix = [mode,char,outcome].join('-');
        const start = await page.evaluate(async ({i,outcome,id})=>{
          G.turn=i;
          const p=G.players[i];
          const start={x:p.x,y:p.y,dir:p.dir,char:p.char,money:p.money};
          const cell=Object.keys(G.board.special).find(k=>G.board.special[k]==='sage');
          [p.x,p.y]=cell.split(',').map(Number);
          updateHUD();
          // Load the actual reaction animation before checking its rendered frames.
          const reaction=animEntry({...p,dir:1},outcome!=='bad'?ST.happy:ST.sad);
          await loadSprs(new Set(reaction.frames.flat().map(it=>it.s)));
          window.reactionFrames = new Set(reaction.frames.flat().filter(it=>!it.l).map(it=>IMG['spr'+it.s]));
          // Select a deterministic good or bad event without randomising an unrelated mini-game.
          const random=Math.random;
          const good=outcome!=='bad';
          const pool=SAGE.filter(e=>!!e.good===good&&e.ok(p));
          const index=pool.findIndex(e=>e.id===id);
          if(index<0)throw Error('missing fixture');
          const values=[good?0.95:0.05,(index+0.5)/pool.length];
          Math.random=()=>values.shift()??random();
          try { window.scene=sageEvent(p); } finally { Math.random=random; }
          return start;
        },{i,outcome,id});
        assert.equal(start.char,char);
        await next.waitFor(); await page.waitForTimeout(300);
        const metrics=await page.evaluate(()=>{
          const p=G.players[G.turn], ops=[], orig=ctx.drawImage;
          const frame=animEntry(p, ST.idle).frames[0].find(it=>!it.l);
          let player=false;
          ctx.drawImage=function(im,...args) {
            if (im===IMG['spr'+frame.s]) player=true;
            if (/spr_020(59|6.|7[0-3])/.test(im.src||'')) ops.push([...args,ctx.imageSmoothingEnabled]);
            return orig.call(this,im,...args);
          };
          try { draw(); } finally { ctx.drawImage=orig; }
          const [x,y]=toScreen(p.x,p.y), [sx,sy,w,h,blur]=ops[0];
          return {dir:p.dir,sprite:frame.s,player,dx:(sx+w/2-x)/cam.zoom,dy:(sy+h-y)/cam.zoom,blur,
            sage:$('pimg').src.endsWith('/sage.png')};
        });
        assert.equal(metrics.sprite,expected[char]);
        assert(metrics.player && metrics.sage && metrics.dir===1 && Math.abs(metrics.dx+80)<8 && Math.abs(metrics.dy-60)<10 && !metrics.blur,JSON.stringify(metrics));
        if(outcome==='good')await shot(prefix+'-greeting');
        await next.click(); await next.waitFor();
        await page.waitForFunction(()=>FX.list.filter(f=>f.e===DATA.efx.entries[9] && fxFrame(f)===0).length===3);
        if(outcome==='good')await shot(prefix+'-chests');
        await next.click(); await button(['Rương trái','Rương giữa','Rương phải'][i%3]).click(); await next.waitFor();
        const announcement = await page.evaluate(() => ({speaker:$('who').textContent,text:$('say').textContent}));
        assert.equal(announcement.speaker, 'Tiên nhân');
        assert.equal(announcement.text, await page.evaluate(id => E(id===17?24:id+1),id));
        await page.evaluate(()=>{
          const orig=ctx.drawImage; window.reacted=false;
          ctx.drawImage=function(im,...args){
            if(window.reactionFrames.has(im)){window.reacted=true;ctx.drawImage=orig;}
            return orig.call(this,im,...args);
          };
        });
        await next.click();
        await page.waitForFunction(()=>window.reacted && $('pimg').src.includes('_alt.png'),null,{timeout:5000});
        const reply=await page.evaluate(async ()=>{
          const p=G.players[G.turn], face=await facePixels($('pimg'));
          const hud=await facePixels(document.querySelector('.pcard.active img'));
          return {speaker:$('who').textContent===name(p)+' (P'+(G.turn+1)+')',text:$('say').textContent,
            diff:face.reduce((s,v,i)=>s+Math.abs(v-hud[i]),0)/face.length,
            event:p.effects.at(-1)?.name};
        });
        assert(reply.speaker && reply.text && reply.diff<10,JSON.stringify(reply));
        assert.equal(reply.event,effect);
        assert.equal(reply.text,await page.evaluate(slot=>line(G.players[G.turn],slot),slot),prefix);
        await shot(prefix+'-reply');
        await page.evaluate(()=>window.scene);
        const end=await page.evaluate(start=>{
          const p=G.players[G.turn],end={dir:p.dir,fx:FX.list.length};
          p.effects=[]; p.x=start.x; p.y=start.y; setAnim(p,idleState(p));
          return end;
        },start);
        assert.deepEqual(end,{dir:start.dir,fx:0});
        cases.push(prefix);
        console.log('PASS',prefix,reply.text, 'face diff',reply.diff);
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
    assert.equal(cases.length,Object.keys(expected).length*scenarios.length);
    console.log(mode,cases.length,'scenes passed');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
