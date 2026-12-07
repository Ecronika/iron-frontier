// Browser-Tests für index.html. Start: node --test tests/*.test.js
const {test,before,after}=require('node:test');
const assert=require('node:assert');
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser.close();});

// Neue Seite, Spiel auf „Normal“ gestartet; sammelt JS-Fehler
async function game(){
  const p=await browser.newPage({viewport:{width:1400,height:850}}), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(200);
  await p.click('[data-d=normal]'); if(await p.isVisible('#bgo').catch(()=>false)) await p.click('#bgo');
  await p.mouse.move(600,400);
  return {p,errs};
}
const own=(p,o,kind)=>p.evaluate(([o,k])=>__game.entities().filter(e=>e.owner===o&&e.kind===k).length,[o,kind]);

test('Start: Basis und Einheiten beider Seiten, keine Fehler',async()=>{
  const {p,errs}=await game();
  assert.ok(await own(p,0,'b')>=1); assert.ok(await own(p,1,'b')>=1); assert.ok(await own(p,0,'u')>=1);
  await p.evaluate(()=>__game.step(30)); await p.waitForTimeout(200);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Bauen über die Warteschlange kostet Credits und platziert das Gebäude',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(()=>{const G=__game,c0=G.credits[0],hq=G.entities().find(e=>e.owner===0&&e.type==='hq');
    G.enqueue('power',0); for(let i=0;i<60&&!G.prod[0].building.some(q=>q.ready);i++) G.step(1);
    for(let r=3;r<12;r++)for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++) if(G.canPlace('power',hq.tx+dx,hq.ty+dy,0)){ G.placeBuilding('power',hq.tx+dx,hq.ty+dy,0); return {c0,c1:G.credits[0],n:G.entities().filter(e=>e.owner===0&&e.type==='power').length}; }
    return null;});
  assert.ok(r,'kein Bauplatz'); assert.strictEqual(r.n,1); assert.ok(r.c1<r.c0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Raffinerie liefert Sammler, der Erz einbringt',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(()=>{const G=__game,hq=G.entities().find(e=>e.owner===0&&e.type==='hq');
    G.addBuilding('power',hq.tx-4,hq.ty,0); G.prod[0].building.push({type:'refinery',paid:1000,progress:1,ready:true});
    let ok=false; for(let r=3;r<12&&!ok;r++)for(let dy=-r;dy<=r&&!ok;dy++)for(let dx=-r;dx<=r&&!ok;dx++) if(G.canPlace('refinery',hq.tx+dx,hq.ty+dy,0)){G.placeBuilding('refinery',hq.tx+dx,hq.ty+dy,0);ok=true;}
    const c0=G.credits[0]; G.step(60);
    return {harv:G.entities().some(e=>e.owner===0&&e.type==='harvester'),gain:G.credits[0]-c0};});
  assert.ok(r.harv); assert.ok(r.gain>0,'keine Einnahmen: '+r.gain);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Kampf: Einheiten fügen sich Schaden zu und sterben',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(()=>{const G=__game,T=32;G.explore();
    const a=G.addUnit('tank',30*T,30*T,0), b=G.addUnit('rifle',33*T,30*T,1); G.step(15);
    return {bAlive:G.entities().includes(b),aHp:a.hp,aMax:G.UNITS.tank.hp};});
  assert.strictEqual(r.bAlive,false,'Infanterie hat überlebt');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Speichern und Laden ergibt denselben Zustand',async()=>{
  const {p,errs}=await game();
  const same=await p.evaluate(()=>{const G=__game;G.step(20);const snap=()=>JSON.stringify(Object.assign(G.serialize(),{saved:0})); const s=snap(); G.deserialize(JSON.parse(s)); return s===snap();});
  assert.ok(same); assert.deepStrictEqual(errs,[]); await p.close();
});

test('Grafik-Schalter: Kenney-Sprites an/aus und Einstellung bleibt nach Neuladen',async()=>{
  const {p,errs}=await game();
  assert.strictEqual(await p.evaluate(()=>__game.sprOn()),true);
  await p.keyboard.press('p'); await p.waitForTimeout(150);
  await p.click('#sprop'); await p.waitForTimeout(150);
  assert.strictEqual(await p.evaluate(()=>__game.sprOn()),false);
  await p.reload(); await p.waitForTimeout(200);
  assert.strictEqual(await p.evaluate(()=>__game.sprOn()),false);
  await p.evaluate(()=>localStorage.clear());
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Rendering in beiden Grafikstilen mit allen Einheitentypen ohne Fehler',async()=>{
  const {p,errs}=await game();
  for(const spr of [true,false]){
    await p.evaluate(s=>{const G=__game,T=32;G.setSpr(s);G.explore();const hq=G.entities().find(e=>e.owner===0&&e.type==='hq');
      Object.keys(G.UNITS).forEach((k,i)=>{G.addUnit(k,(hq.tx+2+i%5)*T,(hq.ty+5+Math.floor(i/5))*T,i%2);});
      G.cam.x=hq.tx*T-500;G.cam.y=hq.ty*T-300;G.step(2);},spr);
    await p.waitForTimeout(400);
  }
  assert.deepStrictEqual(errs,[]); await p.close();
});
