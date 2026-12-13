// Balance-Simulation: KI gegen KI (Normal) auf allen Karten, beide Fraktionen, beide Startseiten.
// Start: node tests/balance.js [Sekunden=300] [Seeds=2]
// Ausgabe: Erz-Einnahmen je Fraktion nach der Spielzeit, gemittelt über Startseiten und Seeds.
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
const SECS=+process.argv[2]||300, SEEDS=+process.argv[3]||2;

(async()=>{
  const browser=await chromium.launch(), maps=['grenzland','flusstal','schlucht','steppe'], sum={};
  const runs=[]; for(const map of maps) for(let s=1;s<=SEEDS;s++) for(const facs of [['pakt','schwarm'],['schwarm','pakt']]) runs.push({map,s,facs});
  // 4 Seiten parallel
  const queue=[...runs]; const results=[];
  await Promise.all([0,1,2,3].map(async()=>{ while(queue.length){ const r=queue.shift();
    const p=await browser.newPage(); await p.goto(URL); await p.waitForTimeout(100);
    const h=await p.evaluate(([r,secs])=>{const G=__game; if(G.setSeed) G.setSeed(r.s*7919);
      G.startGame('normal','normal',r.map,r.facs); G.setPause&&G.setPause(false); G.step(secs);
      return [0,1].map(o=>({fac:r.facs[o],harv:Math.round(G.stats[o].harvested),units:G.entities().filter(e=>e.owner===o&&e.kind==='u').length}));},[r,SECS]);
    results.push({...r,h}); await p.close(); } }));
  await browser.close();
  for(const r of results) for(const x of r.h){ const k=r.map+'|'+x.fac; (sum[k]=sum[k]||[]).push(x.harv); }
  const avg=a=>a.reduce((s,v)=>s+v,0)/a.length; let tp=0,ts=0;
  console.log(`Erz-Einnahmen nach ${SECS} s (Mittel über ${SEEDS} Seeds × 2 Startseiten)`);
  console.log('Karte'.padEnd(12),'Eisenpakt'.padStart(10),'Funkenschwarm'.padStart(14),'Vorteil Schwarm'.padStart(16));
  for(const m of maps){ const a=avg(sum[m+'|pakt']), b=avg(sum[m+'|schwarm']); tp+=a; ts+=b;
    console.log(m.padEnd(12),a.toFixed(0).padStart(10),b.toFixed(0).padStart(14),((b/a-1)*100).toFixed(1).padStart(15)+'%'); }
  console.log('Mittel'.padEnd(12),(tp/4).toFixed(0).padStart(10),(ts/4).toFixed(0).padStart(14),((ts/tp-1)*100).toFixed(1).padStart(15)+'%');
})();
