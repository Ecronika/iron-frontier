// Siegraten-Vergleich: KI gegen KI (Normal) bis zum Spielende, jeder Seed gespiegelt. Auf einer Kopie des Repos starten,
// sonst stören Dateiänderungen den Lauf.
// Start: node tests/winrate.js [fraktionen|spielweisen] [Seeds=6] [max. Spielsekunden=3000] [Karten=alle, kommagetrennt]
//          [--ab N: Seeds N+1 … N+Seeds, für unabhängige Validierungsläufe] [--json datei: Rohdaten aller Partien]
//   fraktionen:  Eisenpakt gegen Funkenschwarm, beide ausgewogen, beide Startseiten je Seed
//   spielweisen: jede Spielweise gegen „ausgewogen“, je Seed vier Partien (Fraktion × Startseite gekreuzt)
// Auswertung (tests/winstats.js): Siegrate nur über entschiedene Partien, Unentschieden und Zeitüberschreitungen getrennt.
const path=require('path'), fs=require('fs'), {execSync}=require('child_process');
const {chromium}=require('playwright');
const W=require('./winstats');
const URL='file://'+path.resolve(__dirname,'../index.html');
const args=process.argv.slice(2), opt=k=>{ const i=args.indexOf(k); return i>=0?args.splice(i,2)[1]:null; };
// --nur a,b: im Spielweisenvergleich nur diese Spielweisen (Abstimmungsläufe)
const JSON_OUT=opt('--json'), AB=+opt('--ab')||0, FROM=opt('--aus'), ONLY=opt('--nur');
// --aus datei: gespeicherte Rohdaten neu auswerten, ohne zu spielen
const SAVED=FROM?W.load(JSON.parse(fs.readFileSync(FROM,'utf8'))):null;
if(SAVED&&!args[0]) args[0]=SAVED.meta?SAVED.meta.mode:SAVED.games[0].probe?'spielweisen':'fraktionen';
if(SAVED&&!args[3]) args[3]=[...new Set(SAVED.games.map(g=>g.map))].join(',');
const MODE=args[0]||'fraktionen', SEEDS=+args[1]||6, MAXT=+args[2]||3000;
const MAPS=args[3]?args[3].split(','):['grenzland','flusstal','schlucht','steppe'];
const runs=W.buildRuns(MODE,MAPS,SEEDS,AB).filter(r=>!ONLY||ONLY.split(',').includes(r.probe));

// B10: eine Ausnahme (Absturz der Seite, Fehler in evaluate) beendet nur diese Partie, nie den ganzen Messlauf
async function play(browser,r,url=URL){
  let p=null; const errs=[];
  try{
  p=await browser.newPage();
  p.on('pageerror',e=>errs.push(e.message));
  await p.goto(url); await p.waitForTimeout(100);
  const g=await p.evaluate(([r,maxt])=>{
    const G=__game; G.setSeed(r.seed*7919); G.startGame('normal','normal',r.map,r.facs,r.styles);
    // in Blöcken bis höchstens maxt; das Spielende hält endTime exakt fest
    while(G.endResult==null&&G.time<maxt-1e-6) G.step(Math.min(20,maxt-G.time));
    const res=G.endResult, winner=res==='win'?0:res==='loss'?1:null;
    return {res:res||'timeout',winner,time:Math.round((res?G.endTime:G.time)*10)/10,styles:G.AIS.map(a=>a.style),
      econCollapse:G.stats.map(s=>s.econCollapse),waves:G.AIS.map(a=>a.waves),units:G.stats.map(s=>({built:s.built,lost:s.lost,kills:s.kills,bLost:s.bLost})),econEnd:G.stats.map(s=>s.econEnd),income:G.stats.map(s=>({...s.income}))};
  },[r,MAXT]);
  // B10: fehlerhafte Partien bleiben mit ihren Meldungen in den Rohdaten, zählen aber in keiner Bewertung
  return errs.length?{...r,...g,error:true,errs}:{...r,...g};
  }catch(e){ return {...r,res:'error',winner:null,error:true,errs:[...errs,String(e&&e.message||e)]}; }
  finally{ if(p) await p.close().catch(()=>{}); }
}

const pct=v=>v==null?'    –  ':(v*100).toFixed(1).padStart(5)+' %';
// kind: Bewertungsgrenzen der Gesamtzeile (B09); einzelne Karten haben eigene Grenzen
function table(title,games,side,kind){
  console.log('\n'+title);
  console.log('Karte'.padEnd(11)+'Partien'.padStart(8)+'Siege'.padStart(6)+'Nied.'.padStart(6)+'Unent.'.padStart(7)+'Zeit'.padStart(5)+'Siegrate'.padStart(10)+'  95-%-Intervall'.padEnd(20)+'Punkte'.padStart(9)+'Abw.'.padStart(8)+'  Bewertung');
  for(const [m,gs] of [...MAPS.map(m=>[m,games.filter(g=>g.map===m)]),['gesamt',games]]){
    const s=W.summarize(gs,side,m==='gesamt'?kind:'karte');
    console.log(m.padEnd(11)+String(s.n).padStart(8)+String(s.wins).padStart(6)+String(s.losses).padStart(6)+String(s.draws).padStart(7)+String(s.timeouts).padStart(5)+pct(s.winRate).padStart(10)
      +('  '+(s.ci?pct(s.ci[0])+' – '+pct(s.ci[1]):'–')).padEnd(20)+pct(s.score).padStart(9)+(s.dev==null?'–':s.dev.toFixed(1)+' %').padStart(8)+'  '+s.verdict+(s.certainty?' ('+s.certainty+')':'')+(s.errors?' · '+s.errors+' fehlerhaft':''));
  }
}

// Commit des Repos; „+geändert“, wenn index.html nicht dem Commit entspricht
function commitId(){
  const root=path.resolve(__dirname,'..');
  try{ return execSync('git rev-parse --short HEAD',{cwd:root}).toString().trim()+(execSync('git status --porcelain -- index.html',{cwd:root}).toString().trim()?'+geändert':''); }catch(e){ return null; }
}
// B10/B12: Messparameter. Bei --aus bleiben die des Messlaufs erhalten, die Neuauswertung steht unter „auswertung“.
const metaOf=(games,t0)=>SAVED&&SAVED.meta
  ? {...SAVED.meta,errors:games.filter(g=>g.error).length,auswertung:{commit:commitId(),date:new Date().toISOString(),quelle:FROM}}
  : {commit:commitId(),mode:MODE,seeds:[AB+1,AB+SEEDS],maxTime:MAXT,maps:MAPS,diff:'normal',errors:games.filter(g=>g.error).length,date:new Date(t0).toISOString(),runtime:Math.round((Date.now()-t0)/1000),...(SAVED?{quelle:FROM}:{})};
const save=(games,t0)=>{ if(JSON_OUT) fs.writeFileSync(JSON_OUT,JSON.stringify({meta:metaOf(games,t0),games})); };

if(require.main===module) (async()=>{
  const queue=SAVED?[]:[...runs], games=SAVED?SAVED.games:[], t0=Date.now();
  if(!SAVED){
    const browser=await chromium.launch();
    try{
      await Promise.all([0,1,2,3].map(async()=>{ while(queue.length){ const r=queue.shift(); games.push(await play(browser,r)); process.stderr.write('.');
        if(games.length%25===0) save(games,t0); } }));  // Zwischenstand, falls der Lauf abbricht
    }finally{ await browser.close().catch(()=>{}); process.stderr.write('\n'); }
  }
  const order=g=>[MAPS.indexOf(g.map),g.seed,JSON.stringify(g.facs),JSON.stringify(g.styles)].join('|');
  games.sort((a,b)=>order(a)<order(b)?-1:1);
  // Rohdaten vor den Tabellen sichern: ein Fehler in der Auswertung kostet so nie den Messlauf
  save(games,t0);
  const M=SAVED&&SAVED.meta;
  if(SAVED) console.log(`Auswertung von ${FROM}`+(M?` (Commit ${M.commit}, Seeds ${M.seeds[0]}–${M.seeds[1]}, höchstens ${M.maxTime} s, gemessen ${M.date.slice(0,10)})`:' (altes Format ohne Messparameter)'));
  else console.log(`${games.length} Partien KI gegen KI (Normal), Seeds ${AB+1}–${AB+SEEDS} je Karte, gespiegelt, höchstens ${MAXT} s · ${Math.round((Date.now()-t0)/1000)} s Laufzeit`);
  console.log(`Siegrate = Siege / entschiedene Partien · Punkte: Unentschieden halb · Bewertung gesperrt ohne Entscheidungen oder bei über ${W.MAX_TIMEOUT*100} % Zeitüberschreitungen`);
  const lim=k=>`sehr gut ±${W.LIMITS[k][0]}, akzeptabel ±${W.LIMITS[k][1]} Prozentpunkte`;
  console.log(`Grenzen (B09): Fraktion/Startseite gesamt ${lim('fraktion')} · Spielweise ${lim('spielweise')} · einzelne Karte ${lim('karte')}`);
  if(MODE==='spielweisen'){
    for(const st of W.STYLES.filter(st=>games.some(g=>g.probe===st))) table(`Spielweise „${st}“ gegen „ausgewogen“ (aus Sicht von „${st}“)`,games.filter(g=>g.probe===st),g=>g.styles.indexOf(st),'spielweise');
    // B06: Fraktion der untersuchten Spielweise
    console.log('\nSpielweise × Fraktion (aus Sicht der untersuchten Spielweise)');
    console.log('Spielweise'.padEnd(12)+'Fraktion'.padEnd(10)+'Partien'.padStart(8)+'Siege'.padStart(6)+'Nied.'.padStart(6)+'Zeit'.padStart(5)+'Siegrate'.padStart(10)+'  95-%-Intervall');
    for(const st of W.STYLES.filter(st=>games.some(g=>g.probe===st))) for(const f of ['pakt','schwarm']){
      const gs=games.filter(g=>g.probe===st&&g.facs[g.styles.indexOf(st)]===f), s=W.summarize(gs,g=>g.styles.indexOf(st),'spielweise');
      console.log(st.padEnd(12)+f.padEnd(10)+String(s.n).padStart(8)+String(s.wins).padStart(6)+String(s.losses).padStart(6)+String(s.timeouts).padStart(5)+pct(s.winRate).padStart(10)+'  '+(s.ci?pct(s.ci[0])+' – '+pct(s.ci[1]):'–'));
    }
  }
  else table('Eisenpakt gegen Funkenschwarm (aus Sicht des Eisenpakts)',games,g=>g.facs.indexOf('pakt'),'fraktion');
  table('Kontrolle: Startseite links oben (Besitzer 0) – sollte nahe 50 % liegen',games,()=>0,'seite');
  const q=(a,p)=>W.fmtTime(W.percentile(a,p));
  console.log('\nSpieldauer'.padEnd(12)+'Mittel'.padStart(8)+'Median'.padStart(8)+'P90'.padStart(7)+'P95'.padStart(7)+'längste'.padStart(9)+' | Endspiel: Partien'.padStart(20)+'Mittel'.padStart(8)+'Median'.padStart(8)+'P90'.padStart(7)+'P95'.padStart(7)+'längstes'.padStart(10));
  const avg=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
  for(const m of [...MAPS,'gesamt']){
    const gs=games.filter(g=>(m==='gesamt'||g.map===m)&&g.winner!=null&&!g.error), d=gs.map(g=>g.time), e=gs.map(W.endPhase).filter(v=>v!=null);
    console.log(m.padEnd(11)+W.fmtTime(avg(d)).padStart(8)+W.fmtTime(W.median(d)).padStart(8)+q(d,0.9).padStart(7)+q(d,0.95).padStart(7)+W.fmtTime(d.length?Math.max(...d):null).padStart(9)
      +String(e.length).padStart(20)+W.fmtTime(avg(e)).padStart(8)+W.fmtTime(W.median(e)).padStart(8)+q(e,0.9).padStart(7)+q(e,0.95).padStart(7)+W.fmtTime(e.length?Math.max(...e):null).padStart(10));
  }
  const parties=MODE==='spielweisen'?['ausgewogen',...W.STYLES.filter(st=>games.some(g=>g.probe===st))]:['pakt','schwarm'];
  console.log('\nEinnahmen je Partie'.padEnd(20)+'Erz'.padStart(8)+'Verkauf'.padStart(9)+'Erstatt.'.padStart(9)+'Bonus'.padStart(7)+'Erz-Anteil'.padStart(11));
  for(const pa of parties){
    const inc=games.filter(g=>!g.error).flatMap(g=>[0,1].filter(o=>(MODE==='spielweisen'?g.styles[o]:g.facs[o])===pa).map(o=>g.income[o]));
    const a=k=>avg(inc.map(i=>i[k])), tot=a('erz')+a('verkauf')+a('erstattung')+a('bonus'), f=v=>v==null?'–':v.toFixed(0);
    console.log(pa.padEnd(19)+f(a('erz')).padStart(8)+f(a('verkauf')).padStart(9)+f(a('erstattung')).padStart(9)+f(a('bonus')).padStart(7)+(inc.length?pct(a('erz')/tot):'–').padStart(11));
  }
  const bad=games.filter(g=>g.error);
  if(bad.length) console.log(`\n${bad.length} fehlerhafte Partien (aus der Bewertung ausgeschlossen):`,[...new Set(bad.flatMap(g=>g.errs))].slice(0,5));
})();
module.exports={play};
