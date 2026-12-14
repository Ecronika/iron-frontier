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

// ===== Review 0.4 Teil 1: Handlungsoptionen (T01–T07, T09, T10) =====
// Steppe ohne Starteinheiten und ohne Erz; KI-Seite 1 bekommt die angegebenen Gebäude (Positionen nahe ihrer Basis)
const BASE1=[['power',60,58],['power',63,58],['refinery',58,62],['factory',62,62],['barracks',66,62]];
const setup=(G,{ai=false,bld1=[],cr=[0,0]}={})=>{ G.setSeed(7); G.startGame('normal',null,'steppe'); if(!ai) G.AIS[1]=null;
  for(const e of G.entities().filter(e=>e.kind==='u')) G.removeEntity(e);
  G.ore.fill(0); for(const [k,x,y] of bld1) G.addBuilding(k,x,y,1); G.credits[0]=cr[0]; G.credits[1]=cr[1];
  return (o,k)=>G.entities().filter(e=>e.owner===o&&e.type===k&&!e.dead).length; }; // Zähler je Seite und Typ
const evalSetup=(p,fn,arg)=>p.evaluate(([su,b1,fn,arg])=>{ const setup=(new Function('return '+su))(); return (new Function('G','setup','BASE1','arg','return ('+fn+')(G,setup,BASE1,arg)'))(__game,setup,b1,arg); },[setup.toString(),BASE1,fn.toString(),arg]);

test('T01: nur Hauptquartier und 2000 Credits – Wiederaufbau möglich, kein Unentschieden',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[2000,0]}); const act=G.canStillAct(0); G.step(420);
    return {act,res:G.endResult,draw:G.stallInfo().drawIn};});
  assert.strictEqual(r.act,true); assert.strictEqual(r.res,null); assert.strictEqual(r.draw,null);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T02: laufende, voll bezahlte Produktion zählt – kein Countdown während der Ausbildung',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[100,0]}); G.addBuilding('barracks',14,9,0);
    G.enqueue('rifle',0); G.step(2); const mid={cr:G.credits[0],act:G.canStillAct(0)};
    return mid;});
  assert.ok(r.cr<100,'Produktion hat nichts bezahlt'); assert.strictEqual(r.act,true);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T03: KI im Endspiel mit genau 100 Credits baut die günstigste Einheit',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B)=>{ const has=setup(G,{ai:true,bld1:B,cr:[0,100]}); G.step(60);
    return {rifles:has(1,'rifle'),cr:G.credits[1],eco:G.AIS[1].eco,end:G.AIS[1].endgame};},null);
  assert.strictEqual(r.end,true); assert.strictEqual(r.eco,'erschoepft');
  assert.ok(r.rifles>=1,'keine Einheit gebaut'); assert.ok(r.cr<100);
  assert.deepStrictEqual(errs,[]); await p.close();
});

for(const [nr,extra,cr] of [['T04',[['turret',56,58]],75],['T05',[['silo',57,58],['turret',56,58]],0]]) test(nr+': KI mit '+cr+' Credits verkauft so viel, bis eine Einheit bezahlbar ist',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B,[extra,cr])=>{ const has=setup(G,{ai:true,bld1:B.concat(extra),cr:[0,cr]}); G.step(80);
    return {rifles:has(1,'rifle')+has(1,'rocket'),left:has(1,'turret')+has(1,'silo')};},[extra,cr]);
  assert.ok(r.rifles>=1,'keine Einheit gebaut, noch '+r.left+' entbehrliche Gebäude');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T06/T07: ohne Erz keine Sammler, das Restbudget wird zu fertigen Kampfeinheiten',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B)=>{ const has=setup(G,{ai:true,bld1:B,cr:[0,1000]}); const pw=has(1,'power');
    let harvQ=0; for(let i=0;i<90;i++){ G.step(1); harvQ=Math.max(harvQ,G.prod[1].vehicle.filter(x=>x.type==='harvester').length); }
    const combat=G.entities().filter(e=>e.owner===1&&e.kind==='u'&&e.type!=='harvester').length;
    return {harv:has(1,'harvester'),harvQ,combat,power:has(1,'power')-pw,bq:G.prod[1].building.length,cr:Math.round(G.credits[1])};},null);
  assert.strictEqual(r.harv,0); assert.strictEqual(r.harvQ,0,'Sammler bestellt');
  assert.strictEqual(r.power,0,'zusätzliches Kraftwerk gebaut'); assert.strictEqual(r.bq,0);
  assert.ok(r.combat>=2,'nur '+r.combat+' Kampfeinheiten aus 1000 Credits');
  assert.ok(r.cr<100,'Restbudget von '+r.cr+' Credits nicht genutzt'); // günstigste Einheit: 100
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T09: eingemauertes Hauptquartier – Erz zählt ab der arbeitenden Raffinerie',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[0,0]});
    for(let y=7;y<=13;y++) for(let x=8;x<=14;x++) if(x<10||x>12||y<9||y>11) G.terrain[y*80+x]=1; // Fels um das Hauptquartier
    G.addBuilding('power',22,20,0); G.addBuilding('refinery',24,22,0); for(let y=26;y<29;y++) for(let x=24;x<28;x++) G.ore[y*80+x]=500;
    return {ore:G.reachableOre(0),eco:G.econState(0)};});
  assert.strictEqual(r.ore,6000); assert.notStrictEqual(r.eco,'erschoepft');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T10: Unentschieden-Countdown läuft nach Speichern und Laden weiter',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[0,0]}); G.step(330); const before=G.stallInfo().drawIn;
    G.importState(JSON.parse(JSON.stringify(G.serialize()))); const after=G.stallInfo().drawIn;
    G.step(before+2); return {before,after,res:G.endResult};});
  assert.ok(r.before>0); assert.strictEqual(r.after,r.before); assert.strictEqual(r.res,'draw');
  assert.deepStrictEqual(errs,[]); await p.close();
});

// ===== Re-Review 0.4 Teil 1: gemeinsamer nächster Schritt (T11–T17) =====
test('T11: nur Hauptquartier und genau 800 Credits – Kraftwerk, Kaserne und erste Einheit werden fertig',async()=>{
  const {p,errs}=await page();
  // gezählt wird das Maximum: nach der ersten Einheit darf die KI das Kraftwerk für die nächste verkaufen (K13)
  const r=await evalSetup(p,(G,setup)=>{ const has=setup(G,{ai:true,cr:[0,800]}); let power=0,barracks=0;
    for(let t=0;t<200;t++){ G.step(1); power=Math.max(power,has(1,'power')); barracks=Math.max(barracks,has(1,'barracks')); }
    return {power,barracks,rifles:G.entities().filter(e=>e.owner===1&&e.kind==='u').length,cr:G.credits[1],plan:G.AIS[1].plan};});
  assert.strictEqual(r.power,1); assert.strictEqual(r.barracks,1);
  assert.ok(r.rifles>=1,'keine Einheit, Credits '+r.cr+', Plan '+r.plan);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T12: Erz da, Sammler unbezahlbar (200 Credits) – kein blockierender Sammlerauftrag, Geld geht in Einheiten',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B)=>{ const has=setup(G,{ai:true,bld1:B,cr:[0,200]});
    for(let x=54;x<59;x++) G.ore[66*80+x]=100; // 500 erreichbares Erz neben der Raffinerie
    G.step(12); const eco=G.econState(1); let harvQ=0;
    for(let i=0;i<100;i++){ G.step(1); harvQ=Math.max(harvQ,G.prod[1].vehicle.filter(x=>x.type==='harvester').length); }
    return {eco,harvQ,combat:G.entities().filter(e=>e.owner===1&&e.kind==='u'&&e.type!=='harvester').length};},null);
  assert.strictEqual(r.eco,'zusammengebrochen'); assert.strictEqual(r.harvQ,0,'Sammler bestellt');
  assert.ok(r.combat>=2,'nur '+r.combat+' Einheiten aus 200 Credits');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T13: unbezahlbarer laufender Auftrag (300) bei 100 Credits – Rückerstattung und bezahlbare Alternative',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B)=>{ const has=setup(G,{ai:true,bld1:B,cr:[0,0]}); G.step(50); // nach 45 s darf die KI Infanterie bestellen; vorher kein Geld
    G.credits[1]=100; G.prod[1].infantry.length=0; G.enqueue('rocket',1); G.step(60);
    return {rocket:has(1,'rocket'),rifle:has(1,'rifle'),q:G.prod[1].infantry.map(i=>i.type+':'+Math.round(i.paid))};},null);
  assert.strictEqual(r.rocket,0); assert.ok(r.rifle>=1,'keine Alternative gebaut, Warteschlange '+r.q.join(','));
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T14: leere Erzkarte, Kaserne und verkaufbare Raffinerie – kein Unentschieden',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[0,0]}); for(const [k,x,y] of [['power',14,9],['barracks',14,12],['refinery',17,9]]) G.addBuilding(k,x,y,0);
    const act=G.canStillAct(0); G.step(420); return {act,res:G.endResult,draw:G.stallInfo().drawIn};});
  assert.strictEqual(r.act,true); assert.strictEqual(r.res,null); assert.strictEqual(r.draw,null);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T15: voller Sammler ohne Raffinerie und ohne Geld – Wirtschaft zusammengebrochen, Partie entscheidungslos',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[0,0]}); const h=G.addUnit('harvester',16*32+16,16*32+16,0); h.cargo=500;
    for(let x=20;x<24;x++) G.ore[20*80+x]=500;
    return {eco:G.econState(0),act:G.canStillAct(0)};});
  assert.strictEqual(r.eco,'zusammengebrochen'); assert.strictEqual(r.act,false);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T16: letztes Erz abgeerntet, Sammler mit Ladung unterwegs – Einnahmen zählen noch',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[0,0]}); G.addBuilding('power',14,9,0); G.addBuilding('refinery',17,9,0);
    for(const h of G.entities().filter(e=>e.type==='harvester'&&e.owner===0)) G.removeEntity(h);
    const h=G.addUnit('harvester',24*32+16,24*32+16,0); h.cargo=300;
    return {eco:G.econState(0),act:G.canStillAct(0)};});
  assert.notStrictEqual(r.eco,'erschoepft'); assert.notStrictEqual(r.eco,'zusammengebrochen'); assert.strictEqual(r.act,true);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T17: mehrere angefangene Aufträge, dann versiegt das Einkommen – mindestens eine Einheit wird fertig, nichts hängt',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B)=>{ const has=setup(G,{ai:true,bld1:B,cr:[0,0]}); G.step(50);
    G.credits[1]=700; for(const k of ['tank','ltank','rocket','turret','power']) G.enqueue(k,1); G.step(3);
    G.step(120);
    const stuck=[...G.prod[1].building,...G.prod[1].infantry,...G.prod[1].vehicle].filter(i=>!i.ready);
    return {combat:G.entities().filter(e=>e.owner===1&&e.kind==='u'&&e.type!=='harvester').length,stuck:stuck.map(i=>i.type+':'+Math.round(i.paid)),cr:Math.round(G.credits[1])};},null);
  assert.ok(r.combat>=1,'keine Einheit fertig'); assert.deepStrictEqual(r.stuck,[],'hängende Aufträge');
  assert.ok(r.cr<100,'Restbudget ungenutzt: '+r.cr);
  assert.deepStrictEqual(errs,[]); await p.close();
});

// ===== Re-Review f015290: Wiederaufbau mit gebundenem Geld, entbehrliche Voraussetzungen (T18–T21) =====
const ORE1=G=>{ for(let x=54;x<58;x++) G.ore[66*80+x]=500; }; // 2000 erreichbares Erz neben der Raffinerie von Seite 1
const BASE_K12=[['power',60,58],['refinery',58,62],['factory',62,62]];

test('T18: Kraftwerk, Raffinerie, Fabrik, 1000 Credits, kein Sammler, Erz da – die Wirtschaft läuft wieder an',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B,[b,ore])=>{ const has=setup(G,{ai:true,bld1:b,cr:[0,1000]}); (new Function('G',ore))(G);
    const ore0=G.reachableOre(1); G.step(240);
    const q=[...G.prod[1].building,...G.prod[1].infantry,...G.prod[1].vehicle];
    return {ore0,ore:G.reachableOre(1),harv:has(1,'harvester'),factory:has(1,'factory'),nobld:q.filter(i=>i.status==='nobld').map(i=>i.type),plan:G.AIS[1].plan};},
    [BASE_K12,'('+ORE1+')(G)']);
  assert.strictEqual(r.ore0,2000);
  assert.ok(r.harv>=1,'kein Sammler, Plan '+r.plan); assert.strictEqual(r.factory,1,'Fabrik verkauft');
  assert.ok(r.ore<r.ore0,'kein Erz abgebaut'); assert.deepStrictEqual(r.nobld,[]);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T19: Fabrik weg, Sammler mit 700 Credits angezahlt – das gebundene Geld fließt in die geplante Raffinerie',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup,B,ore)=>{ const has=setup(G,{ai:true,bld1:[['power',60,58],['refinery',58,62]],cr:[0,750]}); (new Function('G',ore))(G);
    G.prod[1].vehicle.push({type:'harvester',paid:700,progress:0.7,ready:false}); // Stand nach dem Verkauf der Fabrik
    G.step(150);
    return {harv:has(1,'harvester'),ref:has(1,'refinery'),q:G.prod[1].vehicle.map(i=>i.type+':'+i.status),plan:G.AIS[1].plan};},'('+ORE1+')(G)');
  assert.deepStrictEqual(r.q,[],'Auftrag hängt');
  assert.ok(r.ref>=1,'keine Raffinerie, Plan '+r.plan); assert.ok(r.harv>=1,'kein Sammler (die neue Raffinerie bringt ihn mit)');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T20: Hauptquartier, Kraftwerk, Kaserne, kein Geld, kein Erz – kein Unentschieden',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ setup(G,{cr:[0,0]}); G.addBuilding('power',14,9,0); G.addBuilding('barracks',14,12,0);
    const act=G.canStillAct(0); G.step(420); return {act,res:G.endResult,draw:G.stallInfo().drawIn};});
  assert.strictEqual(r.act,true,'verkaufbares Kraftwerk nicht erkannt'); assert.strictEqual(r.res,null); assert.strictEqual(r.draw,null);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T21: KI mit Kaserne und einzigem Kraftwerk, ohne Geld – verkauft das Kraftwerk und bildet eine Einheit aus',async()=>{
  const {p,errs}=await page();
  const r=await evalSetup(p,(G,setup)=>{ const has=setup(G,{ai:true,bld1:[['power',60,58],['barracks',66,62]],cr:[0,0]}); G.step(150);
    return {inf:has(1,'rifle')+has(1,'rocket'),power:has(1,'power'),barracks:has(1,'barracks'),plan:G.AIS[1].plan,res:G.endResult};});
  assert.strictEqual(r.power,0,'Kraftwerk nicht verkauft'); assert.strictEqual(r.barracks,1);
  assert.ok(r.inf>=1,'keine Einheit, Plan '+r.plan); assert.strictEqual(r.res,null);
  assert.deepStrictEqual(errs,[]); await p.close();
});
