// Tests für Version 0.4: KI-Endspiel bei erschöpfter Wirtschaft, Unentschieden. Start: node --test tests/*.test.js
const {test,before,after}=require('node:test');
const assert=require('node:assert');
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser.close();});

// eigene Seite je Test; start(map, bot) startet über __game.startGame (wirkt nur einmal je Seite)
async function page(){
  const p=await browser.newPage({viewport:{width:1400,height:850}}), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(150); await p.mouse.move(600,400);
  return {p,errs};
}

test('Wirtschaftslage: normal, stockend und erschöpft',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{const G=__game; G.setSeed(7); G.startGame('normal',null,'steppe'); G.AIS[1]=null;
    const a=[G.econState(1),G.reachableOre(1)>0];
    G.step(70); const b=G.econState(1); // ohne KI keine Sammler: seit 60 s keine Lieferung
    G.ore.fill(0); const c=G.econState(1);
    return {a,b,c};});
  assert.deepStrictEqual(r.a,['normal',true]); assert.strictEqual(r.b,'stockend'); assert.strictEqual(r.c,'erschoepft');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('KI-Endspiel: ohne Erz greift die KI mit allen freien Einheiten an, ohne Mindestgröße und Reserve',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{const G=__game,T=32; G.setSeed(7); G.startGame('normal',null,'steppe'); G.explore();
    const ai=G.AIS[1]; ai.cfg=Object.assign({},ai.cfg,{firstAttack:0}); ai.wave=22; ai.lastAttack=-999;
    for(const e of G.entities().filter(e=>e.kind==='u'&&e.owner===1)) G.removeEntity(e);
    const us=[0,1,2,3,4].map(i=>G.addUnit('rifle',(60+i)*T+16,62*T+16,1));
    G.step(5); const before=us.filter(u=>G.orderOf(u)&&G.orderOf(u).k==='raid').length;
    G.ore.fill(0); G.credits[1]=0; G.step(15);
    return {before,after:us.filter(u=>!u.dead&&G.orderOf(u)&&G.orderOf(u).k==='raid').length,endgame:ai.endgame,eco:ai.eco};});
  assert.strictEqual(r.before,0,'mit Einkommen wartet die KI auf ihre Wellengröße');
  assert.strictEqual(r.endgame,true); assert.strictEqual(r.eco,'erschoepft');
  assert.strictEqual(r.after,5,'nicht alle freien Einheiten greifen an');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Unentschieden: keine Seite kann noch etwas ändern – Hinweis, dann Ende nach 60 s',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{const G=__game; G.setSeed(7); G.startGame('normal',null,'steppe'); G.AIS[1]=null;
    for(const e of G.entities().filter(e=>e.kind==='u')) G.removeEntity(e);
    G.ore.fill(0); G.credits[0]=0; G.credits[1]=0;
    G.step(330); const warn=G.stallInfo().drawIn, mid=G.endResult, msg=G.log().join('|');
    G.step(80);
    return {warn,mid,msg,res:G.endResult,txt:document.getElementById('endtxt').textContent};});
  assert.ok(r.warn>0&&r.warn<=60,'kein Countdown: '+r.warn); assert.strictEqual(r.mid,null);
  assert.strictEqual(r.res,'draw'); assert.match(r.txt,/UNENTSCHIEDEN/);
  assert.match(r.msg,/Unentschieden in 60 s/);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Kein Unentschieden, solange eine Seite noch Einheiten kaufen kann',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{const G=__game; G.setSeed(7); G.startGame('normal',null,'steppe'); G.AIS[1]=null;
    for(const e of G.entities().filter(e=>e.kind==='u')) G.removeEntity(e);
    G.ore.fill(0); G.credits[1]=0; G.credits[0]=500; G.addBuilding('barracks',14,9,0);
    G.step(420);
    return {res:G.endResult,act:[G.canStillAct(0),G.canStillAct(1)]};});
  assert.strictEqual(r.res,null); assert.deepStrictEqual(r.act,[true,false]);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wirtschaft wiederherstellen: ohne Sammler und Geld verkauft die KI entbehrliche Gebäude und kauft einen Sammler',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{const G=__game; G.setSeed(7); G.startGame('normal',null,'steppe');
    for(const [k,x,y] of [['power',60,58],['power',63,58],['refinery',58,62],['factory',62,62],['turret',56,58],['turret',57,58],['techcenter',66,58]]) G.addBuilding(k,x,y,1);
    for(const e of G.entities().filter(e=>e.type==='harvester'&&e.owner===1)) G.removeEntity(e);
    G.credits[1]=0; const has=k=>G.entities().filter(e=>e.owner===1&&e.type===k).length;
    G.step(5); const eco=G.econState(1);
    G.step(60);
    return {eco,turrets:has('turret'),tech:has('techcenter'),harv:has('harvester')+G.prod[1].vehicle.filter(i=>i.type==='harvester').length,factory:has('factory'),refinery:has('refinery')};});
  assert.notStrictEqual(r.eco,'erschoepft','mit verkaufbaren Gebäuden ist die Wirtschaft nur stockend');
  assert.ok(r.turrets+r.tech<3,'nichts verkauft'); assert.ok(r.harv>=1,'kein Sammler gekauft');
  assert.strictEqual(r.factory,1); assert.strictEqual(r.refinery,1);
  assert.deepStrictEqual(errs,[]); await p.close();
});

// Steppe-Seeds, die bis 0.3.2 ohne Ende blieben (17 und 24 auf main, 19 und 20 auf 0.3.2): müssen jetzt enden
// Flusstal 5: beide Seiten verlieren alle Sammler und Credits (Wiederaufbau durch Verkauf)
for(const [map,seed] of [['steppe',17],['steppe',19],['steppe',20],['steppe',24],['flusstal',5]]) test(map+', Seed '+seed+': Bot gegen KI endet innerhalb von 2400 s',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(([map,seed])=>{const G=__game; G.setSeed(seed); G.startGame('normal','normal',map); G.explore();
    for(let t=0;t<2400&&!G.endResult;t+=10) G.step(10);
    return {res:G.endResult,t:Math.round(G.time)};},[map,seed]);
  assert.ok(r.res,'kein Ende nach '+r.t+' s');
  assert.deepStrictEqual(errs,[]); await p.close();
});
