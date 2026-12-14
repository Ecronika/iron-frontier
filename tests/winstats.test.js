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
