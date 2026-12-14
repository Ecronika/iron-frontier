// Tests für Version 0.4 Teil 2: K14, gespiegelte Starts, KI-Spielweisen, Einnahmequellen, Endspielbeginn. Start: node --test tests/*.test.js
const {test,before,after}=require('node:test');
const assert=require('node:assert');
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
let browser;
before(async()=>{browser=await chromium.launch();});
after(async()=>{await browser.close();});

async function page(){
  const p=await browser.newPage({viewport:{width:1400,height:850}}), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(150); await p.mouse.move(600,400);
  return {p,errs};
}

// K14: Seite 1 mit Kraftwerk, Raffinerie, Fabrik, ohne Sammler; ore Erz neben der Raffinerie. Lohnt der Sammler (1000 Credits)?
for(const [diff,ore,want] of [['easy',1100,false],['normal',1000,true],['normal',999,false],['hard',950,true]])
  test(`K14: Sammler bei ${ore} Erz auf ${diff} ${want?'rentabel':'unrentabel'} (Erlös mit Wirtschaftsfaktor)`,async()=>{
    const {p,errs}=await page();
    const r=await p.evaluate(([diff,ore])=>{ const G=__game; G.setSeed(7); G.startGame(diff,null,'steppe'); G.AIS[1]=null;
      for(const e of G.entities().filter(e=>e.kind==='u')) G.removeEntity(e);
      G.ore.fill(0); for(const [k,x,y] of [['power',60,58],['refinery',58,62],['factory',62,62]]) G.addBuilding(k,x,y,1);
      G.ore[66*80+55]=ore; G.credits[1]=1000;
      const r=G.routes(1).find(r=>r.goal==='harvest'&&r.unit==='harvester');
      return {found:!!r,cost:r&&r.cost,reach:G.reachableOre(1),eco:G.econState(1)}; },[diff,ore]);
    assert.ok(r.found); assert.strictEqual(r.reach,ore);
    assert.strictEqual(isFinite(r.cost),want,'Kosten '+r.cost);
    assert.strictEqual(r.eco,want?'normal':'zusammengebrochen');
    assert.deepStrictEqual(errs,[]); await p.close();
  });

test('Gespiegelte Starts: Gebäude und Einheiten der KI liegen punktgespiegelt zum Spieler (Normal)',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{ const G=__game,T=32,MW=80,MH=80; G.setSeed(3); G.startGame('normal','normal','grenzland',['pakt','pakt']);
    const key=e=>e.kind==='b'?e.type+'@'+e.tx+','+e.ty:e.type+'@'+Math.floor(e.x/T)+','+Math.floor(e.y/T);
    const mir=e=>e.kind==='b'?e.type+'@'+(MW-e.tx-e.w)+','+(MH-e.ty-e.h):e.type+'@'+(MW-1-Math.floor(e.x/T))+','+(MH-1-Math.floor(e.y/T));
    const E=G.entities(); return {a:E.filter(e=>e.owner===0).map(mir).sort(),b:E.filter(e=>e.owner===1).map(key).sort()}; });
  assert.deepStrictEqual(r.a,r.b);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('KI-Spielweisen: Konfiguration je Spielweise, Speichern und Laden erhält sie, Menüauswahl wirkt',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{ const G=__game; G.setSeed(5); G.startGame('normal','hard','steppe',null,['defensiv','angriff']);
    const a=G.AIS[1], b=G.AIS[0], n=G.DIFFS.normal;
    const res={style:[b.style,a.style],first:a.cfg.firstAttack<n.firstAttack,turrets:b.cfg.turrets>G.DIFFS.hard.turrets,eco:a.cfg.eco===n.eco,base:a.base===n};
    G.step(30); const st=JSON.parse(JSON.stringify(G.serialize())); G.importState(st);
    res.loaded=[G.AIS[0].style,G.AIS[1].style,G.AIS[1].cfg.firstAttack===a.cfg.firstAttack,G.AIS[0].base===G.DIFFS.hard];
    res.options=[...document.querySelectorAll('#stylesel option')].map(o=>o.value);
    return res; });
  assert.deepStrictEqual(r.style,['defensiv','angriff']);
  assert.ok(r.first&&r.turrets&&r.eco&&r.base,JSON.stringify(r));
  assert.deepStrictEqual(r.loaded,['defensiv','angriff',true,true]);
  assert.deepStrictEqual(r.options,['ausgewogen','angriff','wirtschaft','defensiv','zufall']);
  // Menü: Spielweise wählen und starten
  const {p:q,errs:e2}=await page();
  await q.selectOption('#stylesel','wirtschaft'); await q.click('[data-d=normal]');
  assert.strictEqual(await q.evaluate(()=>__game.AIS[1].style),'wirtschaft');
  assert.deepStrictEqual(errs,[]); assert.deepStrictEqual(e2,[]); await p.close(); await q.close();
});

test('Einnahmequellen: Erz, Verkauf und KI-Bonus werden getrennt gezählt, Erz-Einnahmen = geerntetes Erz',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{ const G=__game; G.setSeed(9); G.startGame('hard','normal','grenzland'); G.step(200);
    const s=G.stats; const inc=s.map(x=>({...x.income}));
    const b=G.entities().find(e=>e.owner===0&&e.type==='power'); const v0=s[0].income.verkauf; G.sellBuilding(b);
    return {inc,harv:s.map(x=>x.harvested),sold:s[0].income.verkauf-v0,bonus:s[1].income.bonus}; });
  assert.ok(r.inc[0].erz>0); assert.ok(Math.abs(r.inc[0].erz-r.harv[0])<1e-6,'Erz-Einnahmen ≠ geerntet');
  assert.ok(r.sold>0,'Verkauf nicht gezählt'); assert.ok(r.bonus>0,'Schwer: Bonus nicht gezählt');
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Erstattung: per Rechtsklick abgebrochener Auftrag zählt als Erstattung, nicht als Erz',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{ const G=__game; G.setSeed(9); G.startGame('normal',null,'grenzland'); G.AIS[1]=null;
    G.enqueue('power',0); G.step(2); const paid=G.prod[0].building[0].paid;
    const b=[...document.querySelectorAll('button')].find(b=>b.textContent.startsWith('Kraftwerk'));
    b.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
    return {paid,q:G.prod[0].building.length,inc:{...G.stats[0].income}}; });
  assert.ok(r.paid>0); assert.strictEqual(r.q,0);
  assert.ok(Math.abs(r.inc.erstattung-r.paid)<1e-6,JSON.stringify(r)); assert.strictEqual(r.inc.erz,0);
  assert.deepStrictEqual(errs,[]); await p.close();
});

test('Endspielbeginn: ohne Erz wird der Zeitpunkt ohne Einkommen festgehalten und gespeichert',async()=>{
  const {p,errs}=await page();
  const r=await p.evaluate(()=>{ const G=__game; G.setSeed(7); G.startGame('normal',null,'steppe'); G.AIS[1]=null;
    G.step(30); const before=G.stats.map(s=>s.econEnd); G.ore.fill(0); G.step(15);
    const at=G.stats.map(s=>s.econEnd); const st=JSON.parse(JSON.stringify(G.serialize())); G.importState(st);
    // alter Spielstand ohne neue Felder
    const old=JSON.parse(JSON.stringify(st)); for(const s of old.stats){ delete s.income; delete s.econEnd; } G.importState(old);
    return {before,at,loaded:G.stats.map(s=>s.econEnd),oldInc:G.stats[0].income}; });
  assert.deepStrictEqual(r.before,[null,null]);
  assert.ok(r.at.every(v=>v>=30&&v<=45),JSON.stringify(r.at));
  assert.deepStrictEqual(r.loaded,[null,null],'alter Spielstand: Felder zurückgesetzt');
  assert.deepStrictEqual(r.oldInc,{erz:0,verkauf:0,erstattung:0,bonus:0});
  assert.deepStrictEqual(errs,[]); await p.close();
});
