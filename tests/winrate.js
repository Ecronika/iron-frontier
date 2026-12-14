// Siegraten-Vergleich: KI gegen KI (Normal) bis zum Spielende, jeder Seed gespiegelt (beide Startseiten mit vertauschten
// Fraktionen bzw. Spielweisen). Auf einer Kopie des Repos starten, sonst stören Dateiänderungen den Lauf.
// Start: node tests/winrate.js [fraktionen|spielweisen] [Seeds=6] [max. Spielsekunden=3000] [Karten=alle, kommagetrennt] [--json datei]
//   fraktionen:  Eisenpakt gegen Funkenschwarm, beide ausgewogen
//   spielweisen: jede Spielweise gegen „ausgewogen“, Fraktion und Startseite je Seed gespiegelt
const path=require('path'), fs=require('fs');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
const args=process.argv.slice(2), ji=args.indexOf('--json'), JSON_OUT=ji>=0?args.splice(ji,2)[1]:null;
const MODE=args[0]||'fraktionen', SEEDS=+args[1]||6, MAXT=+args[2]||3000;
const MAPS=args[3]?args[3].split(','):['grenzland','flusstal','schlucht','steppe'];
const STYLES=['angriff','wirtschaft','defensiv'];

// Partien: jede Seite einmal links oben (Besitzer 0) und einmal rechts unten (Besitzer 1), gleicher Seed
const runs=[];
for(const map of MAPS) for(let s=1;s<=SEEDS;s++){
  if(MODE==='spielweisen') for(const st of STYLES){
    runs.push({map,seed:s,facs:['pakt','schwarm'],styles:[st,'ausgewogen'],probe:st});
    runs.push({map,seed:s,facs:['pakt','schwarm'],styles:['ausgewogen',st],probe:st});
  }
  else for(const facs of [['pakt','schwarm'],['schwarm','pakt']]) runs.push({map,seed:s,facs,styles:['ausgewogen','ausgewogen']});
}

async function play(browser,r){
  const p=await browser.newPage(), errs=[];
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(100);
  const g=await p.evaluate(([r,maxt])=>{
    const G=__game; G.setSeed(r.seed*7919); G.startGame('normal','normal',r.map,r.facs,r.styles);
    while(G.endResult==null&&G.time<maxt) G.step(20);
    const res=G.endResult, winner=res==='win'?0:res==='loss'?1:null;
    return {res:res||'offen',winner,time:Math.round(G.time),styles:G.AIS.map(a=>a.style),
      econEnd:G.stats.map(s=>s.econEnd==null?null:Math.round(s.econEnd)),income:G.stats.map(s=>({...s.income}))};
  },[r,MAXT]);
  await p.close();
  return {...r,...g,errs};
}

// 95-%-Wilson-Intervall für eine Siegrate
function wilson(k,n){ if(!n) return [0,0]; const z=1.96, p=k/n, d=1+z*z/n, c=p+z*z/(2*n), w=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n)); return [(c-w)/d,(c+w)/d]; }
const pct=v=>(v*100).toFixed(1).padStart(5)+' %';
// Tobias' Zielwerte für Fraktionsunterschiede, hier auf die Abweichung der Siegrate von 50 % angewandt
const grade=d=>d<=2?'sehr gut':d<=5?'ok':d<=8?'untersuchen':'korrigieren';
const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:NaN;
const fmt=s=>isNaN(s)?'  –  ':Math.floor(s/60)+':'+String(Math.round(s%60)).padStart(2,'0');
// Endspieldauer: Spielende minus erster Zeitpunkt, ab dem eine Seite kein Einkommen mehr erzielen kann
const endPhase=g=>{ const e=g.econEnd.filter(v=>v!=null); return e.length&&g.res!=='offen'?g.time-Math.min(...e):null; };

function table(title,games,sideOf){
  // sideOf(g) -> Besitzer der untersuchten Partei (Fraktion bzw. Spielweise)
  console.log('\n'+title);
  console.log('Karte'.padEnd(12)+'Partien'.padStart(8)+'Siege'.padStart(7)+'Niederl.'.padStart(9)+'offen'.padStart(6)+'Siegrate'.padStart(10)+'  95-%-Intervall'.padEnd(20)+'Abw.'.padStart(8)+'  Bewertung');
  const rows=[...MAPS.map(m=>[m,games.filter(g=>g.map===m)]),['gesamt',games]];
  for(const [m,gs] of rows){
    const w=gs.filter(g=>g.winner===sideOf(g)).length, l=gs.filter(g=>g.winner!=null&&g.winner!==sideOf(g)).length, o=gs.length-w-l;
    const rate=(w+0.5*o)/gs.length, ci=wilson(w+0.5*o,gs.length), dev=Math.abs(rate-0.5)*100;
    console.log(m.padEnd(12)+String(gs.length).padStart(8)+String(w).padStart(7)+String(l).padStart(9)+String(o).padStart(6)+pct(rate).padStart(10)+('  '+pct(ci[0])+' – '+pct(ci[1])).padEnd(20)+(dev.toFixed(1)+' %').padStart(8)+'  '+grade(dev));
  }
}

(async()=>{
  const browser=await chromium.launch(), queue=[...runs], games=[], t0=Date.now();
  await Promise.all([0,1,2,3].map(async()=>{ while(queue.length){ const r=queue.shift(); games.push(await play(browser,r)); process.stderr.write('.'); } }));
  await browser.close(); process.stderr.write('\n');
  console.log(`${games.length} Partien KI gegen KI (Normal), ${SEEDS} Seeds je Karte, gespiegelt, höchstens ${MAXT} s · ${Math.round((Date.now()-t0)/1000)} s Laufzeit`);
  if(MODE==='spielweisen') for(const st of STYLES) table(`Spielweise „${st}“ gegen „ausgewogen“ (Siegrate aus Sicht von „${st}“, offen = halber Sieg)`,games.filter(g=>g.probe===st),g=>g.styles.indexOf(st));
  else table('Siegrate Eisenpakt gegen Funkenschwarm (offen = halber Sieg)',games,g=>g.facs.indexOf('pakt'));
  // Kontrolle der Spiegelung: Siegrate der Startseite links oben über alle Partien
  table('Kontrolle: Startseite links oben (Besitzer 0) – sollte nahe 50 % liegen',games,()=>0);
  // Spieldauer und Endspieldauer
  console.log('\nSpieldauer'.padEnd(13)+'Mittel'.padStart(8)+'Median'.padStart(8)+'längste'.padStart(9)+' | Endspiel: Partien'.padStart(20)+'Mittel'.padStart(8)+'längstes'.padStart(10));
  for(const m of [...MAPS,'gesamt']){
    const gs=games.filter(g=>m==='gesamt'||g.map===m), d=gs.filter(g=>g.res!=='offen').map(g=>g.time).sort((a,b)=>a-b), e=gs.map(endPhase).filter(v=>v!=null);
    console.log(m.padEnd(12)+fmt(avg(d)).padStart(8)+fmt(d[d.length>>1]).padStart(8)+fmt(d[d.length-1]).padStart(9)+String(e.length).padStart(20)+fmt(avg(e)).padStart(8)+fmt(e.length?Math.max(...e):NaN).padStart(10));
  }
  // Einnahmen nach Quelle, je Partei gemittelt
  const parties=MODE==='spielweisen'?['ausgewogen',...STYLES]:['pakt','schwarm'];
  console.log('\nEinnahmen je Partie'.padEnd(20)+'Erz'.padStart(8)+'Verkauf'.padStart(9)+'Erstatt.'.padStart(9)+'Bonus'.padStart(7)+'Erz-Anteil'.padStart(11));
  for(const pa of parties){
    const inc=games.flatMap(g=>[0,1].filter(o=>(MODE==='spielweisen'?g.styles[o]:g.facs[o])===pa).map(o=>g.income[o]));
    const a=k=>avg(inc.map(i=>i[k])), tot=a('erz')+a('verkauf')+a('erstattung')+a('bonus');
    console.log(pa.padEnd(19)+a('erz').toFixed(0).padStart(8)+a('verkauf').toFixed(0).padStart(9)+a('erstattung').toFixed(0).padStart(9)+a('bonus').toFixed(0).padStart(7)+pct(a('erz')/tot).padStart(11));
  }
  const errs=games.flatMap(g=>g.errs); if(errs.length) console.log('\nSkriptfehler:',[...new Set(errs)].slice(0,5));
  if(JSON_OUT) fs.writeFileSync(JSON_OUT,JSON.stringify(games,null,1));
})();
