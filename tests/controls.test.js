// Tests für Version 0.3.0: Auftragsverwaltung, Wegpunkte, Auswahl, Mauszeiger. Start: node --test tests/*.test.js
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
// Testfeld in Basisnähe: erkundet, frei, abseits der KI
const FIELD=()=>{const G=__game,T=32;G.explore();const hq=G.entities().find(e=>e.owner===0&&e.type==='hq');return {G,T,hq,tx:hq.tx+12,ty:hq.ty+8};};
const run=(p,fn,arg)=>p.evaluate(([f,fn,arg])=>(new Function('F','arg','return ('+fn+')(F,arg)'))((new Function('return '+f))()(),arg),[FIELD.toString(),fn.toString(),arg]);
// Weltkoordinaten (Pixel) → Bildschirmposition auf der Zeichenfläche
async function screen(p,wx,wy){
  const box=await p.locator('#game').boundingBox(), cam=await p.evaluate(()=>({x:__game.cam.x,y:__game.cam.y}));
  return [box.x+wx-cam.x,box.y+wy-cam.y];
}

test('Warteschlange: Wegpunkte werden nacheinander abgefahren, danach bleibt kein Auftrag und kein Weg',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const u=G.addUnit('tank',tx*T+16,ty*T+16,0);
    G.issueMove([u],tx+4,ty,false); G.issueMove([u],tx+4,ty+4,true); G.issueMove([u],tx,ty+4,true);
    const queued=u.orders.map(o=>o.k+':'+o.x+','+o.y);
    const seen=[]; for(let i=0;i<40*G.SIM_HZ&&u.orders.length;i++){ G.step(1/G.SIM_HZ); const t=[Math.floor(u.x/T),Math.floor(u.y/T)]; const k=t.join(','); if(seen[seen.length-1]!==k) seen.push(k); }
    const hit=w=>seen.indexOf(w), at=[Math.floor(u.x/T),Math.floor(u.y/T)];
    return {queued,order:[hit((tx+4)+','+ty),hit((tx+4)+','+(ty+4)),hit(tx+','+(ty+4))],at,goal:[tx,ty+4],left:u.orders.length,path:u.path.length,attack:u.attack};});
  assert.deepStrictEqual(r.queued.map(s=>s.split(':')[0]),['move','move','move']);
  assert.ok(r.order.every(i=>i>=0)&&r.order[0]<r.order[1]&&r.order[1]<r.order[2],'Wegpunkte nicht in Reihenfolge erreicht: '+r.order);
  assert.deepStrictEqual(r.at,r.goal); assert.strictEqual(r.left,0); assert.strictEqual(r.path,0); assert.strictEqual(r.attack,null);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Ein neuer Auftrag ohne Umschalt ersetzt die Warteschlange, mit Umschalt wird angehängt',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const u=G.addUnit('tank',tx*T+16,ty*T+16,0);
    G.issueMove([u],tx+6,ty,false); G.issueMove([u],tx+6,ty+6,true); const a=u.orders.length;
    G.issueAttackMove([u],tx,ty+6,true); const b=u.orders.map(o=>o.k);
    G.issueMove([u],tx+2,ty+2,false); const c=u.orders.map(o=>o.k+':'+o.x+','+o.y);
    G.issueHold([u],false); G.issueMove([u],tx+3,ty,true); const d=u.orders.map(o=>o.k); // hinter „Stellung halten“ wird ersetzt
    return {a,b,c,d,goal:'move:'+(tx+2)+','+(ty+2)};});
  assert.strictEqual(r.a,2); assert.deepStrictEqual(r.b,['move','move','amove']);
  assert.deepStrictEqual(r.c,[r.goal]); assert.deepStrictEqual(r.d,['move']);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Automatische Reaktionen: Einheit mit Bewegungsauftrag schießt nicht zurück, untätige Einheit schon',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const mover=G.addUnit('tank',tx*T+16,ty*T+16,0), idle=G.addUnit('tank',tx*T+16,(ty+3)*T+16,0);
    G.issueMove([mover],tx+20,ty,false);
    const foe=G.addUnit('rifle',(tx+2)*T,(ty+1)*T,1); G.issueHold([foe]);
    G.step(1.5);
    return {moverOrder:(G.orderOf(mover)||{}).k,moverAttack:!!mover.attack,idleAttack:idle.attack===foe||!!foe.dead,moverHit:!!mover.lastHit};});
  assert.strictEqual(r.moverOrder,'move','Bewegungsauftrag wurde unterbrochen');
  assert.strictEqual(r.moverAttack,false,'Einheit mit Bewegungsauftrag hat ein Ziel angenommen');
  assert.ok(r.idleAttack,'untätige Einheit reagiert nicht');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Angriffsauftrag endet mit dem Ziel und startet den nächsten Auftrag der Warteschlange',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const u=G.addUnit('tank',tx*T+16,ty*T+16,0), foe=G.addUnit('engineer',(tx+3)*T,ty*T,1);
    G.order(u,'attack',foe); G.issueMove([u],tx,ty+5,true);
    const first=(G.orderOf(u)||{}).k; foe.hp=1;
    for(let i=0;i<5*G.SIM_HZ&&!foe.dead;i++) G.step(1/G.SIM_HZ);
    G.step(1/G.SIM_HZ); const after=(G.orderOf(u)||{}).k, attack=u.attack; G.step(10);
    return {first,dead:!!foe.dead,after,attack,left:u.orders.length,at:[Math.floor(u.x/T),Math.floor(u.y/T)],goal:[tx,ty+5]};});
  assert.strictEqual(r.first,'attack'); assert.ok(r.dead,'Ziel nicht zerstört');
  assert.strictEqual(r.after,'move','Folgeauftrag nicht gestartet'); assert.strictEqual(r.attack,null,'veraltetes Ziel bleibt bestehen');
  assert.strictEqual(r.left,0); assert.deepStrictEqual(r.at,r.goal);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Speichern: aktive und wartende Aufträge samt Zielverweisen bleiben erhalten',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const u=G.addUnit('tank',tx*T+16,ty*T+16,0), b=G.addBuilding('power',tx+8,ty,1);
    G.issueMove([u],tx+3,ty+3,false); G.order(u,'attack',b,true); G.issueAttackMove([u],tx,ty+6,true);
    const st=JSON.parse(JSON.stringify(G.serialize())); G.deserialize(st);
    const v=G.entities().find(e=>e.id===u.id), bb=G.entities().find(e=>e.id===b.id);
    return {kinds:v.orders.map(o=>o.k),ref:v.orders[1].t===bb,ver:st.ver};});
  assert.deepStrictEqual(r.kinds,['move','attack','amove']); assert.ok(r.ref,'Angriffsziel nach dem Laden nicht aufgelöst');
  assert.strictEqual(r.ver,2);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Spielstand der Version 1: alte Zustandsfelder werden in Aufträge umgewandelt',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const a=G.addUnit('tank',tx*T+16,ty*T+16,0), h=G.addUnit('tank',(tx+2)*T+16,ty*T+16,0), b=G.addBuilding('power',tx+8,ty,1);
    const st=JSON.parse(JSON.stringify(G.serialize())); st.ver=1;
    for(const e of st.entities) if(e.kind==='u') delete e.orders;
    const ea=st.entities.find(e=>e.id===a.id), eh=st.entities.find(e=>e.id===h.id);
    ea.attack={__id:b.id}; ea.ordered=true; ea.forced=false; eh.hold=true;
    G.deserialize(st); const A=G.entities().find(e=>e.id===a.id), H=G.entities().find(e=>e.id===h.id);
    G.step(0.5);
    return {a:A.orders.map(o=>o.k),target:A.orders[0]&&A.orders[0].t.id===b.id,h:H.orders.map(o=>o.k),stale:['ordered','forced','hold'].filter(k=>k in A||k in H)};});
  assert.deepStrictEqual(r.a,['attack']); assert.ok(r.target); assert.deepStrictEqual(r.h,['hold']); assert.deepStrictEqual(r.stale,[]);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Bedienung: Doppelklick wählt alle Einheiten des Typs im Bild, Typauswahl in der Liste, Umschalt+Rechtsklick hängt Wegpunkte an',async()=>{
  const {p,errs}=await game();
  const ids=await run(p,F=>{const {G,T,tx,ty}=F; G.setPause(true);
    const tanks=[0,1,2].map(i=>G.addUnit('artillery',(tx+i*2)*T+16,ty*T+16,0)), rifles=[0,1].map(i=>G.addUnit('rifle',(tx+i*2)*T+16,(ty+3)*T+16,0));
    G.cam.x=tx*T-400; G.cam.y=ty*T-300; G.setPause(false); G.select([]);
    return {t:tanks.map(u=>[u.id,u.x,u.y]),r:rifles.map(u=>[u.id,u.x,u.y]),tx,ty,T};});
  const [x0,y0]=await screen(p,ids.t[0][1],ids.t[0][2]);
  await p.mouse.dblclick(x0,y0);
  const sel1=await p.evaluate(()=>__game.selCount());
  // Rahmen um alle fünf, dann über die Liste nur Panzer
  const [ax,ay]=await screen(p,(ids.tx-1)*ids.T,(ids.ty-1)*ids.T), [bx,by]=await screen(p,(ids.tx+6)*ids.T,(ids.ty+5)*ids.T);
  await p.mouse.move(ax,ay); await p.mouse.down(); await p.mouse.move(bx,by,{steps:4}); await p.mouse.up();
  await p.waitForTimeout(150); const sel5=await p.evaluate(()=>__game.selCount());
  await p.locator('#info .tsel[data-t="u:artillery"]').dispatchEvent('mousedown');
  const selT=await p.evaluate(()=>__game.selCount());
  await p.keyboard.down('Shift');
  const [m1x,m1y]=await screen(p,(ids.tx+2)*ids.T+16,(ids.ty+8)*ids.T+16), [m2x,m2y]=await screen(p,(ids.tx+8)*ids.T+16,(ids.ty+8)*ids.T+16);
  await p.mouse.click(m1x,m1y,{button:'right'}); await p.mouse.click(m2x,m2y,{button:'right'});
  await p.keyboard.up('Shift');
  const q=await p.evaluate(id=>__game.entities().find(e=>e.id===id).orders.map(o=>o.k),ids.t[0][0]);
  assert.strictEqual(sel1,3,'Doppelklick sollte 3 Haubitzen wählen'); assert.ok(sel5>=5,'Rahmenauswahl: '+sel5); assert.strictEqual(selT,3,'Typauswahl aus der Gruppe');
  assert.deepStrictEqual(q,['move','move'],'Umschalt+Rechtsklick hat keine Wegpunkte angehängt');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Mauszeiger passen sich an: bewegen, angreifen, erobern, abbauen, Wartung',async()=>{
  const {p,errs}=await game();
  const s=await run(p,F=>{const {G,T,tx,ty,hq}=F; G.setPause(true);
    const tank=G.addUnit('tank',tx*T+16,ty*T+16,0), eng=G.addUnit('engineer',(tx+1)*T+16,ty*T+16,0), foe=G.addBuilding('power',tx+5,ty,1); foe.hp=foe.max*0.4; foe.seen=true;
    const fac=G.addBuilding('factory',tx,ty+4,0);
    let oreT=null; for(let r=1;r<40&&!oreT;r++)for(let dy=-r;dy<=r&&!oreT;dy++)for(let dx=-r;dx<=r;dx++){ const x=tx+dx,y=ty+dy; if(G.ore[y*80+x]>0&&x>0){oreT=[x,y];break;} }
    G.cam.x=tx*T-400; G.cam.y=ty*T-300;
    const c=(x,y)=>G.contextAction(x,y);
    G.select([tank]); const move=c(tx+2,ty+2), attack=c(tx+5,ty);
    G.select([eng]); const capture=c(tx+5,ty); foe.hp=foe.max; const sabotage=c(tx+5,ty);
    G.select([tank]); const service=c(tx+1,ty+4);
    const h=G.addUnit('harvester',tx*T,ty*T,0); G.select([h]); const harvest=oreT?G.contextAction(oreT[0],oreT[1]):'kein Erz';
    G.select([tank]); G.setPause(false);
    return {move,attack,capture,sabotage,service,harvest,fx:(tx+5)*T+16,fy:ty*T+16};});
  assert.deepStrictEqual(s,{...s,move:'move',attack:'attack',capture:'capture',sabotage:'sabotage',service:'service',harvest:'harvest'});
  // tatsächlicher CSS-Mauszeiger über dem feindlichen Gebäude
  const [x,y]=await screen(p,s.fx,s.fy); await p.mouse.move(x,y); await p.waitForTimeout(150);
  const cur=await p.evaluate(()=>({k:__game.cursor(),css:document.getElementById('game').style.cursor}));
  assert.strictEqual(cur.k,'attack'); assert.ok(cur.css.startsWith('url("data:image/svg+xml'),'kein eigener Mauszeiger: '+cur.css);
  assert.deepStrictEqual(errs,[]); await p.close();
});

// ===== Regressionstests zum Review von Version 0.3.0 =====

test('Wartendes Angriffsziel wird vorher zerstört: Auftrag wird übersprungen, keine doppelte Statistik, Neubau bleibt belegt',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const b=G.addBuilding('power',tx+6,ty+4,1); b.hp=1; b.seen=true;
    const a=G.addUnit('rifle',tx*T+16,ty*T+16,0); // Sofortwaffe: Schaden ohne Geschoss
    G.issueMove([a],tx+5,ty+7,false); G.order(a,'attack',b,true); G.issueMove([a],tx+2,ty+8,true);
    const k=G.addUnit('tank',(tx+3)*T+16,(ty+4)*T+16,0); G.order(k,'attack',b);
    for(let i=0;i<5*G.SIM_HZ&&!b.dead;i++) G.step(1/G.SIM_HZ);
    const dead=!!b.dead, nb=G.addBuilding('power',tx+6,ty+4,0); // eigener Neubau, damit ihn niemand angreift
    G.step(15);
    return {dead,bKilled:G.stats[0].bKilled,bLost:G.stats[1].bLost,occ:G.occAt(tx+6,ty+4),nb:nb.id,nbAlive:G.entities().includes(nb),orders:a.orders.length,attack:a.attack===b,at:[Math.floor(a.x/T),Math.floor(a.y/T)],goal:[tx+2,ty+8]};});
  assert.ok(r.dead,'Testaufbau: Gebäude nicht zerstört');
  assert.strictEqual(r.bKilled,1); assert.strictEqual(r.bLost,1);
  assert.strictEqual(r.occ,r.nb,'Kartenbelegung des Neubaus verloren'); assert.ok(r.nbAlive,'Neubau wurde beschädigt oder entfernt');
  assert.strictEqual(r.attack,false); assert.strictEqual(r.orders,0); assert.deepStrictEqual(r.at,r.goal,'Folgeauftrag nach dem übersprungenen nicht ausgeführt');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Mehrere ungültige Folgeaufträge: der nächste gültige startet',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const b1=G.addBuilding('power',tx+8,ty,1), b2=G.addBuilding('power',tx+8,ty+4,1), u=G.addUnit('tank',tx*T+16,ty*T+16,0);
    G.issueMove([u],tx+2,ty,false); G.order(u,'attack',b1,true); G.order(u,'attack',b2,true); G.issueMove([u],tx,ty+6,true);
    G.removeEntity(b1); G.removeEntity(b2);
    for(let i=0;i<10*G.SIM_HZ&&(G.orderOf(u)||{}).k==='move'&&u.orders.length>1;i++) G.step(1/G.SIM_HZ);
    G.step(1/G.SIM_HZ); const o=G.orderOf(u);
    return {k:o&&o.k,x:o&&o.x,y:o&&o.y,n:u.orders.length,goal:[tx,ty+6]};});
  assert.deepStrictEqual([r.k,r.x,r.y,r.n],['move',r.goal[0],r.goal[1],1]);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Erneutes Entfernen eines gelöschten Gebäudes ändert weder Statistik noch Kartenbelegung',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,tx,ty}=F;
    const b=G.addBuilding('power',tx,ty,1); G.removeEntity(b); const nb=G.addBuilding('power',tx,ty,1); G.removeEntity(b);
    return {occ:[G.occAt(tx,ty),G.occAt(tx+1,ty+1)],nb:nb.id,alive:G.entities().includes(nb),placeable:G.canPlace('power',tx,ty,1)};});
  assert.deepStrictEqual(r.occ,[r.nb,r.nb]); assert.ok(r.alive); assert.strictEqual(r.placeable,false,'Fläche gilt trotz Gebäude als frei');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Ingenieur: verschwundenes oder inzwischen intaktes Ziel verbraucht ihn nicht',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const foe=G.addBuilding('power',tx+3,ty,1); foe.hp=foe.max*0.4; foe.seen=true;
    const own=G.addBuilding('power',tx+3,ty+4,0); own.hp=own.max*0.5;
    const e1=G.addUnit('engineer',tx*T+16,ty*T+16,0), e2=G.addUnit('engineer',tx*T+16,(ty+4)*T+16,0);
    G.issueMove([e1],tx+2,ty+1,false); G.order(e1,'capture',foe,true);
    G.issueMove([e2],tx+2,(ty+5),false); G.order(e2,'capture',own,true);
    const act=[e1.orders[1].act,e2.orders[1].act];
    G.removeEntity(foe); own.hp=own.max; G.step(10);
    return {act,alive:[G.entities().includes(e1),G.entities().includes(e2)],orders:[e1.orders.length,e2.orders.length]};});
  assert.deepStrictEqual(r.act,['capture','repair']);
  assert.deepStrictEqual(r.alive,[true,true],'Ingenieur verbraucht'); assert.deepStrictEqual(r.orders,[0,0]);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Blockierter Wegpunkt (Angriffsmarsch auf ein Gebäude): Route wird fortgesetzt statt endlos neu geplant',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const fac=G.addBuilding('factory',tx+4,ty,0), u=G.addUnit('tank',tx*T+16,ty*T+16,0);
    G.issueAttackMove([u],fac.tx+1,fac.ty+1,false); G.issueMove([u],tx,ty+7,true);
    G.step(8); const o=G.orderOf(u);
    G.step(10);
    return {after8:o&&o.k,left:u.orders.length,at:[Math.floor(u.x/T),Math.floor(u.y/T)],goal:[tx,ty+7]};});
  assert.notStrictEqual(r.after8,'amove','Angriffsmarsch hängt am blockierten Ziel');
  assert.strictEqual(r.left,0); assert.deepStrictEqual(r.at,r.goal);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wartung mit anschließender Weiterfahrt: erst vollständig repariert, dann weiter',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F; G.credits[0]=5000;
    const fac=G.addBuilding('factory',tx,ty,0), u=G.addUnit('tank',(tx-6)*T,(ty+1)*T,0); u.hp=u.max*0.2;
    G.issueService([u],fac,false); G.issueMove([u],tx-8,ty+6,true);
    let hpAtMove=null; for(let i=0;i<90*G.SIM_HZ&&u.orders.length;i++){ G.step(1/G.SIM_HZ); if(hpAtMove===null&&(G.orderOf(u)||{}).k==='move') hpAtMove=u.hp/u.max; }
    return {hpAtMove,left:u.orders.length};});
  assert.ok(r.hpAtMove>=0.999,'Weiterfahrt vor vollständiger Reparatur: '+r.hpAtMove);
  assert.strictEqual(r.left,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wegpunkt hinter „Stellung halten“ ersetzt den Halteauftrag',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const u=G.addUnit('tank',tx*T+16,ty*T+16,0);
    G.issueMove([u],tx+3,ty,false); G.issueHold([u],true); G.issueMove([u],tx+3,ty+4,true); const a=u.orders.map(o=>o.k);
    G.step(10);
    return {a,left:u.orders.length,at:[Math.floor(u.x/T),Math.floor(u.y/T)],goal:[tx+3,ty+4]};});
  assert.deepStrictEqual(r.a,['move','move']); assert.strictEqual(r.left,0); assert.deepStrictEqual(r.at,r.goal);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Angriffsmarsch-Wegpunkte nur über die Minimap: Loslassen von Umschalt beendet den Modus',async()=>{
  const {p,errs}=await game();
  await run(p,F=>{const {G,T,tx,ty}=F; const u=G.addUnit('tank',tx*T+16,ty*T+16,0); G.select([u]);});
  await p.keyboard.press('KeyF');
  const box=await p.locator('#mini').boundingBox();
  await p.keyboard.down('Shift');
  await p.mouse.click(box.x+box.width*0.3,box.y+box.height*0.3); await p.mouse.click(box.x+box.width*0.4,box.y+box.height*0.35);
  const during=await p.evaluate(()=>__game.cmdMode());
  await p.keyboard.up('Shift');
  const after=await p.evaluate(()=>__game.cmdMode()), q=await p.evaluate(()=>__game.entities().filter(e=>e.owner===0&&e.type==='tank').map(e=>e.orders.length).reduce((a,b)=>Math.max(a,b),0));
  assert.strictEqual(during,'amove'); assert.strictEqual(after,null); assert.strictEqual(q,2);
  assert.deepStrictEqual(errs,[]); await p.close();
});

// ===== Regressionstests zur zweiten Prüfung von Version 0.3.0 =====

test('Ingenieur: geplante Eroberung wird durch Reparatur ungültig, geplante Sabotage durch Beschädigung – Ingenieur bleibt erhalten',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F;
    const a=G.addBuilding('power',tx+4,ty,1), b=G.addBuilding('power',tx+4,ty+5,1); a.seen=b.seen=true;
    a.hp=a.max*0.4; b.hp=b.max*0.8;
    const e1=G.addUnit('engineer',tx*T+16,ty*T+16,0), e2=G.addUnit('engineer',tx*T+16,(ty+5)*T+16,0);
    G.issueMove([e1],tx+2,ty,false); G.order(e1,'capture',a,true);
    G.issueMove([e2],tx+2,ty+5,false); G.order(e2,'capture',b,true);
    const act=[e1.orders[1].act,e2.orders[1].act];
    a.hp=a.max*0.7; b.hp=b.max*0.4; G.step(10);
    return {act,alive:[G.entities().includes(e1),G.entities().includes(e2)],owner:[a.owner,b.owner],orders:[e1.orders.length,e2.orders.length]};});
  assert.deepStrictEqual(r.act,['capture','sabotage']);
  assert.deepStrictEqual(r.alive,[true,true],'Ingenieur für eine andere Aktion verbraucht');
  assert.deepStrictEqual(r.owner,[1,1],'Gebäude doch erobert'); assert.deepStrictEqual(r.orders,[0,0]);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wartung: blockierter Platz unter der Fabrik, Fabrik von anderer Seite erreichbar – Reparatur und Weiterfahrt',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F; G.credits[0]=5000;
    const fac=G.addBuilding('factory',tx,ty,0);
    // Unterseite der Fabrik vollständig zubauen (Wartungsplätze dort unerreichbar)
    // Fabrik 3×3; Kraftwerke unten, links und rechts: der Platz unter der Fabrik ist nur über ein Ersatzfeld außerhalb der Zone erreichbar
    const blk=[[-2,3],[0,3],[2,3],[-2,1],[3,1]].filter(([dx,dy])=>G.canPlace('power',tx+dx,ty+dy,0)).map(([dx,dy])=>G.addBuilding('power',tx+dx,ty+dy,0));
    const u=G.addUnit('tank',(tx-5)*T,(ty-3)*T,0); u.hp=u.max*0.2;
    G.issueService([u],fac,false); G.issueMove([u],tx-6,ty-5,true);
    let hpAtMove=null; for(let i=0;i<90*G.SIM_HZ&&u.orders.length;i++){ G.step(1/G.SIM_HZ); if(hpAtMove===null&&(G.orderOf(u)||{}).k==='move') hpAtMove=u.hp/u.max; }
    return {blocked:blk.length,hpAtMove,left:u.orders.length,at:[Math.floor(u.x/T),Math.floor(u.y/T)],goal:[tx-6,ty-5]};});
  assert.strictEqual(r.blocked,5,'Testaufbau: Kraftwerke nicht platziert');
  assert.ok(r.hpAtMove>=0.999,'nicht vollständig repariert: '+r.hpAtMove);
  assert.strictEqual(r.left,0); assert.deepStrictEqual(r.at,r.goal);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wartung: vollständig unerreichbare Fabrik blockiert die Warteschlange nicht dauerhaft',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F; G.credits[0]=5000;
    const fac=G.addBuilding('factory',tx,ty,0);
    // Wassergraben von drei Feldern rund um die Fabrik: kein Feld der Reparaturzone (1,5 Felder) erreichbar
    for(let y=fac.ty-3;y<=fac.ty+fac.h+2;y++) for(let x=fac.tx-3;x<=fac.tx+fac.w+2;x++) if(G.occAt(x,y)<0) G.terrain[y*80+x]=2;
    const u=G.addUnit('tank',(tx-6)*T,(ty-4)*T,0); u.hp=u.max*0.3;
    G.issueService([u],fac,false); G.issueMove([u],tx-7,ty-5,true);
    G.step(15);
    return {left:u.orders.length,at:[Math.floor(u.x/T),Math.floor(u.y/T)],goal:[tx-7,ty-5],rock:G.terrain[(fac.ty-1)*80+fac.tx],hp:u.hp/u.max};});
  assert.ok(r.rock!==0,'Testaufbau: Umgebung nicht gesperrt');
  assert.strictEqual(r.left,0,'Warteschlange hängt an der unerreichbaren Wartung'); assert.deepStrictEqual(r.at,r.goal);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wartung: nur die Oberseite der Fabrik ist erreichbar, die übrigen Felder liegen in einem abgetrennten Bereich – trotzdem Reparatur',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,tx,ty}=F; G.credits[0]=5000;
    const fac=G.addBuilding('factory',tx,ty,0), W=(x,y)=>{ if(G.occAt(x,y)<0) G.terrain[y*80+x]=2; };
    // Wasserring im Abstand 2, oben offen; obere Ecken sperren: Seiten und Unterseite (11 Felder) bilden einen abgetrennten Bereich
    for(let y=ty-2;y<=ty+4;y++) for(let x=tx-2;x<=tx+4;x++) if(Math.max(Math.abs(x-(tx+1)),Math.abs(y-(ty+1)))===3&&!(y===ty-2&&x>=tx&&x<=tx+2)) W(x,y);
    W(tx-1,ty-1); W(tx+3,ty-1);
    const u=G.addUnit('tank',(tx+1)*T+16,(ty-4)*T+16,0); u.hp=u.max*0.2;
    G.issueService([u],fac,false); G.issueMove([u],tx+1,ty-6,true);
    let hpAtMove=null; for(let i=0;i<60*G.SIM_HZ&&u.orders.length;i++){ G.step(1/G.SIM_HZ); if(hpAtMove===null&&(G.orderOf(u)||{}).k==='move') hpAtMove=u.hp/u.max; }
    return {hpAtMove,left:u.orders.length};});
  assert.ok(r.hpAtMove>=0.999,'Wartungsplatz an der Oberseite übersehen: '+r.hpAtMove);
  assert.strictEqual(r.left,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});
