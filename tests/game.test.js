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
async function game(diff='normal'){
  const p=await browser.newPage({viewport:{width:1400,height:850}}), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(200);
  await p.click(`[data-d=${diff}]`); if(await p.isVisible('#bgo').catch(()=>false)) await p.click('#bgo');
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
    G.addBuilding('power',hq.tx-4,hq.ty,0); G.prod[0].building.push({type:'refinery',paid:1300,progress:1,ready:true});
    let ok=false; for(let r=3;r<12&&!ok;r++)for(let dy=-r;dy<=r&&!ok;dy++)for(let dx=-r;dx<=r&&!ok;dx++) if(G.canPlace('refinery',hq.tx+dx,hq.ty+dy,0)){G.placeBuilding('refinery',hq.tx+dx,hq.ty+dy,0);ok=true;}
    const c0=G.credits[0]; G.step(60);
    return {harv:G.entities().some(e=>e.owner===0&&e.type==='harvester'),gain:G.credits[0]-c0};});
  assert.ok(r.harv); assert.ok(r.gain>0,'keine Einnahmen: '+r.gain);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Kampf: Panzer besiegt einen gegnerischen Infanteristen',async()=>{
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

// ---------- Energieverteilung ----------
// Eigene Gebäude außer dem HQ entfernen und eine feste Anlage aufbauen
const SETUP_GRID=([withPower])=>{const G=__game,es=G.entities();
  for(const e of es) if(e.owner===0&&e.kind==='b'&&e.type!=='hq') e.hp=0; G.killDead();
  const hq=es.find(e=>e.owner===0&&e.type==='hq'), x=hq.tx, y=hq.ty;
  G.addBuilding('barracks',x+4,y,0); G.addBuilding('turret',x+4,y+4,0);
  for(let i=0;i<withPower;i++) G.addBuilding('power',x-3-i*2,y+4,0);
  G.step(0.1); return hq;};

test('Energie: ohne Kraftwerk Mangel, mit genug Kraftwerken voll versorgt',async()=>{
  const {p,errs}=await game();
  const none=await p.evaluate(a=>{(new Function('return '+a))()([0]);return {low:__game.lowPower(0),g:__game.powerGrid(0)};},SETUP_GRID.toString());
  assert.strictEqual(none.low,true);
  const many=await p.evaluate(a=>{(new Function('return '+a))()([4]);return {low:__game.lowPower(0),r:__game.powerGrid(0).r};},SETUP_GRID.toString());
  assert.strictEqual(many.low,false); assert.deepStrictEqual(many.r,{production:1,defense:1,radar:1});
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Energie: Priorität bestimmt, wer bei Mangel zuerst Strom bekommt',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(a=>{const G=__game,hq=(new Function('return '+a))()([1]);
    G.addBuilding('factory',hq.tx+8,hq.ty,0); G.addBuilding('turret',hq.tx+8,hq.ty+4,0); G.step(0.05);
    const g=G.powerGrid(0); if(g.p>=g.u) return {skip:'ein Kraftwerk deckt schon alles'};
    const out={};
    for(const k of ['production','defense','radar']){ G.setPriority(0,k); G.step(0.05); out[k]={first:G.prio(0)[0],r:G.powerGrid(0).r,turret:G.turretOnline(G.entities().find(e=>e.owner===0&&e.type==='turret')),radar:G.radarOn(0)}; }
    return out;},SETUP_GRID.toString());
  assert.ok(!r.skip,r.skip);
  for(const k of ['production','defense','radar']){ assert.strictEqual(r[k].first,k); assert.strictEqual(r[k].r[k],1,k+' nicht voll versorgt'); }
  assert.strictEqual(r.defense.turret,true,'Turm bei Abwehr-Priorität offline');
  assert.strictEqual(r.radar.radar,true,'Radar bei Radar-Priorität aus');
  assert.ok(r.production.r.radar<1||r.production.r.defense<1,'bei Produktions-Priorität müsste etwas anderes leiden');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Energie: beschädigtes Kraftwerk liefert weniger, aber mindestens 30 %',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(a=>{const G=__game;(new Function('return '+a))()([1]);
    const pw=G.entities().find(e=>e.owner===0&&e.type==='power'), full=G.powerStats(0).p;
    pw.hp=pw.max*0.4; G.step(0.05); const dmg=G.powerStats(0).p;
    pw.hp=pw.max*0.1; G.step(0.05); const wreck=G.powerStats(0).p;
    return {full,dmg,wreck};},SETUP_GRID.toString());
  assert.ok(r.dmg<r.full); assert.ok(r.wreck>=Math.floor(r.full*0.3),'Mindestleistung 30 % fehlt'); assert.ok(r.wreck<=r.dmg);
  assert.deepStrictEqual(errs,[]); await p.close();
});

// ---------- KI ----------
test('KI baut ihre Basis aus und stellt Truppen auf',async()=>{
  const {p,errs}=await game();
  const b0=await own(p,1,'b'), u0=await own(p,1,'u');
  await p.evaluate(()=>__game.step(240));
  assert.ok(await own(p,1,'b')>b0+2,'zu wenige KI-Gebäude'); assert.ok(await own(p,1,'u')>u0,'keine neuen KI-Einheiten');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('KI greift nach einiger Zeit an',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(()=>{const G=__game,T=32,hq=G.entities().find(e=>e.owner===0&&e.type==='hq');let near=0;
    for(let i=0;i<60&&!near;i++){ G.step(10); near=G.entities().filter(e=>e.owner===1&&e.kind==='u'&&e.type!=='harvester'&&Math.hypot(e.x-hq.x,e.y-hq.y)<18*T).length; }
    return {near,t:Math.round(G.time),ai:G.AIS[1]&&{waves:G.AIS[1].waves,wave:G.AIS[1].wave}};});
  assert.ok(r.near>0,'kein KI-Angriff bis '+r.t+' s: '+JSON.stringify(r.ai));
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('KI sieht nur, was ihre Einheiten sehen (kein Kartenwissen)',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(()=>{const G=__game,T=32;
    const aiB=G.entities().filter(e=>e.owner===1&&e.kind==='b'), far=G.addUnit('rifle',5*T,5*T,0);
    const d=Math.min(...aiB.map(b=>Math.hypot(b.x-far.x,b.y-far.y))); G.step(0.5);
    const before=G.canSee(1,far);
    G.addUnit('rifle',far.x+40,far.y,1); G.step(0.5);
    return {d:Math.round(d/T),before,after:G.canSee(1,far)};});
  assert.ok(r.d>20,'Testeinheit zu nah an der KI-Basis');
  assert.strictEqual(r.before,false,'KI sieht eine Einheit im Nebel'); assert.strictEqual(r.after,true,'KI sieht eine Einheit direkt neben sich nicht');
  assert.deepStrictEqual(errs,[]); await p.close();
});

// ---------- Schwierigkeitsgrade ----------
test('Schwierigkeit: KI erhält Konfiguration, Wirtschaftsfaktor, Startgeld und Startarmee des Grades',async()=>{
  const r={};
  for(const d of ['easy','normal','hard']){ const {p,errs}=await game(d);
    r[d]=await p.evaluate(d=>{const G=__game,ai=G.AIS[1],c=G.DIFFS[d];
      return {cfgOk:ai.base===c&&ai.cfg.startCredits===c.startCredits&&ai.cfg.eco===c.eco,eco:G.serialize().ECO[1],wantEco:c.eco,credits:G.credits[1],start:c.startCredits,
        army:G.entities().filter(e=>e.owner===1&&e.kind==='u'&&e.type!=='harvester').length,wantArmy:c.startArmy.length};},d);
    assert.deepStrictEqual(errs,[]); await p.close(); }
  for(const d in r){ const x=r[d];
    assert.ok(x.cfgOk,d+': falsche KI-Konfiguration');
    assert.strictEqual(x.eco,x.wantEco,d+': Wirtschaftsfaktor');
    assert.ok(Math.abs(x.credits-x.start)<=x.start*0.1,d+': Startgeld '+x.credits+' statt '+x.start);
    assert.ok(x.army>=x.wantArmy,d+': Startarmee '+x.army+' statt '+x.wantArmy); }
  assert.ok(r.easy.army<r.normal.army&&r.normal.army<r.hard.army,'Startarmeen nicht gestaffelt');
});

test('Schwierigkeit: schwere KI hat nach 5 Minuten mehr Armee (Lebenspunkte) als leichte',async()=>{
  const n={};
  for(const d of ['easy','hard']){ const {p,errs}=await game(d);
    n[d]=await p.evaluate(()=>{const G=__game;G.step(300);const E=G.entities().filter(e=>e.owner===1);return {b:E.filter(e=>e.kind==='b').length,hp:E.filter(e=>e.kind==='u').reduce((s,e)=>s+e.hp,0)};});
    assert.deepStrictEqual(errs,[]); await p.close(); }
  assert.ok(n.hard.hp>n.easy.hp,'Armee: '+JSON.stringify(n));
});

// Gesamteinnahmen schwanken mit dem Bauverhalten der KI; daher wird je Grad das abgebaute Erz gegen die Credits gerechnet
test('Schwierigkeit: KI bekommt pro geliefertem Erz Credits × Wirtschaftsfaktor',async()=>{
  for(const d of ['easy','normal','hard']){ const {p,errs}=await game(d);
    const r=await p.evaluate(d=>{const G=__game;
      for(const e of G.entities()) if(e.owner===0&&e.type==='harvester') e.hp=0; G.killDead();   // nur die KI baut Erz ab
      const sum=()=>G.ore.reduce((a,v)=>a+v,0), ore0=sum(), h0=G.serialize().stats[1].harvested;
      G.step(150);
      const cargo=G.entities().filter(e=>e.owner===1&&e.type==='harvester').reduce((a,e)=>a+(e.cargo||0),0);
      return {mined:ore0-sum(),cargo,earned:G.serialize().stats[1].harvested-h0,eco:G.DIFFS[d].eco};},d);
    const delivered=r.mined-r.cargo;
    assert.ok(delivered>500,d+': zu wenig geliefert ('+delivered+')');
    assert.ok(Math.abs(r.earned-delivered*r.eco)<1,d+': '+r.earned+' Credits für '+delivered+' Erz, erwartet ×'+r.eco);
    assert.deepStrictEqual(errs,[]); await p.close(); }
});

test('Schwierigkeit: schwere KI nimmt in 4 Minuten mehr Erz ein als normale',async()=>{
  const n={};
  for(const d of ['normal','hard']){ const {p,errs}=await game(d);
    n[d]=await p.evaluate(()=>{__game.step(240);return Math.round(__game.serialize().stats[1].harvested);});
    assert.deepStrictEqual(errs,[]); await p.close(); }
  assert.ok(n.hard>n.normal,'Erz-Einnahmen: '+JSON.stringify(n));
});

// ---------- Taktische Befehle ----------
// Testfeld in Basisnähe: sichtbar, frei, abseits der KI
const FIELD=()=>{const G=__game,T=32;G.explore();const hq=G.entities().find(e=>e.owner===0&&e.type==='hq');return {T,x:(hq.tx+12)*T+16,y:(hq.ty+8)*T+16,tx:hq.tx+12,ty:hq.ty+8};};

test('Befehl Bewegen: Einheit fährt ans Ziel',async()=>{
  const {p,errs}=await game();
  const d=await p.evaluate(f=>{const G=__game,F=(new Function('return '+f))()();const u=G.addUnit('tank',F.x,F.y,0);
    G.issueMove([u],F.tx+6,F.ty); G.step(15); return Math.hypot(u.x-((F.tx+6)*F.T+16),u.y-F.y)/F.T;},FIELD.toString());
  assert.ok(d<1.5,'Abstand zum Ziel '+d.toFixed(1)+' Felder'); assert.deepStrictEqual(errs,[]); await p.close();
});

test('Befehl Stopp: Einheit bricht die Fahrt ab',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(f=>{const G=__game,F=(new Function('return '+f))()();const u=G.addUnit('tank',F.x,F.y,0);
    G.issueMove([u],F.tx+10,F.ty); G.step(1); G.issueStop([u]); const x=u.x; G.step(5); return {moved:(u.x-F.x)/F.T,after:Math.abs(u.x-x)/F.T,path:u.path.length};},FIELD.toString());
  assert.ok(r.moved>0,'ist gar nicht losgefahren'); assert.ok(r.after<0.6,'fährt nach Stopp weiter: '+r.after); assert.strictEqual(r.path,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Befehl Position halten: Einheit bleibt stehen, schießt aber in Reichweite',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(f=>{const G=__game,F=(new Function('return '+f))()();
    const hold=G.addUnit('tank',F.x,F.y,0); G.issueHold([hold]); const range=G.UNITS.tank.range;
    G.addUnit('engineer',F.x+(range+2.5)*F.T,F.y,1); const near=G.addUnit('engineer',F.x,F.y-(range-1.5)*F.T,1);
    G.step(8); return {d:Math.hypot(hold.x-F.x,hold.y-F.y)/F.T,flag:(G.orderOf(hold)||{}).k==='hold',nearDead:!G.entities().includes(near)};},FIELD.toString());
  assert.strictEqual(r.flag,true); assert.ok(r.d<0.5,'haltende Einheit ist losgefahren: '+r.d.toFixed(1));
  assert.ok(r.nearDead,'Gegner in Reichweite wurde nicht bekämpft'); assert.deepStrictEqual(errs,[]); await p.close();
});

test('Befehl Angriffsbewegung: Einheit bekämpft Gegner unterwegs und erreicht das Ziel',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(f=>{const G=__game,F=(new Function('return '+f))()();
    const us=[0,1].map(i=>G.addUnit('tank',F.x,F.y+i*F.T,0)), foe=G.addUnit('rifle',F.x+5*F.T,F.y,1);
    G.issueAttackMove(us,F.tx+12,F.ty); G.step(40);
    return {foeDead:!G.entities().includes(foe),d:Math.min(...us.map(u=>Math.hypot(u.x-((F.tx+12)*F.T+16),u.y-F.y)/F.T))};},FIELD.toString());
  assert.ok(r.foeDead,'Gegner unterwegs nicht bekämpft'); assert.ok(r.d<3,'Ziel nicht erreicht: '+r.d.toFixed(1));
  assert.deepStrictEqual(errs,[]); await p.close();
});
