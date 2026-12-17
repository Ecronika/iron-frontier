// Karteneigenschaften für die kartenspezifische Balance (0.4 Teil 2b). Start: node tests/karten.js [Karten]
// Je Karte: Fahrstrecke zwischen den Basen, Erz nach Wegstrecke von der eigenen Basis (beide Seiten getrennt),
// umkämpftes und unerreichbares Erz, Übergänge über die Kartenmitte (Anzahl und Breite) und Anteil befahrbarer Felder.
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
const MAPS=process.argv[2]?process.argv[2].split(','):['grenzland','flusstal','schlucht','steppe'];
// Analyse einer Karte im Browser. Beide Seiten werden getrennt gemessen (B11): Bezugspunkt der Gegenseite ist der
// Punktspiegel des eigenen (x → 79−x, y → 79−y), nicht dieselbe relative Lage an der gegnerischen Kommandozentrale.
function analyse(m){
  const G=__game; G.setSeed(1); G.startGame('normal','normal',m);
  const W=80, ore=G.ore;
  const hq=G.entities().find(e=>e.owner===0&&e.type==='hq');
  // Wegstrecke ab dem Feld vor der Kommandozentrale (Gebäude blockieren ihre eigenen Felder)
  const s0=[hq.tx+1,hq.ty+hq.h], s1=[W-1-s0[0],W-1-s0[1]];
  const d=[G.distField([s0]),G.distField([s1])], route=Math.round(d[0][s1[1]*W+s1[0]]);
  // Erz je Seite nach eigener Wegstrecke: nah (≤ 25), mittel (25–40), fern (> 40); umkämpft (Wegunterschied < 8) und
  // unerreichbar (von keiner Basis aus befahrbar) gelten für die ganze Karte
  const sides=[0,1].map(()=>({near:0,mid:0,far:0}));
  let contested=0,unreachable=0,total=0,pass=0;
  for(let i=0;i<W*W;i++){
    if(G.passable(i%W,Math.floor(i/W))) pass++;
    if(!ore[i]) continue;
    total+=ore[i];
    const a=d[0][i], b=d[1][i];
    if(!isFinite(a)&&!isFinite(b)){ unreachable+=ore[i]; continue; }
    if(Math.abs(a-b)<8){ contested+=ore[i]; continue; }
    const o=a<b?0:1, s=sides[o], v=d[o][i];
    if(v<=25) s.near+=ore[i]; else if(v<=40) s.mid+=ore[i]; else s.far+=ore[i];
  }
  // Übergänge über die Mittel-Diagonale x+y=79: zusammenhängende befahrbare Abschnitte und ihre Breite
  const gaps=[]; let run=0;
  for(let x=0;x<W;x++){ const y=W-1-x, ok=G.passable(x,y); if(ok) run++; if((!ok||x===W-1)&&run){ gaps.push(run); run=0; } }
  return {map:m,route,sides,contested,unreachable,total,pass:pass/(W*W),gaps};
}
async function analyseMaps(browser,maps,url=URL){
  const p=await browser.newPage(), rows=[];
  try{ for(const m of maps){ await p.goto(url); await p.waitForTimeout(100); rows.push(await p.evaluate(analyse,m)); } }  // startGame nur einmal je Seite
  finally{ await p.close(); }
  return rows;
}
module.exports={analyseMaps};

if(require.main===module) (async()=>{
  const browser=await chromium.launch(), rows=await analyseMaps(browser,MAPS);
  await browser.close();
  const k=v=>(v/1000).toFixed(1).padStart(7)+' k';
  console.log('Karte'.padEnd(11)+'Fahrweg'.padStart(8)+'Erz ≤25'.padStart(10)+'Erz 25–40'.padStart(11)+'Erz >40'.padStart(10)+'umkämpft'.padStart(10)+'unerreichb.'.padStart(12)+'befahrbar'.padStart(10)+'  Übergänge Mitte (Breite in Feldern)');
  for(const r of rows){
    const [a,b]=r.sides, sym=a.near===b.near&&a.mid===b.mid&&a.far===b.far;
    console.log(r.map.padEnd(11)+String(r.route).padStart(8)+k(a.near)+k(a.mid).padStart(11)+k(a.far)+k(r.contested)+k(r.unreachable).padStart(12)+((r.pass*100).toFixed(0)+' %').padStart(10)+'  '+r.gaps.length+': '+r.gaps.join(', ')+(sym?'':'  ⚠ Seiten ungleich: '+JSON.stringify(r.sides)));
  }
  console.log('Erz ≤25/25–40/>40 je Seite (beide Seiten getrennt gemessen, bei Ungleichheit Warnung), Wegstrecke ab der eigenen Kommandozentrale.');
  console.log('umkämpft = Wegunterschied zu beiden Basen unter 8 Feldern, unerreichbar = von keiner Basis befahrbar; beide für die ganze Karte.');
})();
