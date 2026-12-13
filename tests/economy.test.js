// Tests für Version 0.3.1: Sammleraufträge, Erzfeldwahl nach Fahrstrecke, Wirtschaftsübersicht. Start: node --test tests/*.test.js
const {test,before,after}=require('node:test');
const assert=require('node:assert');
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser.close();});

async function game(){
  const p=await browser.newPage({viewport:{width:1400,height:850}}), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(200);
  await p.evaluate(()=>__game.setSeed(1234));
  await p.click('[data-d=normal]'); if(await p.isVisible('#bgo').catch(()=>false)) await p.click('#bgo');
  await p.mouse.move(600,400); // nicht am Rand: sonst scrollt die Kamera
  return {p,errs};
}
// Testfeld in Basisnähe, ohne natürliches Erz und ohne Start-Sammler: nur das Erz, das der Test legt
const FIELD=()=>{const G=__game,T=32;G.explore();G.ore.fill(0);for(const e of G.entities().filter(e=>e.type==='harvester')) G.removeEntity(e);
  const hq=G.entities().find(e=>e.owner===0&&e.type==='hq');return {G,T,hq,tx:hq.tx+12,ty:hq.ty+8,I:(x,y)=>y*80+x};};
const run=(p,fn,arg)=>p.evaluate(([f,fn,arg])=>(new Function('F','arg','return ('+fn+')(F,arg)'))((new Function('return '+f))()(),arg),[FIELD.toString(),fn.toString(),arg]);

test('Sammler-Warteschlange: Bewegen → Abbau → Entladen an der gewählten Raffinerie → Bewegen, danach bleibt sie bevorzugt',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty,I}=F;
    const near=G.addBuilding('refinery',tx,ty,0), far=G.addBuilding('refinery',tx+9,ty,0);
    for(let x=tx;x<tx+3;x++) G.ore[I(x,ty+6)]=1000;
    const h=G.addUnit('harvester',(tx+1)*T+16,(ty+3)*T+16,0);
    G.command(h,{k:'move',x:tx+4,y:ty+4},false); G.command(h,{k:'harvest',x:tx+1,y:ty+6},true); G.command(h,{k:'dock',t:far},true); G.command(h,{k:'move',x:tx+5,y:ty+9},true);
    const kinds=h.orders.map(o=>o.k);
    const seen=[], unload=[]; let last=h.cargo;
    for(let i=0;i<120*G.SIM_HZ&&h.orders.length;i++){ G.step(1/G.SIM_HZ); const k=h.orders.length?h.orders[0].k:'-'; if(seen[seen.length-1]!==k) seen.push(k); if(h.cargo<last&&h.dock) unload.push(h.dock.id); last=h.cargo; }
    const end=[Math.floor(h.x/T),Math.floor(h.y/T)];
    // danach automatisch weiter: nächste Ladung geht wieder an die gewählte (fernere) Raffinerie
    const next=[]; last=h.cargo; for(let i=0;i<90*G.SIM_HZ&&!next.length;i++){ G.step(1/G.SIM_HZ); if(h.cargo<last&&h.dock) next.push(h.dock.id); last=h.cargo; }
    return {kinds,seen,unload:[...new Set(unload)],end,goal:[tx+5,ty+9],next,near:near.id,far:far.id};});
  assert.deepStrictEqual(r.kinds,['move','harvest','dock','move']);
  assert.deepStrictEqual(r.seen,['move','harvest','dock','move','-']);
  assert.deepStrictEqual(r.unload,[r.far],'nicht an der gewählten Raffinerie entladen');
  assert.deepStrictEqual(r.end,r.goal);
  assert.deepStrictEqual(r.next,[r.far],'gewählte Raffinerie danach nicht bevorzugt');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Sammler-Rechtsklick: Erzfeld und Raffinerie erzeugen Aufträge, Umschalt hängt an statt zu ersetzen',async()=>{
  const {p,errs}=await game();
  const s=await run(p,F=>{const {G,T,tx,ty,I}=F;
    const ref=G.addBuilding('refinery',tx,ty,0); G.ore[I(tx+1,ty+6)]=1000;
    const h=G.addUnit('harvester',(tx+1)*T+16,(ty+3)*T+16,0); h.cargo=200; G.select([h]);
    G.cam.x=tx*T-300; G.cam.y=ty*T-200;
    return {ox:(tx+1)*T+16-G.cam.x,oy:(ty+6)*T+16-G.cam.y,rx:ref.x-G.cam.x,ry:ref.y-G.cam.y,ore:[tx+1,ty+6]};});
  const box=await p.locator('#game').boundingBox();
  const orders=()=>p.evaluate(()=>__game.entities().find(e=>e.type==='harvester'&&e.owner===0).orders.map(o=>o.k+(o.x!==undefined?':'+o.x+','+o.y:'')));
  await p.mouse.click(box.x+s.ox,box.y+s.oy,{button:'right'});
  assert.deepStrictEqual(await orders(),['harvest:'+s.ore.join(',')]);
  await p.keyboard.down('Shift'); await p.mouse.click(box.x+s.rx,box.y+s.ry,{button:'right'}); await p.keyboard.up('Shift');
  assert.deepStrictEqual(await orders(),['harvest:'+s.ore.join(','),'dock']);
  await p.mouse.click(box.x+s.rx,box.y+s.ry,{button:'right'});
  assert.deepStrictEqual(await orders(),['dock'],'Rechtsklick ohne Umschalt ersetzt die Warteschlange');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Erzfeldwahl: Fahrstrecke statt Luftlinie, unerreichbares Erz wird ignoriert',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty,I}=F;
    G.addBuilding('refinery',tx,ty,0);
    const dx=tx+1, dy=ty+2; // Andockfeld
    // Erz A: 4 Felder unter dem Andockfeld, aber hinter einer langen Wasserwand (Umweg)
    for(let x=dx-12;x<=dx+12;x++) if(G.occAt(x,dy+2)<0) G.terrain[I(x,dy+2)]=2;
    G.ore[I(dx,dy+4)]=500;
    // Erz B: 8 Felder rechts, direkte Fahrt
    G.ore[I(dx+8,dy)]=500;
    // Erz C: ganz nah, aber auf einer Insel (Wasserring)
    for(let y=dy-3;y<=dy+1;y++) for(let x=dx-6;x<=dx-2;x++) if(Math.max(Math.abs(x-(dx-4)),Math.abs(y-(dy-1)))===2&&G.occAt(x,y)<0) G.terrain[I(x,y)]=2;
    G.ore[I(dx-4,dy-1)]=500;
    const h=G.addUnit('harvester',dx*T+16,dy*T+16,0);
    const pick=G.bestOre(h);
    G.step(1);
    return {pick:pick.slice(0,2),target:h.target,B:[dx+8,dy]};});
  assert.deepStrictEqual(r.pick,r.B,'falsches Erzfeld: '+r.pick);
  assert.deepStrictEqual(r.target,r.B);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Erzfeldwahl: ein zweiter Sammler weicht auf ein freies Feld aus',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty,I}=F;
    G.addBuilding('refinery',tx,ty,0);
    G.ore[I(tx+1,ty+6)]=500; G.ore[I(tx+4,ty+6)]=500;
    const a=G.addUnit('harvester',(tx+1)*T+16,(ty+3)*T+16,0), b=G.addUnit('harvester',(tx+1)*T+16,(ty+3)*T+16,0);
    a.state='stopped'; b.state='stopped';
    const alone=G.bestOre(b).slice(0,2);
    a.target=alone;
    const crowded=G.bestOre(b).slice(0,2);
    return {alone,crowded};});
  assert.deepStrictEqual(r.alone,[r.alone[0],r.alone[1]]);
  assert.notDeepStrictEqual(r.crowded,r.alone,'zweiter Sammler wählt dasselbe Feld');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wirtschaft: Einnahmen und Ausgaben im gleitenden 60-s-Fenster, Bilanz = Einnahmen − Ausgaben',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const ref=G.addBuilding('refinery',tx,ty,0);
    G.step(61); // Startphase aus dem Fenster schieben
    const quiet=G.econStats(0);
    const h=G.addUnit('harvester',(tx+1)*T+16,(ty+2)*T+16,0); h.cargo=500; h.state='stopped';
    const c0=G.credits[0];
    G.command(h,{k:'dock',t:ref},false);
    for(let i=0;i<20*G.SIM_HZ&&h.cargo>0;i++) G.step(1/G.SIM_HZ);
    const gained=G.credits[0]-c0;
    const s1=G.econStats(0);
    // Ausgaben: Kraftwerk bauen, Credit-Abfluss muss genau als Ausgabe erscheinen
    const c1=G.credits[0], o1=G.econ[0].out.reduce((a,v)=>a+v,0);
    G.enqueue('power',0); G.step(3);
    const paid=c1-G.credits[0], o2=G.econ[0].out.reduce((a,v)=>a+v,0);
    const s2=G.econStats(0);
    G.removeEntity(h); G.prod[0].building.length=0;
    G.step(61);
    const s3=G.econStats(0);
    return {quiet,gained,s1,paid,booked:o2-o1,s2,s3};});
  assert.strictEqual(r.quiet.inc,0); assert.strictEqual(r.quiet.out,0);
  assert.ok(r.gained>0);
  assert.strictEqual(r.s1.inc,Math.round(r.gained),'Einnahmen je Minute (volles Fenster) = entladene Credits');
  assert.ok(r.paid>0); assert.ok(Math.abs(r.booked-r.paid)<1e-6,'Ausgabe nicht vollständig erfasst: '+r.booked+' / '+r.paid);
  assert.strictEqual(r.s2.net,r.s2.inc-r.s2.out); assert.ok(r.s2.out>0);
  assert.strictEqual(r.s3.inc,0,'Einnahme fällt nach 60 s nicht aus dem Fenster'); assert.strictEqual(r.s3.out,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Produktionsauslastung: laufende Liste 100 %, ohne Credits 0 %, ohne Gebäude keine Angabe',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G}=F;
    const none=G.econStats(0).lists;
    G.credits[0]=5000; G.enqueue('power',0); G.step(2);
    const run1=G.econStats(0).lists.building;
    G.credits[0]=0; G.step(2);
    const broke=G.econStats(0).lists.building;
    G.credits[0]=5000; G.step(61);
    const win=G.econStats(0).prod;
    return {none,run1,broke,win};});
  assert.strictEqual(r.none.building,0); assert.strictEqual(r.none.infantry,null); assert.strictEqual(r.none.vehicle,null);
  assert.strictEqual(r.run1,1); assert.strictEqual(r.broke,0);
  assert.ok(r.win>0&&r.win<1,'Fensterwert der Auslastung: '+r.win);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Untätige Sammler: Anzeige in der Leiste, Übersicht per E, Taste „.“ wählt aus und springt hin',async()=>{
  const {p,errs}=await game();
  await run(p,F=>{const {G,T,tx,ty}=F;
    G.addBuilding('refinery',tx,ty,0);
    const a=G.addUnit('harvester',(tx+20)*T+16,(ty+10)*T+16,0), b=G.addUnit('harvester',(tx+1)*T+16,(ty+3)*T+16,0);
    G.issueStop([a]); G.issueStop([b]); G.step(3);});
  await p.waitForTimeout(250);
  const bar=await p.textContent('#idleh');
  assert.match(bar,/2 Sammler untätig/);
  await p.keyboard.press('e'); await p.waitForTimeout(250);
  const panel=await p.textContent('#eco');
  assert.match(panel,/Bilanz/); assert.match(panel,/0 aktiv · 2 untätig/); assert.ok(await p.isVisible('#eco .mix'));
  await p.keyboard.press('.');
  const j1=await p.evaluate(()=>{const G=__game,s=G.entities().filter(e=>e.type==='harvester'&&e.owner===0); const sel=s.find(e=>G.selCount()===1&&e===s.find(x=>x.id===e.id));
    const c=document.getElementById('game'); return {n:G.selCount(),cx:G.cam.x+c.width/2,cy:G.cam.y+c.height/2,hs:s.map(e=>({id:e.id,x:e.x,y:e.y}))};});
  assert.strictEqual(j1.n,1);
  assert.ok(j1.hs.some(h=>Math.abs(h.x-j1.cx)<40&&Math.abs(h.y-j1.cy)<40),'Kamera nicht beim Sammler');
  await p.keyboard.press('.');
  const j2=await p.evaluate(()=>{const G=__game,c=document.getElementById('game'); return {cx:G.cam.x+c.width/2,cy:G.cam.y+c.height/2};});
  assert.ok(Math.abs(j2.cx-j1.cx)>100||Math.abs(j2.cy-j1.cy)>100,'zweiter Druck springt nicht zum nächsten Sammler');
  await p.keyboard.press('e'); assert.ok(!(await p.isVisible('#eco')));
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Spielstand: Abbau-/Entladeaufträge, gewählte Raffinerie und Wirtschaftsfenster bleiben erhalten',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty,I}=F;
    G.addBuilding('refinery',tx,ty,0); const far=G.addBuilding('refinery',tx+9,ty,0); G.ore[I(tx+1,ty+6)]=1000;
    const h=G.addUnit('harvester',(tx+1)*T+16,(ty+3)*T+16,0);
    G.command(h,{k:'harvest',x:tx+1,y:ty+6},false); G.command(h,{k:'dock',t:far},true);
    G.step(5); G.credits[0]-=0; const before=G.econStats(0);
    const st=JSON.parse(JSON.stringify(G.serialize())); G.importState(st);
    const h2=G.entities().find(e=>e.id===h.id);
    return {orders:h2.orders.map(o=>o.k),dock:h2.orders[1].t.id,far:far.id,same:h2.orders[1].t===G.entities().find(e=>e.id===far.id),inc:before.inc,out:before.out,after:G.econStats(0)};});
  assert.deepStrictEqual(r.orders,['harvest','dock']);
  assert.strictEqual(r.dock,r.far); assert.ok(r.same,'Raffinerie-Verweis nicht aufgelöst');
  assert.strictEqual(r.after.inc,r.inc); assert.strictEqual(r.after.out,r.out);
  assert.deepStrictEqual(errs,[]); await p.close();
});
