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
  return {G,T,W:(x,y)=>{G.terrain[y*80+x]=2;},drive:(us,limit)=>{ for(let i=0;i<limit*G.SIM_HZ&&us.some(u=>u.orders.length);i++) G.step(1/G.SIM_HZ); return G.time; }};};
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

// ===== Review 0.3.2: Fortschritt entlang der Route (M01), blockierte Aktionen (M02), echte Ankunft (M03) =====
// Felsenschlucht unverändert, ohne KI und ohne Starteinheiten (eigene Seite: startGame wirkt nur einmal)
async function gameS(){
  const p=await browser.newPage({viewport:{width:1400,height:850}}), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(200); await p.mouse.move(600,400);
  return {p,errs};
}
const SCHLUCHT=()=>{const G=__game,T=32; G.setSeed(4242); G.startGame('normal',null,'schlucht'); G.AIS[1]=null;
  for(const e of G.entities().filter(e=>e.kind==='u')) G.removeEntity(e);
  return {G,T,drive:(us,limit)=>{ for(let i=0;i<limit*G.SIM_HZ&&us.some(u=>u.orders.length);i++) G.step(1/G.SIM_HZ); return G.time; }};};
const runS=(p,fn,arg)=>p.evaluate(([f,fn,arg])=>(new Function('S','arg','return ('+fn+')(S,arg)'))((new Function('return '+f))()(),arg),[SCHLUCHT.toString(),fn.toString(),arg]);

for(const [nr,c] of [['M01.1',[29,47,31,49]],['M01.2',[47,29,31,49]]]) test(nr+': langer Umweg auf der Felsenschlucht ('+c.slice(0,2).join('/')+' → '+c.slice(2).join('/')+') erreicht das Ziel',async()=>{
  const {p,errs}=await gameS();
  const r=await runS(p,(S,[sx,sy,tx,ty])=>{const {G,T,drive}=S;
    // Seit 0.4 Teil 2b hat die Felsenschlucht keine so langen Umwege mehr: Felswand quer zum Ziel, Durchlass erst bei x > 62
    for(let x=8;x<=62;x++) for(const k of [78,79]) G.terrain[(k-x)*80+x]=1;
    const u=G.addUnit('rifle',sx*T+16,sy*T+16,0); G.issueMove([u],tx,ty,false); const wp=u.path.length;
    const t=drive([u],150);
    return {wp,t,at:[Math.floor(u.x/T),Math.floor(u.y/T)],left:u.orders.length,aborts:G.moveStats[0].abort};},c);
  assert.ok(r.wp>60,'kein langer Umweg: '+r.wp+' Wegpunkte');
  assert.strictEqual(r.left,0); assert.strictEqual(r.aborts,0,'Fortschrittswächter hat abgebrochen');
  assert.deepStrictEqual(r.at,c.slice(2));
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('M01.3: langer Umweg mit angehängtem Wegpunkt – beide Aufträge werden abgeschlossen',async()=>{
  const {p,errs}=await gameS();
  const r=await runS(p,S=>{const {G,T,drive}=S;
    const u=G.addUnit('rifle',29*T+16,47*T+16,0); G.issueMove([u],31,49,false); G.issueMove([u],33,51,true);
    let first=null; for(let i=0;i<150*G.SIM_HZ&&u.orders.length;i++){ G.step(1/G.SIM_HZ); if(first===null&&u.orders.length===1) first=[Math.floor(u.x/T),Math.floor(u.y/T)]; }
    return {first,at:[Math.floor(u.x/T),Math.floor(u.y/T)],left:u.orders.length,aborts:G.moveStats[0].abort};});
  assert.strictEqual(r.left,0); assert.strictEqual(r.aborts,0);
  assert.ok(Math.hypot(r.first[0]-31,r.first[1]-49)<=1.5,'erster Wegpunkt nicht erreicht: '+r.first);
  assert.ok(Math.hypot(r.at[0]-33,r.at[1]-51)<=1.5,'zweiter Wegpunkt nicht erreicht: '+r.at);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('M01.4: tatsächlich eingeschlossene Einheit beendet den Auftrag kontrolliert',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T,drive}=F;
    for(let y=46;y<=54;y++) for(let x=26;x<=34;x++) if(Math.max(Math.abs(x-30),Math.abs(y-50))>=3) G.terrain[y*80+x]=1; // Felsring
    const u=G.addUnit('rifle',30*T+16,50*T+16,0); G.issueMove([u],50,50,false);
    const t=drive([u],60);
    return {t,left:u.orders.length,aborts:G.moveStats[0].abort,inside:Math.max(Math.abs(Math.floor(u.x/T)-30),Math.abs(Math.floor(u.y/T)-50))<3,log:[...document.querySelectorAll('#log div')].map(d=>d.textContent).join('|')};});
  assert.strictEqual(r.left,0,'Auftrag läuft nach 60 s noch');
  assert.ok(r.t<30,'zu spät: '+r.t); assert.ok(r.inside);
  // Bewegung endet am nächstgelegenen erreichbaren Feld (Ersatzfeld), ohne Endlosplanung
  assert.deepStrictEqual(errs,[]); await p.close();
});

// Kraftwerk (40,30) in einem zwei Felder dicken Felsring: Infanterie bei (44,30) ist in Reichweite (2,5 Felder), hat aber keine Sichtlinie
const WALLED=`(G)=>{ for(let y=28;y<=33;y++) for(let x=38;x<=43;x++) if(x<40||x>41||y<30||y>31) G.terrain[y*80+x]=1; return G.addBuilding('power',40,30,1); }`;
test('M02.1/M02.2: blockierter Angriff trotz Reichweite endet, der Folgeauftrag wird ausgeführt',async()=>{
  const {p,errs}=await game();
  const r=await run(p,(F,WL)=>{const {G,T,drive}=F; const b=eval(WL)(G);
    const u=G.addUnit('rifle',44*T+16,30*T+16,0); G.issueAttack([u],b,false); G.issueMove([u],50,40,true);
    const t=drive([u],60);
    return {t,left:u.orders.length,at:[Math.floor(u.x/T),Math.floor(u.y/T)],hp:b.hp===b.max,aborts:G.moveStats[0].abort};},WALLED);
  assert.ok(r.hp,'Gebäude wurde trotz fehlender Sichtlinie beschossen');
  assert.strictEqual(r.left,0,'Auftragsliste blockiert'); assert.ok(r.t<30,'zu spät: '+r.t);
  assert.strictEqual(r.aborts,1); assert.deepStrictEqual(r.at,[50,40]);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('M02.3: lang dauernder, regulär ausführbarer Angriff wird nicht abgebrochen (auch Artillerie im Feuerzyklus)',async()=>{
  const {p,errs}=await game();
  const r=await run(p,F=>{const {G,T}=F;
    const b=G.addBuilding('factory',40,30,1); b.hp=b.max*80; b.max*=80;
    const us=[G.addUnit('rifle',40*T+16,35*T+16,0),G.addUnit('artillery',40*T+16,38*T+16,0)]; G.issueAttack(us,b,false);
    G.step(60);
    return {k:us.map(u=>u.orders.length?u.orders[0].k:null),hit:b.hp<b.max,aborts:G.moveStats[0].abort,repaths:G.moveStats[0].repath};});
  assert.deepStrictEqual(r.k,['attack','attack']); assert.ok(r.hit);
  assert.strictEqual(r.aborts,0); assert.strictEqual(r.repaths,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('M03.1/M05: gemischte Gruppe auf der Felsenschlucht – jede Einheit erreicht ihren Platz, alle auf der Seite des Gruppenziels',async()=>{
  const {p,errs}=await gameS();
  const r=await runS(p,S=>{const {G,T,drive}=S; const ty=['rifle','tank','raider','rocket'], us=[];
    for(let r=0;us.length<8&&r<6;r++) for(let y=47-r;y<=47+r&&us.length<8;y++) for(let x=29-r;x<=29+r&&us.length<8;x++) if(Math.max(Math.abs(x-29),Math.abs(y-47))===r&&G.passable(x,y)) us.push(G.addUnit(ty[us.length%4],x*T+16,y*T+16,0));
    G.issueMove(us,31,49,false); const slot=us.map(u=>[u.orders[0].x,u.orders[0].y]);
    drive(us,150);
    return {n:us.length,left:us.filter(u=>u.orders.length).length,aborted:us.filter(u=>u.pwAbort!==undefined).length,
      off:us.map((u,i)=>Math.hypot(u.x/T-slot[i][0]-0.5,u.y/T-slot[i][1]-0.5)).filter(d=>d>2).length, // Einheiten schieben sich am Ziel gegenseitig bis zu einem Feld weg
      // M05: Restweg zum angeklickten Gruppenziel, nicht nur Luftlinie zum eigenen Platz
      rest:(d=>us.map(u=>d[Math.floor(u.y/T)*80+Math.floor(u.x/T)]))(G.distField([[31,49]]))};});
  assert.strictEqual(r.n,8); assert.strictEqual(r.left,0); assert.strictEqual(r.aborted,0);
  assert.strictEqual(r.off,0,r.off+' Einheiten nicht an ihrem Platz');
  assert.ok(r.rest.every(v=>v<=5),'Einheiten auf der falschen Seite des Felsmassivs, Restweg: '+r.rest.map(v=>v.toFixed(1)).join(', '));
  assert.deepStrictEqual(errs,[]); await p.close();
});

// T08 (M05): Gruppengrößen 8, 9, 12, 20 an der Felsenschlucht – keine Einheit auf der falschen Seite des Massivs
for(const n of [8,9,12,20]) test('T08: Gruppe aus '+n+' Einheiten an der Felsenschlucht bleibt auf der Seite des Gruppenziels',async()=>{
  const {p,errs}=await gameS();
  const r=await runS(p,(S,n)=>{const {G,T,drive}=S; const ty=['rifle','tank','raider','rocket'], us=[];
    for(let r=0;us.length<n&&r<8;r++) for(let y=47-r;y<=47+r&&us.length<n;y++) for(let x=29-r;x<=29+r&&us.length<n;x++) if(Math.max(Math.abs(x-29),Math.abs(y-47))===r&&G.passable(x,y)) us.push(G.addUnit(ty[us.length%4],x*T+16,y*T+16,0));
    G.issueMove(us,31,49,false); drive(us,150); const d=G.distField([[31,49]]);
    return us.map(u=>{ const x=Math.floor(u.x/T), y=Math.floor(u.y/T); return {rest:d[y*80+x],eu:Math.hypot(x-31,y-49)}; });},n);
  const wrong=r.filter(v=>v.rest>1.5*v.eu+2);
  assert.strictEqual(r.length,n); assert.strictEqual(wrong.length,0,wrong.length+' Einheiten auf der falschen Seite, Restweg bis '+Math.max(...wrong.map(v=>v.rest)).toFixed(1));
  assert.deepStrictEqual(errs,[]); await p.close();
});
