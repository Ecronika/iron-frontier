// Karteneigenschaften für die kartenspezifische Balance (0.4 Teil 2b). Start: node tests/karten.js [Karten]
// Je Karte: Fahrstrecke zwischen den Basen, Erz nach Wegstrecke von der eigenen Basis, Übergänge über die Kartenmitte
// (Anzahl und Breite) und Anteil befahrbarer Felder.
const path=require('path');
const {chromium}=require('playwright');
const URL='file://'+path.resolve(__dirname,'../index.html');
const MAPS=process.argv[2]?process.argv[2].split(','):['grenzland','flusstal','schlucht','steppe'];
(async()=>{
  const browser=await chromium.launch(), p=await browser.newPage(), rows=[];
  for(const map of MAPS){
  await p.goto(URL); await p.waitForTimeout(100);
  rows.push(await p.evaluate(m=>{
    const G=__game; G.setSeed(1); G.startGame('normal','normal',m);
    const W=80, ore=G.ore;
    const hq=[0,1].map(o=>G.entities().find(e=>e.owner===o&&e.type==='hq'));
    // Wegstrecke ab dem Feld vor der Kommandozentrale (Gebäude blockieren ihre eigenen Felder)
    const start=h=>[h.tx+1,h.ty+h.h];
    const d0=G.distField([start(hq[0])]), d1=G.distField([start(hq[1])]);
    const [sx,sy]=start(hq[1]), route=Math.round(d0[sy*W+sx]);
    // Erz: nah (≤ 25 Felder Weg), mittel (25–40), umkämpft (Wegunterschied zu beiden Basen < 8)
    let near=0,mid=0,far=0,contested=0,fields=0,pass=0;
    for(let i=0;i<W*W;i++){
      if(G.passable(i%W,Math.floor(i/W))) pass++;
      if(!ore[i]) continue;
      const a=d0[i], b=d1[i];
      if(Math.abs(a-b)<8) contested+=ore[i]; else if(a<b){ if(a<=25) near+=ore[i]; else if(a<=40) mid+=ore[i]; else far+=ore[i]; }
    }
    // Übergänge über die Mittel-Diagonale x+y=79: zusammenhängende befahrbare Abschnitte und ihre Breite
    const gaps=[]; let run=0;
    for(let x=0;x<W;x++){ const y=W-1-x, ok=G.passable(x,y); if(ok) run++; if((!ok||x===W-1)&&run){ gaps.push(run); run=0; } }
    return {map:m,route,near,mid,far,contested,pass:pass/(W*W),gaps};
  },map));
  }
  await browser.close();
  const k=v=>(v/1000).toFixed(1).padStart(7)+' k';
  console.log('Karte'.padEnd(11)+'Fahrweg'.padStart(8)+'Erz ≤25'.padStart(10)+'Erz 25–40'.padStart(11)+'Erz >40'.padStart(10)+'umkämpft'.padStart(10)+'befahrbar'.padStart(10)+'  Übergänge Mitte (Breite in Feldern)');
  for(const r of rows) console.log(r.map.padEnd(11)+String(r.route).padStart(8)+k(r.near)+k(r.mid).padStart(11)+k(r.far)+k(r.contested)+((r.pass*100).toFixed(0)+' %').padStart(10)+'  '+r.gaps.length+': '+r.gaps.join(', '));
  console.log('Erz je Seite (gespiegelt gleich), Wegstrecke ab der eigenen Kommandozentrale; umkämpft = Wegunterschied zu beiden Basen unter 8 Feldern.');
})();
