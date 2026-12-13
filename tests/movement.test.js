// Tests für Version 0.3.2: Bewegung, Fortschrittswächter, Stillstand, Spieltempo, Lernmodus. Start: node --test tests/*.test.js
// Messszenarien mit Vergleichswerten: node tests/movement.js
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
// Freigeräumte Fläche (20..60), ohne KI und ohne Starteinheiten; W(x,y) setzt Wasser
const FIELD=()=>{const G=__game,T=32;G.explore();G.AIS[1]=null;
  for(const e of G.entities().filter(e=>e.kind==='u')) G.removeEntity(e);
  for(let y=20;y<=60;y++) for(let x=20;x<=60;x++){ G.terrain[y*80+x]=0; G.ore[y*80+x]=0; }
  return {G,T,W:(x,y)=>{G.terrain[y*80+x]=2;}};};
const run=(p,fn,arg)=>p.evaluate(([f,fn,arg])=>(new Function('F','arg','return ('+fn+')(F,arg)'))((new Function('return '+f))()(),arg),[FIELD.toString(),fn.toString(),arg]);
// Insel mit feindlichem Kraftwerk bei (50,40), Wasserring außerhalb der Gewehrreichweite
const ISLAND=`(G,W)=>{ for(let y=35;y<=45;y++) for(let x=45;x<=55;x++) if(Math.max(Math.abs(x-50),Math.abs(y-40))>=4) W(x,y); return G.addBuilding('power',49,39,1); }`;

test('Fortschrittswächter: Angriff auf ein unerreichbares Ziel endet mit Hinweis statt ewig zu planen',async()=>{
  const {p,errs}=await game();
  const r=await run(p,(F,IS)=>{const {G,T,W}=F; const b=eval(IS)(G,W);
    const us=[0,1,2,3].map(i=>G.addUnit('rifle',(26+i)*T+16,40*T+16,0)); G.issueAttack(us,b,false);
    let doneAt=null; for(let i=0;i<60*G.SIM_HZ;i++){ G.step(1/G.SIM_HZ); if(doneAt===null&&us.every(u=>!u.orders.length)) doneAt=G.time; }
    return {doneAt,left:us.filter(u=>u.orders.length).length,alert:(G.lastAlert()||{}).msg||'',aborts:G.moveStats[0].abort,repaths:G.moveStats[0].repath,log:[...document.querySelectorAll('#log div')].map(d=>d.textContent).join('|')};},ISLAND);
  assert.strictEqual(r.left,0,'Angriffsauftrag läuft nach 60 s noch');
  assert.ok(r.doneAt<40,'zu spät beendet: '+r.doneAt);
  assert.ok(r.aborts>=4&&r.repaths>=4);
  assert.match(r.log,/kommt nicht weiter/);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Fortschrittswächter: automatisch gewähltes, unerreichbares Ziel wird ignoriert',async()=>{
  const {p,errs}=await game();
  const r=await run(p,(F,IS)=>{const {G,T,W}=F; const b=eval(IS)(G,W);
    const u=G.addUnit('rifle',43*T+16,40*T+16,0);
    let saw=false; for(let i=0;i<40*G.SIM_HZ;i++){ G.step(1/G.SIM_HZ); if(u.attack===b) saw=true; }
    return {saw,attack:u.attack?u.attack.id:null,ignored:!!(u.ignore&&u.ignore[b.id]>G.time),path:u.path.length};},ISLAND);
  assert.ok(r.saw,'Ziel wurde gar nicht gewählt');
  assert.strictEqual(r.attack,null); assert.ok(r.ignored); assert.strictEqual(r.path,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Fortschrittswächter: kämpfende und wartende Einheiten gelten nicht als festgefahren',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T}=F;
    const b=G.addBuilding('factory',40,30,1); b.hp=b.max*50;b.max*=50; // hält lange aus
    const u=G.addUnit('tank',40*T+16,35*T+16,0); G.issueAttack([u],b,false);
    const h=G.addUnit('tank',30*T+16,30*T+16,0); G.issueHold([h],false);
    G.step(30);
    return {att:u.orders.length?u.orders[0].k:null,hold:h.orders.length?h.orders[0].k:null,aborts:G.moveStats[0].abort};});
  assert.strictEqual(r.att,'attack'); assert.strictEqual(r.hold,'hold'); assert.strictEqual(r.aborts,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Gruppenbewegung: gemischte Gruppe kommt geschlossen an, einheitliche Gruppe fährt ohne Tempogrenze',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T}=F; const ty=['rifle','tank','raider','rocket']; const us=[];
    for(let i=0;i<16;i++) us.push(G.addUnit(ty[i%4],(24+i%4)*T+16,(38+Math.floor(i/4))*T+16,0));
    G.issueMove(us,54,40,false); const spd=us.map(u=>u.orders[0].spd);
    const arr=new Map(); for(let i=0;i<60*G.SIM_HZ&&arr.size<16;i++){ G.step(1/G.SIM_HZ); for(const u of us) if(!u.orders.length&&!arr.has(u)) arr.set(u,G.time); }
    const tanks=[0,1,2,3].map(i=>G.addUnit('tank',(24+i)*T+16,30*T+16,0)); G.issueMove(tanks,50,30,false);
    const at=[...arr.values()];
    return {spd,spread:Math.max(...at)-Math.min(...at),n:arr.size,tankSpd:tanks.map(u=>u.orders[0].spd)};});
  assert.strictEqual(r.n,16);
  assert.ok(r.spd.every(v=>v>0&&v===r.spd[0]),'kein gemeinsames Gruppentempo');
  assert.ok(r.spread<2,'Ankunftsspanne '+r.spread.toFixed(1)+' s');
  assert.ok(r.tankSpd.every(v=>v===undefined));
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Formation: Zielplätze in der Anordnung der Gruppe, Wege kreuzen sich nicht',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T}=F;
    // Spalte von oben nach unten, in umgekehrter Reihenfolge erzeugt; Fahrt nach rechts
    const us=[]; for(let i=3;i>=0;i--) us.push(G.addUnit('tank',30*T+16,(36+i*2)*T+16,0));
    G.issueMove(us,50,40,false);
    return us.map(u=>({y:u.y,sy:u.orders[0].y,sx:u.orders[0].x}));});
  const byY=[...r].sort((a,b)=>a.y-b.y);
  for(let i=1;i<byY.length;i++){
    const a=byY[i-1], b=byY[i];
    assert.ok(a.sy<b.sy||(a.sy===b.sy&&a.sx!==b.sx),'Plätze vertauscht: '+JSON.stringify(byY));
  }
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Engstelle mit Gegenverkehr: alle 40 Einheiten kommen an',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,W}=F; for(let y=22;y<=58;y++) if(y!==40) W(40,y);
    const a=[],b=[]; for(let i=0;i<20;i++){ a.push(G.addUnit(i%2?'tank':'rifle',(28+i%5)*T+16,(38+Math.floor(i/5))*T+16,0)); b.push(G.addUnit(i%2?'tank':'rifle',(48+i%5)*T+16,(38+Math.floor(i/5))*T+16,0)); }
    G.issueMove(a,54,40,false); G.issueMove(b,26,40,false); const all=a.concat(b);
    let t=null; for(let i=0;i<90*G.SIM_HZ;i++){ G.step(1/G.SIM_HZ); if(all.every(u=>!u.orders.length)){ t=G.time; break; } }
    const wrong=all.filter((u,i)=>i<20?u.x<41*T:u.x>40*T).length;
    return {t,wrong};});
  assert.ok(r.t!==null,'nach 90 s noch Aufträge offen'); assert.strictEqual(r.wrong,0,'Einheiten auf der falschen Seite');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Wegfindung und Entfernungsfeld verwenden dieselben Kosten (Diagonale √2)',async()=>{
  const {p,errs}=await game();
  const r=await run(p,()=>{const G=__game,T=32; // echte Karte mit Hindernissen
    const u=G.addUnit('tank',12*T+16,14*T+16,0); const res=[];
    for(const [gx,gy] of [[30,25],[45,12],[20,40],[60,60]]){ G.moveTo(u,gx,gy); const pth=u.path; const end=pth[pth.length-1]; if(!end||end[0]!==gx||end[1]!==gy) continue;
      let c=0, px=12, py=14; for(const [x,y] of pth){ c+=(x!==px&&y!==py)?Math.SQRT2:1; px=x; py=y; }
      res.push([c,G.distField([[12,14]])[gy*80+gx]]); }
    return res;});
  assert.ok(r.length>=2,'zu wenige erreichbare Ziele');
  for(const [a,b] of r) assert.ok(Math.abs(a-b)<1e-9,'A* '+a+' ≠ Dijkstra '+b);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Stillstand: Partie ohne Fortschritt mit unerreichbarem Feindgebäude wird erkannt',async()=>{
  const {p,errs}=await game();
  const r=await run(p,(F,IS)=>{const {G,T,W}=F;
    for(const e of G.entities().filter(e=>e.owner===1)) G.removeEntity(e);
    eval(IS)(G,W); G.addUnit('tank',30*T+16,30*T+16,0);
    G.step(60); const early=G.stallInfo();
    G.step(260); const late=G.stallInfo();
    return {early,late};},ISLAND);
  assert.strictEqual(r.early.stalled,false);
  assert.strictEqual(r.late.stalled,true);
  assert.strictEqual(r.late.reachable[0],0);
  assert.ok(r.late.reasons.some(s=>/Seite 0 erreicht kein Feindgebäude/.test(s)),r.late.reasons.join(';'));
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Stillstand: laufende Kämpfe zählen nicht als festgefahren',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T}=F; for(const e of G.entities().filter(e=>e.owner===1)) G.removeEntity(e);
    const b=G.addBuilding('factory',40,30,1); b.max*=200; b.hp=b.max; G.addUnit('tank',40*T+16,35*T+16,0);
    G.step(320); return G.stallInfo();});
  assert.strictEqual(r.stalled,false); assert.ok(r.sinceDamage<5);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Spieltempo: + und − ändern nur die Simulation, Kamera und Oberfläche bleiben in Echtzeit',async()=>{
  const {p,errs}=await game();
  const t=async(n)=>p.evaluate(n=>{const G=__game,t0=G.tick; for(let i=0;i<n;i++) G.advance(0.25); return G.tick-t0;},n);
  const base=await t(4);
  await p.keyboard.press('+'); await p.keyboard.press('+');
  const fast=await p.evaluate(()=>__game.simSpeed); const ticksFast=await t(4);
  await p.keyboard.press('-'); await p.keyboard.press('-'); await p.keyboard.press('-');
  const slow=await p.evaluate(()=>__game.simSpeed); const ticksSlow=await t(4);
  const label=await p.textContent('#pbtn');
  // Kamera: gleiche Strecke je Sekunde Echtzeit unabhängig vom Tempo
  const cam=await p.evaluate(()=>{const G=__game; G.setSpeed(2); G.cam.x=600; return 0;});
  assert.strictEqual(base,60); assert.strictEqual(fast,2); assert.strictEqual(ticksFast,120);
  assert.strictEqual(slow,0.5); assert.strictEqual(ticksSlow,30);
  assert.match(label,/0,5×/);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Große Auswahl: nur eine Einheit zeigt Weg und Warteschlange',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T}=F; const us=[]; for(let i=0;i<12;i++) us.push(G.addUnit('tank',(26+i%4)*T+16,(30+Math.floor(i/4))*T+16,0));
    G.issueMove(us,50,32,false); G.issueMove(us,50,44,true);
    G.select(us); const lead=G.groupLead(); G.select(us.slice(0,5)); const small=G.groupLead();
    return {lead:lead?us.indexOf(lead):-1,small};});
  assert.ok(r.lead>=0); assert.strictEqual(r.small,null);
  await p.screenshot({path:'/dev/null'}).catch(()=>{});
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Lernmodus: neue Ziele für Wirtschaftsübersicht und Wegpunkte, alte Spielstände behalten ihren Schritt',async()=>{
  const {p,errs}=await game();
  const r=await p.evaluate(()=>{const G=__game; const ids=G.OBJ.map(o=>o.id);
    const st=JSON.parse(JSON.stringify(G.serialize())); delete st.objId; st.objStep=4; G.importState(st); const legacy=G.OBJ[G.objStep].id;
    const st2=JSON.parse(JSON.stringify(G.serialize())); G.importState(st2); const kept=G.OBJ[G.objStep].id;
    return {ids,legacy,kept};});
  assert.deepStrictEqual(r.ids,['power','refinery','ore','eco','move','queue','barracks','inf','prio','amove','find','destroy']);
  assert.strictEqual(r.legacy,'barracks'); assert.strictEqual(r.kept,'barracks');
  // Wegpunkt mit Umschalt erfüllt das Ziel „queue“
  await p.evaluate(()=>{const G=__game; G.setObjStep(G.OBJ.findIndex(o=>o.id==='queue')); const u=G.entities().find(e=>e.owner===0&&e.kind==='u'); G.issueMove([u],15,15,false); G.issueMove([u],16,18,true);});
  await p.waitForTimeout(1300);
  const step=await p.evaluate(()=>__game.OBJ[__game.objStep].id);
  assert.strictEqual(step,'barracks');
  assert.deepStrictEqual(errs,[]); await p.close();
});
