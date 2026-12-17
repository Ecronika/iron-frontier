// Tests der Siegraten-Auswertung (tests/winstats.js), ohne Browser. Start: node --test tests/*.test.js
const {test}=require('node:test');
const assert=require('node:assert');
const W=require('./winstats');
const g=(res,winner,extra={})=>({map:'steppe',seed:1,facs:['pakt','schwarm'],styles:['ausgewogen','ausgewogen'],res,winner,time:600,...extra});
const pakt=x=>x.facs.indexOf('pakt');

test('T22: ausschließlich Zeitüberschreitungen ergeben keine Siegrate und keine Balancebewertung',()=>{
  const s=W.summarize(Array.from({length:24},()=>g('timeout',null)),pakt);
  assert.strictEqual(s.timeouts,24); assert.strictEqual(s.decided,0);
  assert.strictEqual(s.winRate,null); assert.strictEqual(s.ci,null); assert.strictEqual(s.score,null);
  assert.strictEqual(s.verdict,'nicht auswertbar');
});

test('T23: reguläre Unentschieden und Zeitüberschreitungen werden getrennt gezählt',()=>{
  const games=[g('win',0),g('win',0),g('loss',1),g('draw',null),g('timeout',null)];
  const s=W.summarize(games,pakt);
  assert.deepStrictEqual([s.wins,s.losses,s.draws,s.timeouts,s.decided],[2,1,1,1,3]);
  assert.strictEqual(s.winRate,2/3,'Siegrate nur über entschiedene Partien');
  assert.strictEqual(s.score,2.5/4,'Unentschieden halb, Zeitüberschreitung gar nicht');
  assert.deepStrictEqual(s.ci,W.wilson(2,3));
  assert.strictEqual(s.verdict,'nicht auswertbar','20 % Zeitüberschreitungen sperren die Bewertung');
  // Perspektive: Pakt auf Startseite 1 gewinnt (Ergebnis „loss“ aus Sicht von Besitzer 0)
  const t=W.summarize([g('loss',1,{facs:['schwarm','pakt']})],pakt);
  assert.strictEqual(t.wins,1);
  // ohne Zeitüberschreitungen wird bewertet
  assert.strictEqual(W.summarize([g('win',0),g('loss',1)],pakt).verdict,'sehr gut');
});

test('T25: Median bei gerader Anzahl und Zeitformat ohne „1:60“',()=>{
  assert.strictEqual(W.median([120,60]),90); assert.strictEqual(W.median([3,1,2]),2); assert.strictEqual(W.median([]),null);
  assert.strictEqual(W.fmtTime(119.8),'2:00'); assert.strictEqual(W.fmtTime(59.4),'0:59'); assert.strictEqual(W.fmtTime(3020),'50:20');
  assert.strictEqual(W.fmtTime(null),'–');
});

test('T28: Spielweisenvergleich vollständig gekreuzt – je Seed und Spielweise vier Partien',()=>{
  const runs=W.buildRuns('spielweisen',['steppe'],2,100);
  assert.strictEqual(runs.length,2*W.STYLES.length*4);
  for(const st of W.STYLES) for(const seed of [101,102]){
    const r=runs.filter(x=>x.probe===st&&x.seed===seed);
    const combos=r.map(x=>{ const o=x.styles.indexOf(st); return o+':'+x.facs[o]; }).sort();
    assert.deepStrictEqual(combos,['0:pakt','0:schwarm','1:pakt','1:schwarm'],st+' '+seed);
    for(const x of r) assert.ok(x.styles.includes('ausgewogen'));
  }
  // Fraktionsvergleich: beide Startseiten je Seed
  const f=W.buildRuns('fraktionen',['steppe','flusstal'],3);
  assert.strictEqual(f.length,12); assert.deepStrictEqual([...new Set(f.map(x=>x.seed))],[1,2,3]);
});

test('Endspieldauer: nur entschiedene Partien, ab der früheren Ausfallphase',()=>{
  assert.strictEqual(W.endPhase(g('win',0,{time:900,econEnd:[null,700]})),200);
  assert.strictEqual(W.endPhase(g('win',0,{time:900,econEnd:[850,700]})),200);
  assert.strictEqual(W.endPhase(g('timeout',null,{time:3000,econEnd:[2000,null]})),null);
  assert.strictEqual(W.endPhase(g('win',0,{econEnd:[null,null]})),null);
});

test('T29 (B09): eigene Bewertungsgrenzen für Fraktion, Startseite, Spielweise und Karte',()=>{
  // 54 % Siegrate: für Fraktionen akzeptabel, für Spielweisen sehr gut; 58 %: Fraktion untersuchen, Karte akzeptabel
  const games=(w,l)=>[...Array(w)].map(()=>g('win',0)).concat([...Array(l)].map(()=>g('loss',1)));
  assert.strictEqual(W.summarize(games(54,46),pakt,'fraktion').verdict,'akzeptabel');
  assert.strictEqual(W.summarize(games(54,46),pakt,'spielweise').verdict,'sehr gut');
  assert.strictEqual(W.summarize(games(58,42),pakt,'seite').verdict,'untersuchen');
  assert.strictEqual(W.summarize(games(58,42),pakt,'karte').verdict,'akzeptabel');
  assert.strictEqual(W.summarize(games(61,39),pakt,'spielweise').verdict,'untersuchen');
  // statistische Sicherheit: 85 von 96 liegt mit dem ganzen Intervall außerhalb von 40–60 %
  assert.strictEqual(W.summarize(games(85,11),pakt,'spielweise').certainty,'gesichert');
  assert.strictEqual(W.summarize(games(13,11),pakt,'spielweise').certainty,'unsicher');
  assert.strictEqual(W.summarize(games(500,500),pakt,'spielweise').certainty,'im Ziel gesichert');
});

test('T30 (B10): fehlerhafte Partien zählen in keiner Kennzahl, bleiben aber erkennbar',()=>{
  const s=W.summarize([g('win',0),g('loss',1),g('win',0,{error:true,errs:['x is undefined']})],pakt);
  assert.deepStrictEqual([s.n,s.errors,s.wins,s.losses],[2,1,1,1]);
  // altes und neues Rohdatenformat
  assert.deepStrictEqual(W.load([g('win',0)]).games.length,1);
  assert.strictEqual(W.load({meta:{commit:'abc'},games:[]}).meta.commit,'abc');
});

test('Perzentile der Spieldauer (P90/P95) mit Interpolation',()=>{
  const a=[...Array(11)].map((_,i)=>i*100); // 0 … 1000
  assert.strictEqual(W.percentile(a,0.9),900); assert.strictEqual(W.percentile(a,0.95),950);
  assert.strictEqual(W.percentile([5],0.95),5); assert.strictEqual(W.percentile([],0.9),null);
});

test('T39 (B09): exakte Grenzwerte 45, 48, 52 und 55 % zählen zur besseren Stufe',()=>{
  const games=(w,l)=>[...Array(w)].map(()=>g('win',0)).concat([...Array(l)].map(()=>g('loss',1)));
  const v=(w,kind)=>W.summarize(games(w,100-w),pakt,kind).verdict;
  assert.deepStrictEqual([45,48,50,52,55].map(w=>v(w,'fraktion')),['akzeptabel','sehr gut','sehr gut','sehr gut','akzeptabel']);
  assert.deepStrictEqual([40,45,55,60].map(w=>v(w,'spielweise')),['akzeptabel','sehr gut','sehr gut','akzeptabel']);
  assert.strictEqual(v(39,'karte'),'untersuchen'); assert.strictEqual(v(44,'seite'),'untersuchen');
});

// Messskript tests/winrate.js (B10/B12): Fehlerbehandlung je Partie und Neuauswertung gespeicherter Rohdaten
const fs=require('fs'), os=require('os'), path=require('path'), {execFileSync}=require('child_process');
const WINRATE=path.join(__dirname,'winrate.js');
const tmp=name=>path.join(fs.mkdtempSync(path.join(os.tmpdir(),'winrate-')),name);
const META={commit:'abc1234',mode:'fraktionen',seeds:[401,412],maxTime:3000,maps:['grenzland','steppe'],diff:'normal',errors:0,date:'2026-12-16T03:03:17.167Z',runtime:4275};
const runAus=(file,...extra)=>execFileSync(process.execPath,[WINRATE,'--aus',file,...extra],{env:process.env,encoding:'utf8',stdio:['ignore','pipe','pipe']});

test('T36 (B10): eine Ausnahme während einer Partie wird als Fehlerpartie gespeichert, die Seite geschlossen',async()=>{
  const {play}=require('./winrate');
  let closed=0;
  const page={on(){},async goto(){},async waitForTimeout(){},async evaluate(){ throw new Error('Simulationsfehler'); },async close(){ closed++; }};
  const r={map:'steppe',seed:7,facs:['pakt','schwarm'],styles:['ausgewogen','ausgewogen']};
  const g1=await play({async newPage(){ return page; }},r,'about:blank');
  assert.strictEqual(g1.error,true); assert.strictEqual(g1.res,'error'); assert.strictEqual(g1.seed,7);
  assert.ok(g1.errs.includes('Simulationsfehler')); assert.strictEqual(closed,1,'Seite auch im Fehlerfall geschlossen');
  // auch eine Seite, die sich gar nicht öffnen lässt, beendet nur diese Partie
  const g2=await play({async newPage(){ throw new Error('Browser weg'); }},r,'about:blank');
  assert.deepStrictEqual([g2.error,g2.errs],[true,['Browser weg']]);
  assert.strictEqual(W.summarize([g1,g2],pakt).errors,2);
});

test('T37 (B10): ausschließlich fehlerhafte Partien ergeben eine gültige Auswertung',()=>{
  const games=[];
  for(const map of META.maps) for(const facs of W.FACS) games.push({map,seed:401,facs,styles:['ausgewogen','ausgewogen'],res:'error',winner:null,error:true,errs:['boom']});
  const f=tmp('fehler.json'); fs.writeFileSync(f,JSON.stringify({meta:{...META,errors:4},games}));
  const out=runAus(f);  // wirft bei Exit-Code ≠ 0
  assert.match(out,/gesamt +0 .*nicht auswertbar · 4 fehlerhaft/);
  assert.match(out,/\npakt +– +– +– +– +–\n/);
  assert.match(out,/4 fehlerhafte Partien/);
});

test('T38 (B12): --aus mit --json behält Commit, Seeds, Laufzeit und Messzeitpunkt des Messlaufs',()=>{
  const games=META.maps.flatMap(map=>W.FACS.map((facs,i)=>({map,seed:401,facs,styles:['ausgewogen','ausgewogen'],res:i?'loss':'win',winner:i,time:900,income:[{erz:1,verkauf:0,erstattung:0,bonus:0},{erz:1,verkauf:0,erstattung:0,bonus:0}]})));
  const f=tmp('roh.json'), out=tmp('neu.json');
  fs.writeFileSync(f,JSON.stringify({meta:META,games}));
  assert.match(runAus(f,'--json',out),/Commit abc1234, Seeds 401–412/);
  const d=JSON.parse(fs.readFileSync(out,'utf8'));
  for(const k of ['commit','mode','seeds','maxTime','maps','date','runtime']) assert.deepStrictEqual(d.meta[k],META[k],k);
  assert.strictEqual(d.meta.auswertung.quelle,f); assert.ok(d.meta.auswertung.date>META.date);
  assert.strictEqual(d.games.length,games.length);
});
