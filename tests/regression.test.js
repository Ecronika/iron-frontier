// Regressionstests für Version 0.2 (Befunde aus dem Review). Start: node --test tests/*.test.js
const {test,before,after}=require('node:test');
const assert=require('node:assert');
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser.close();});

// Neue Seite, Spiel auf „Normal“ gestartet (fester Zufallswert); sammelt JS-Fehler
async function game(diff='normal'){
  const p=await browser.newPage({viewport:{width:1400,height:850}}), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(200);
  await p.evaluate(()=>__game.setSeed(1234));
  await p.click(`[data-d=${diff}]`); if(await p.isVisible('#bgo').catch(()=>false)) await p.click('#bgo');
  return {p,errs};
}
// Testfeld in Basisnähe: erkundet, frei, abseits der KI
const FIELD=()=>{const G=__game,T=32;G.explore();const hq=G.entities().find(e=>e.owner===0&&e.type==='hq');return {G,T,hq,tx:hq.tx+12,ty:hq.ty+8};};
const run=(p,fn,arg)=>p.evaluate(([f,fn,arg])=>(new Function('F','arg','return ('+fn+')(F,arg)'))((new Function('return '+f))()(),arg),[FIELD.toString(),fn.toString(),arg]);

test('Eroberung während eines laufenden Angriffs: kein weiterer eigener Schaden, auch nicht durch Geschosse im Flug',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const b=G.addBuilding('power',tx,ty,1); b.hp=250;
    const rk=G.addUnit('rocket',(tx-4)*T,(ty+1)*T,0), rf=G.addUnit('rifle',(tx-3)*T,(ty+2)*T,0);
    G.order(rk,'attack',b); G.order(rf,'attack',b);
    for(let i=0;i<300&&!G.projCount();i++) G.step(1/G.SIM_HZ);
    const inFlight=G.projCount();
    G.order(G.addUnit('engineer',tx*T-8,(ty+1)*T,0),'capture',b); G.step(1/G.SIM_HZ);
    const owner=b.owner, hp=b.hp; G.step(5);
    return {inFlight,owner,hp,hpAfter:b.hp,dead:!!b.dead,targets:[rk.attack===b,rf.attack===b],captured:G.stats[0].captured,combat:G.lastCombat()};});
  assert.ok(r.inFlight>0,'kein Geschoss im Flug – Test prüft den Fall nicht');
  assert.strictEqual(r.owner,0,'Eroberung hat nicht stattgefunden');
  assert.strictEqual(r.dead,false); assert.strictEqual(r.hpAfter,r.hp,'eigenes Gebäude nimmt Schaden: '+r.hp+' → '+r.hpAfter);
  assert.deepStrictEqual(r.targets,[false,false],'Einheiten zielen weiter auf das eigene Gebäude');
  assert.strictEqual(r.captured,1,'Eroberungsstatistik nicht erhöht');
  assert.ok(r.combat>0,'Schüsse aktualisieren die Kampfmusik nicht (lastCombat '+r.combat+')');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Raffinerie bauen und wieder verkaufen bringt keinen Preisvorteil gegenüber einem Sammler aus der Fabrik',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,hq}=F;
    G.addBuilding('power',hq.tx-4,hq.ty,0); G.step(0.1);
    const c0=G.credits[0]; G.enqueue('refinery',0);
    for(let i=0;i<60&&!G.prod[0].building.some(q=>q.ready);i++) G.step(1);
    let ref=null; for(let rr=3;rr<12&&!ref;rr++)for(let dy=-rr;dy<=rr&&!ref;dy++)for(let dx=-rr;dx<=rr&&!ref;dx++) if(G.canPlace('refinery',hq.tx+dx,hq.ty+dy,0)) ref=G.placeBuilding('refinery',hq.tx+dx,hq.ty+dy,0);
    const harv=G.entities().filter(e=>e.owner===0&&e.type==='harvester');
    harv.forEach(h=>G.issueStop([h])); // nichts abbauen, damit nur Kauf und Verkauf zählen
    G.sellBuilding(ref);
    return {placed:!!ref,harv:harv.length,net:c0-G.credits[0],fab:G.UNITS.harvester.cost};});
  assert.ok(r.placed,'Raffinerie nicht platziert'); assert.strictEqual(r.harv,1,'kein Sammler geliefert');
  assert.ok(r.net>=r.fab,'Sammler über Raffinerie-Verkauf für '+r.net+' statt mindestens '+r.fab);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wartung: alle Fahrzeugtypen folgen dem Befehl zur Waffenfabrik und werden repariert, Infanterie nicht',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F; G.credits[0]=5000;
    const fac=G.addBuilding('factory',tx,ty,0), types=['harvester','tank','ltank','artillery','raider'];
    const us=types.map((k,i)=>{ const u=G.addUnit(k,(tx-6)*T,(ty+i)*T,0); u.hp=u.max*0.5; return u; });
    const inf=G.addUnit('rifle',(tx-6)*T,(ty+6)*T,0);
    const chosen=G.serviceUnits([...us,inf],fac); G.issueService(chosen,fac); G.step(20);
    return {chosen:chosen.map(u=>u.type),healed:us.map(u=>u.type+':'+(u.hp>u.max*0.5))};});
  assert.deepStrictEqual(r.chosen,['harvester','tank','ltank','artillery','raider']);
  for(const h of r.healed) assert.ok(h.endsWith('true'),'nicht repariert: '+h);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Feste Simulationsfrequenz: gleiche Wirtschaft bei 30, 60 und 144 Bildern pro Sekunde',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(()=>{const G=__game; G.step(20); const s=JSON.stringify(G.serialize()), out={};
    for(const fps of [30,60,144]){ G.deserialize(JSON.parse(s)); const t0=G.tick; let frames=0;
      while(G.tick<t0+90*G.SIM_HZ&&frames<100000){ G.advance(1/fps); frames++; }
      const st=G.serialize(); out[fps]={ticks:G.tick-t0,frames,credits:st.credits.map(Math.round),harvested:st.stats.map(x=>Math.round(x.harvested)),ore:st.ore.reduce((a,v)=>a+v,0)}; }
    return out;});
  assert.ok(r[30].frames<r[144].frames);
  for(const fps of [60,144]){ const {frames,...a}=r[fps], {frames:f30,...b}=r[30]; assert.deepStrictEqual(a,b,fps+' FPS weicht von 30 FPS ab'); }
  assert.ok(r[60].harvested[1]>0,'KI hat nichts abgebaut');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Speichern mitten im Gefecht: Fortsetzung nach dem Laden verläuft identisch',async()=>{
  const p=await browser.newPage(), errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(200);
  const r=await p.evaluate(()=>{const G=__game,T=32; G.setSeed(4242); G.startGame('hard','hard','grenzland',['pakt','schwarm']);
    G.step(150);
    for(let i=0;i<4;i++){ G.addUnit('artillery',(30+i)*T,40*T,0); G.addUnit('rocket',(31+i)*T,41*T,0); G.addUnit('ltank',(38+i)*T,40*T,1); G.addUnit('raider',(38+i)*T,42*T,1); }
    for(let i=0;i<300&&!G.projCount();i++) G.step(1/G.SIM_HZ);
    const strip=st=>{ delete st.saved; return JSON.stringify(st); };
    const s=JSON.stringify(G.serialize()), proj=G.projCount();
    G.step(60); const a=strip(G.serialize());
    G.deserialize(JSON.parse(s)); G.step(60); const b=strip(G.serialize());
    const A=JSON.parse(a), B=JSON.parse(b); return {proj,same:a===b,diff:Object.keys(A).filter(k=>JSON.stringify(A[k])!==JSON.stringify(B[k]))};});
  assert.ok(r.proj>0,'kein Geschoss im Flug beim Speichern');
  assert.ok(r.same,'Abweichung nach dem Laden in: '+r.diff.join(', '));
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Sichtregeln: erkundetes Gebäude ohne aktuelle Sicht wird nicht automatisch beschossen, manueller Befehl geht',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const art=G.addUnit('artillery',(tx-7)*T+16,(ty+1)*T,0), b=G.addBuilding('power',tx,ty,1); b.seen=true; G.step(0.5);
    const visible=G.canSee(0,b); const hp0=b.hp; G.step(8); const auto=b.hp;
    G.order(art,'attack',b); G.step(10);
    return {visible,hp0,auto,manual:b.hp};});
  assert.strictEqual(r.visible,false,'Gebäude ist doch sichtbar – Testaufbau prüfen');
  assert.strictEqual(r.auto,r.hp0,'Haubitze schießt ohne Sicht automatisch');
  assert.ok(r.manual<r.auto,'manueller Angriff auf bekanntes Gebäude nicht möglich');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Produktionsgebäude während der Produktion verlieren: Auftrag läuft nach dem Wiederaufbau weiter',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,tx,ty}=F; G.credits[0]=5000;
    G.addBuilding('power',tx-4,ty,0); G.addBuilding('power',tx-4,ty+3,0); G.addBuilding('refinery',tx,ty+5,0);
    let fac=G.addBuilding('factory',tx,ty,0); G.enqueue(G.FACTIONS[G.FACTION[0]].tank,0); G.step(3);
    fac.hp=0; G.killDead(); G.step(3); const status=G.prod[0].vehicle[0]&&G.prod[0].vehicle[0].status;
    G.addBuilding('factory',tx,ty,0); const n0=G.entities().filter(e=>e.owner===0&&e.kind==='u').length; G.step(20);
    return {status,queue:G.prod[0].vehicle.length,built:G.entities().filter(e=>e.owner===0&&e.kind==='u').length-n0};});
  assert.strictEqual(r.status,'nobld'); assert.strictEqual(r.queue,0,'Warteschlange hängt'); assert.ok(r.built>=1,'Panzer nicht gebaut');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Raffinerie während der Rückfahrt verlieren: Sammler fährt zur anderen Raffinerie',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,hq}=F;
    G.addBuilding('power',hq.tx-4,hq.ty,0); G.addBuilding('power',hq.tx-4,hq.ty+3,0);
    const a=G.addBuilding('refinery',hq.tx+14,hq.ty,0), b=G.addBuilding('refinery',hq.tx,hq.ty+6,0);
    const h=G.addUnit('harvester',(hq.tx+8)*T,(hq.ty+4)*T,0); h.cargo=500; h.state='return'; G.step(0.5);
    const dock=h.dock===a?'a':h.dock===b?'b':null; const lost=h.dock; lost.hp=0; G.killDead();
    const c0=G.credits[0]; G.step(30);
    return {dock,cargo:h.cargo,gain:G.credits[0]-c0};});
  assert.ok(r.dock,'Sammler war nicht unterwegs zu einer Raffinerie');
  assert.ok(r.gain>=500,'Ladung nicht an der anderen Raffinerie abgeliefert (+'+r.gain+')');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('KI: baut Sammler nur bis zum Ziel je Raffinerie nach; nach Raffinerieverlust bleibt der Bestand, aber ohne Nachbau',async()=>{
  const {p,errs}=await game('hard');
  const r=await p.evaluate(()=>{const G=__game,cfg=G.AIS[1].cfg,own=t=>G.entities().filter(e=>e.owner===1&&e.type===t);
    const queued=()=>G.prod[1].vehicle.some(i=>i.type==='harvester'); let over=null, max=0;
    for(let t=0;t<300;t+=5){ G.step(5); const goal=Math.ceil(own('refinery').length*cfg.harvPerRef), h=own('harvester').length+own('refinery').filter(x=>x.pendingHarv).length;
      max=Math.max(max,h); if(h>=goal&&queued()&&!over) over={t,goal,h}; }
    // eine Raffinerie verlieren, wenn das Ziel erreicht ist
    const refs=own('refinery'); let after=null;
    if(refs.length>=2){ refs[refs.length-1].hp=0; G.killDead(); G.AIS[1].timer=0; G.step(2);
      after={h:own('harvester').length,goal:Math.ceil(own('refinery').length*cfg.harvPerRef),queued:queued()}; }
    return {over,max,after};});
  assert.strictEqual(r.over,null,'baut Sammler über das Ziel hinaus nach: '+JSON.stringify(r.over));
  assert.ok(r.max>=2,'KI baut kaum Sammler: '+r.max);
  assert.ok(r.after,'KI hatte keine zwei Raffinerien');
  assert.ok(r.after.h>r.after.goal,'Testaufbau: Bestand sollte nach dem Verlust über dem Ziel liegen');
  assert.strictEqual(r.after.queued,false,'KI baut trotz überzähliger Sammler nach');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Zielherkunft: nach verlorenem manuellem Ziel gilt ein automatisch gewähltes Gebäude nicht als Befehl',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const u=G.addUnit('tank',tx*T,ty*T,0), far=G.addUnit('rifle',(tx+11)*T,ty*T,1), b=G.addBuilding('power',tx,ty+3,1);
    G.order(u,'attack',far); far.x=(tx+30)*T; G.step(0.2); // manuelles Ziel weit außer Sicht
    return {target:u.attack===b?'gebaeude':u.attack===far?'altes Ziel':String(u.attack&&u.attack.type),ordered:(G.orderOf(u)||{}).k==='attack'};});
  assert.strictEqual(r.target,'gebaeude','Einheit hat kein neues Ziel gewählt');
  assert.strictEqual(r.ordered,false,'automatisch gewähltes Gebäude gilt als manueller Befehl');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('KI-Wartung ist exklusiv: Angriffsmarsch wird verworfen, nach Fabrikverlust endet die Wartung',async()=>{
  const {p,errs}=await game('hard');
  const r=await p.evaluate(()=>{const G=__game,T=32,ai=G.AIS[1],hq=G.entities().find(e=>e.owner===1&&e.type==='hq');
    let fac=null; for(let rr=4;rr<14&&!fac;rr++)for(let dy=-rr;dy<=rr&&!fac;dy++)for(let dx=-rr;dx<=rr&&!fac;dx++) if(G.canPlace('factory',hq.tx-dx,hq.ty-dy,1)) fac=G.addBuilding('factory',hq.tx-dx,hq.ty-dy,1);
    const u=G.addUnit(G.FACTIONS[G.FACTION[1]].tank,hq.x-12*T,hq.y-12*T,1); G.command(u,{k:'raid',x:10,y:10}); u.hp=u.max*0.3;
    ai.timer=0; G.step(1/G.SIM_HZ);
    const goal=u.path.length?u.path[u.path.length-1]:null, d0=Math.hypot(u.x-fac.x,u.y-fac.y);
    const kind=()=>(G.orderOf(u)||{}).k, s1={order:kind(),queue:u.orders.length,goalNearFac:!!goal&&Math.hypot(goal[0]*T-fac.x,goal[1]*T-fac.y)<4*T};
    G.step(4); const closer=Math.hypot(u.x-fac.x,u.y-fac.y)<d0, stillServ=kind()==='service';
    fac.hp=0; G.killDead(); ai.timer=0; G.step(1/G.SIM_HZ);
    return {s1,closer,stillServ,afterLoss:kind()==='service',pathAfter:u.path.length};});
  assert.deepStrictEqual(r.s1,{order:'service',queue:1,goalNearFac:true},'Wartungsauftrag nicht exklusiv');
  assert.ok(r.closer&&r.stillServ,'Fahrzeug fährt nicht zur Fabrik');
  assert.strictEqual(r.afterLoss,false,'Wartung läuft nach Verlust der Fabrik weiter');
  assert.strictEqual(r.pathAfter,0,'veralteter Weg zur verlorenen Fabrik bleibt bestehen');
  assert.deepStrictEqual(errs,[]); await p.close();
});

// Zwei KI-Fabriken an verschiedenen Stellen der KI-Basis, Fahrzeug weit davor
const AI_TWO_FACS=()=>{const G=__game,T=32,ai=G.AIS[1],hq=G.entities().find(e=>e.owner===1&&e.type==='hq'),facs=[];
  for(const sx of [1,-1]){ let f=null; for(let rr=4;rr<16&&!f;rr++)for(let dy=-rr;dy<=rr&&!f;dy++)for(let dx=-rr;dx<=rr&&!f;dx++){ const x=hq.tx-sx*dx-(sx<0?6:0), y=hq.ty-dy; if(G.canPlace('factory',x,y,1)&&!facs.some(o=>Math.abs(o.tx-x)<5&&Math.abs(o.ty-y)<5)) f=G.addBuilding('factory',x,y,1); } facs.push(f); }
  const u=G.addUnit(G.FACTIONS[G.FACTION[1]].tank,hq.x-14*T,hq.y-14*T,1); u.hp=u.max*0.3; ai.timer=0; G.step(1/G.SIM_HZ);
  return {G,T,ai,facs,u};};

test('KI-Wartung: fällt die zugewiesene Fabrik weg, fährt das Fahrzeug zur anderen und wird dort repariert',async()=>{
  const {p,errs}=await game('hard');
  const r=await p.evaluate(f=>{const {G,T,ai,facs,u}=(new Function('return '+f))()();
    const first=G.orderOf(u).t, other=facs.find(x=>x!==first); G.step(2);
    first.hp=0; G.killDead(); ai.timer=0; G.step(1/G.SIM_HZ);
    const goal=u.path[u.path.length-1], hp0=u.hp, sw=(G.orderOf(u)||{}).t===other; G.step(25);
    return {two:facs.filter(Boolean).length,assigned:!!first,switched:sw,goalNear:!!goal&&Math.hypot(goal[0]*T-other.x,goal[1]*T-other.y)<4*T,hp0,hp:u.hp,max:u.max};},AI_TWO_FACS.toString());
  assert.strictEqual(r.two,2,'Testaufbau: zwei Fabriken'); assert.ok(r.assigned,'keine Fabrik zugewiesen');
  assert.ok(r.switched&&r.goalNear,'Wartungsziel nicht auf die zweite Fabrik umgestellt');
  assert.ok(r.hp>r.hp0,'Fahrzeug wird an der zweiten Fabrik nicht repariert ('+Math.round(r.hp)+'/'+r.max+')');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('KI-Wartung: Fahrzeug in Reparatur nimmt keine automatischen Aufträge an und bleibt an der Fabrik',async()=>{
  const {p,errs}=await game('hard');
  const r=await p.evaluate(f=>{const {G,T,u}=(new Function('return '+f))()();
    for(let i=0;i<40&&u.path.length;i++) G.step(1); const fac=G.orderOf(u).t, arrived=!u.path.length, queue=u.orders.length;
    const foe=G.addUnit('rifle',u.x+3*T,u.y,0); G.step(4); // Gegner schießt auf das wartende Fahrzeug
    return {arrived,queue,servicing:(G.orderOf(u)||{}).k==='service',attack:!!u.attack,dist:G.UNITS&&(Math.max(0,Math.hypot(u.x-fac.x,u.y-fac.y)-fac.w*T/2)/T),foeHit:foe.hp<foe.max,hit:!!u.lastHit};},AI_TWO_FACS.toString());
  assert.ok(r.arrived,'Fahrzeug nicht an der Fabrik angekommen'); assert.strictEqual(r.queue,1,'Testaufbau: genau ein Wartungsauftrag erwartet');
  assert.ok(r.hit,'Testaufbau: Fahrzeug wurde nicht beschossen');
  assert.strictEqual(r.servicing,true); assert.strictEqual(r.attack,false,'wartendes Fahrzeug hat einen Angriffsauftrag angenommen');
  assert.ok(r.dist<2.5,'Fahrzeug hat den Wartungsbereich verlassen ('+r.dist.toFixed(1)+' Felder)');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Ältere Spielstände ohne Zufallszustand laden reproduzierbar',async()=>{
  const {p,errs}=await game();
  const same=await p.evaluate(()=>{const G=__game; G.step(30); const st=G.serialize();
    for(const k of ['simSeed','fogT','vis','visAI','lastUnitAlarm','noOre']) delete st[k];
    st.ais.forEach(a=>a&&delete a.lastRaid); const old=JSON.stringify(st), run=()=>{ G.deserialize(JSON.parse(old)); G.step(30); const x=G.serialize(); delete x.saved; return JSON.stringify(x); };
    return run()===run();});
  assert.ok(same,'zweimaliges Laden desselben alten Spielstands verläuft unterschiedlich');
  assert.deepStrictEqual(errs,[]); await p.close();
});
