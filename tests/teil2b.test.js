// Tests für Version 0.4 Teil 2b: Rückzugsschleife (B08), geschichtete Spielweisen mit Fraktionsprofil (B06/B07), Karten.
// Start: node --test tests/*.test.js
const {test,before,after}=require('node:test');
const assert=require('node:assert');
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser.close();});
async function page(){
  const p=await browser.newPage(), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(150);
  return {p,errs};
}

test('T31 (B07/B06): Spielweisen bauen auf „ausgewogen“ auf, Fraktionsprofil zuletzt',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{ const G=__game; G.setSeed(3); G.startGame('normal','normal','grenzland',['pakt','schwarm'],['defensiv','defensiv']);
    const n=G.DIFFS.normal, [a,b]=G.AIS;
    return {pakt:a.cfg,schwarm:b.cfg,n,orders:a.orders}; });
  // ausgewogen als Grundlage: zweite Raffinerie vor den Türmen, 2 Sammler je Raffinerie, größere Wellen
  for(const c of [r.pakt,r.schwarm]){ assert.ok(c.ecoFirst); assert.strictEqual(c.harvPerRef,2); assert.strictEqual(c.wave,r.n.wave+3); }
  assert.ok(r.orders.indexOf('refinery',2)<r.orders.indexOf('turret'),'zweite Raffinerie vor dem ersten Turm');
  // Fraktionsprofil: Pakt verteidigt mit Haubitzen und Rückzug, Schwarm ohne Rückzug; Fahrzeug-Rücklage je Fraktion
  assert.strictEqual(r.pakt.special,0.6); assert.strictEqual(r.pakt.retreat,true); assert.strictEqual(r.schwarm.retreat,false);
  assert.strictEqual(r.pakt.turrets,r.n.turrets+2); assert.strictEqual(r.schwarm.turrets,r.n.turrets+1);
  assert.deepStrictEqual([r.pakt.vehSpare,r.pakt.vehQueue,r.schwarm.vehSpare,r.schwarm.vehQueue],[800,1,600,2]);
  assert.strictEqual(r.n.wave,8,'DIFFS selbst bleibt unverändert');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T32 (B08): eine kleine Welle der verteidigenden KI kehrt nicht sofort um, im Endspiel nie',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{ const G=__game, T=32; G.setSeed(8); G.startGame('normal','normal','grenzland',['schwarm','pakt'],['ausgewogen','defensiv']);
    G.AIS[0]=null; const ai=G.AIS[1]; ai.timer=0;
    const out={};
    for(const end of [false,true]){
      for(const e of G.entities().filter(e=>e.owner===1&&e.kind==='u'&&e.type!=='harvester')) G.removeEntity(e);
      const us=[0,1,2].map(i=>G.addUnit('tank',(40+i)*T+16,40*T+16,1));
      for(const u of us) G.command(u,{k:'raid',x:20,y:20});
      // Welle mit 3 Einheiten losgeschickt, nächste Sollgröße 20 (bis 0.4 Teil 2 Maßstab des Rückzugs)
      Object.assign(ai,{wave:20,lastWave:3,endgame:end,ecoT:G.time,lastAttack:G.time,timer:0});
      G.step(1.5);
      out[end?'endspiel':'normal']=us.map(u=>G.orderOf(u)&&G.orderOf(u).k);
    }
    return out; });
  assert.deepStrictEqual(r.normal,['raid','raid','raid'],'volle kleine Welle zieht sich nicht zurück');
  assert.deepStrictEqual(r.endspiel,['raid','raid','raid'],'im Endspiel kein Rückzug');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('T33: Karten 0.4 Teil 2b – fünf Furten im Flusstal, fünf Durchlässe durch die Felsriegel der Steppe',async()=>{
  const r={};
  for(const m of ['flusstal','steppe','schlucht']){ const {p,errs}=await page();
    r[m]=await p.evaluate(m=>{ const G=__game; G.setSeed(1); G.startGame('normal','normal',m);
      const gaps=[]; let run=0; for(let x=0;x<80;x++){ const ok=G.passable(x,79-x); if(ok) run++; if((!ok||x===79)&&run){ gaps.push(run); run=0; } }
      return {gaps,linked:G.connected(12,14,67,65)}; },m);
    assert.deepStrictEqual(errs,[]); await p.close(); }
  assert.strictEqual(r.flusstal.gaps.length,5,JSON.stringify(r.flusstal));
  assert.strictEqual(r.steppe.gaps.length,5,JSON.stringify(r.steppe));
  assert.ok(Math.min(...r.schlucht.gaps)>=9,'Schluchten zu eng: '+r.schlucht.gaps);
  for(const m in r) assert.ok(r[m].linked,m+': Basen nicht verbunden');
});

// B11: Kartenanalyse aus tests/karten.js
let karten;
const analyse=async()=>karten||(karten=Object.fromEntries((await require('./karten').analyseMaps(browser,['grenzland','flusstal','schlucht','steppe'])).map(r=>[r.map,r])));

test('T34 (B11): Kartenanalyse misst beide Startseiten symmetrisch',async()=>{
  const r=await analyse();
  for(const m in r){
    assert.deepStrictEqual(r[m].sides[0],r[m].sides[1],m+': Erz der beiden Seiten ungleich');
    assert.ok(isFinite(r[m].route)&&r[m].route>=75&&r[m].route<=95,m+': Fahrweg '+r[m].route);
  }
  // vorher bei asymmetrischem Bezugspunkt 17,0 k fernes Erz und 48,5 k umkämpft
  assert.deepStrictEqual([r.grenzland.sides[0].far,r.grenzland.contested],[8763,54390]);
});

test('T35 (B11): unerreichbares Erz wird getrennt ausgewiesen, keine Erzmenge geht verloren',async()=>{
  const r=await analyse();
  for(const m in r){
    const s=r[m].sides, sum=s.reduce((t,x)=>t+x.near+x.mid+x.far,0)+r[m].contested+r[m].unreachable;
    assert.strictEqual(sum,r[m].total,m);
  }
  // bekannt: acht eingeschlossene Erzfelder im Flusstal (auch vor 0.4 Teil 2b), sonst keine
  assert.strictEqual(r.flusstal.unreachable,2896);
  for(const m of ['grenzland','schlucht','steppe']) assert.strictEqual(r[m].unreachable,0,m);
});
