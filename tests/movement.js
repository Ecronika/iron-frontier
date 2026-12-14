// Bewegungs-Messszenarien (Vergleichsbasis für 0.3.2): node tests/movement.js [datei.html]
// Jedes Szenario läuft auf einer freigeräumten Fläche der Karte Grenzland mit festem Seed,
// die Umweg-Szenarien auf der unveränderten Felsenschlucht (MAP).
// Restweg: Wegstrecke jeder Einheit zum angeklickten Gruppenziel (max.) und Einheiten auf der falschen Seite eines Hindernisses.
// Ergebnis je Einheit: am Ziel · Ersatzfeld (Auftrag regulär beendet, Ziel unerreichbar) · abgebrochen (Fortschrittswächter)
// · Ziel verloren (Angriffsziel zerstört) · aktiv (Auftrag läuft am Ende noch).
const path=require('path');
const {chromium}=require('playwright');
const FILE=process.argv[2]?path.resolve(process.argv[2]):path.resolve(__dirname,'../index.html');

const ONLY=process.argv[3];
const MAP={umweg:'schlucht',umweggruppe:'schlucht'};
const SCEN={
  // 20 Panzer über offenes Gelände
  offen20:G=>{ const us=[]; for(let i=0;i<20;i++) us.push(G.addUnit('tank',(24+i%5)*32+16,(30+Math.floor(i/5))*32+16,0)); G.issueMove(us,52,32,false); return {us,limit:60}; },
  // 40 gemischte Einheiten durch eine ein Feld breite Lücke in einer Wasserwand
  engstelle40:(G,W)=>{ for(let y=22;y<=58;y++) if(y!==40) W(40,y); const us=[]; for(let i=0;i<40;i++) us.push(G.addUnit(i%2?'tank':'rifle',(26+i%8)*32+16,(36+Math.floor(i/8))*32+16,0)); G.issueMove(us,52,40,false); return {us,limit:120}; },
  // zwei Gruppen mit kreuzenden Wegen
  kreuzung:G=>{ const a=[],b=[]; for(let i=0;i<16;i++){ a.push(G.addUnit('tank',(24+i%4)*32+16,(38+Math.floor(i/4))*32+16,0)); b.push(G.addUnit('tank',(38+i%4)*32+16,(24+Math.floor(i/4))*32+16,0)); }
    G.issueMove(a,56,40,false); G.issueMove(b,40,56,false); return {us:a.concat(b),limit:60}; },
  // Ziel wird während der Fahrt verbaut
  zielverbaut:G=>{ const us=[]; for(let i=0;i<10;i++) us.push(G.addUnit('tank',(26+i%5)*32+16,(38+Math.floor(i/5))*32+16,0)); G.issueMove(us,50,40,false); G.step(2); G.addBuilding('factory',49,39,0); return {us,limit:40}; },
  // 4 Sammler an einer Raffinerie, Erzfeld 10 Felder entfernt
  sammler4:G=>{ const r=G.addBuilding('refinery',30,30,0); for(let y=40;y<44;y++) for(let x=28;x<36;x++) G.ore[y*80+x]=2000; const us=[]; for(let i=0;i<4;i++) us.push(G.addUnit('harvester',(29+i)*32+16,33*32+16,0)); return {us,limit:120,harv:true}; },
  // Gegenverkehr: je 20 Einheiten in beide Richtungen durch dieselbe Lücke
  gegenverkehr:(G,W)=>{ for(let y=22;y<=58;y++) if(y!==40) W(40,y); const a=[],b=[]; for(let i=0;i<20;i++){ a.push(G.addUnit(i%2?'tank':'rifle',(28+i%5)*32+16,(38+Math.floor(i/5))*32+16,0)); b.push(G.addUnit(i%2?'tank':'rifle',(48+i%5)*32+16,(38+Math.floor(i/5))*32+16,0)); }
    G.issueMove(a,54,40,false); G.issueMove(b,26,40,false); return {us:a.concat(b),limit:120}; },
  // gemischte Gruppe (Infanterie, Panzer, Raider): Ankunftsspanne zwischen erster und letzter Einheit
  gemischt:G=>{ const us=[]; const ty=['rifle','tank','raider','rocket']; for(let i=0;i<16;i++) us.push(G.addUnit(ty[i%4],(24+i%4)*32+16,(38+Math.floor(i/4))*32+16,0)); G.issueMove(us,54,40,false); return {us,limit:60,spread:true}; },
  // Angriff auf ein Gebäude auf einer Insel außer Reichweite: der Auftrag darf nicht ewig laufen
  insel:(G,W)=>{ for(let y=36;y<=44;y++) for(let x=46;x<=54;x++) if(Math.max(Math.abs(x-50),Math.abs(y-40))>=3) W(x,y); const t=G.addBuilding('power',49,39,1); const us=[]; for(let i=0;i<4;i++) us.push(G.addUnit('rifle',(26+i)*32+16,40*32+16,0)); G.issueAttack(us,t,false); return {us,limit:90}; },
  // Felsenschlucht: sechs Einzelfahrten mit großen Umwegen (Luftlinie 3–25 Felder, Weg 65–117 Wegpunkte)
  umweg:G=>{ const us=[[29,47,31,49],[47,29,31,49],[47,35,48,30],[29,53,48,30],[47,23,31,49],[35,41,31,49]].map(([sx,sy,tx,ty])=>{ const u=G.addUnit('rifle',sx*32+16,sy*32+16,0); G.issueMove([u],tx,ty,false); return u; }); return {us,limit:120}; },
  // Felsenschlucht: gemischte Gruppe von 29/47 um das Felsmassiv nach 31/49
  umweggruppe:G=>{ const ty=['rifle','tank','raider','rocket'], us=[];
    for(let r=0;us.length<8&&r<6;r++) for(let y=47-r;y<=47+r&&us.length<8;y++) for(let x=29-r;x<=29+r&&us.length<8;x++) if(Math.max(Math.abs(x-29),Math.abs(y-47))===r&&G.passable(x,y)) us.push(G.addUnit(ty[us.length%4],x*32+16,y*32+16,0));
    G.issueMove(us,31,49,false); return {us,limit:120,spread:true}; },
  // 100 Einheiten in Bewegung: Rechenzeit
  last100:G=>{ const us=[]; for(let i=0;i<100;i++) us.push(G.addUnit(['tank','rifle','rocket','ltank'][i%4],(23+i%10)*32+16,(25+Math.floor(i/10))*32+16,0)); G.issueMove(us.slice(0,50),54,30,false); G.issueMove(us.slice(50),54,48,false); return {us,limit:60,perf:true}; },
};

(async()=>{
  const browser=await chromium.launch(), out=[];
  for(const name in SCEN){ if(ONLY&&name!==ONLY) continue;
    const p=await browser.newPage(); await p.goto('file://'+FILE); await p.waitForTimeout(100);
    const r=await p.evaluate(([name,src,map])=>{ const G=__game; G.setSeed(4242); G.startGame('normal',null,map||'grenzland');
      G.AIS[1]=null; // keine KI-Eingriffe
      for(const e of G.entities().filter(e=>e.kind==='u')) G.removeEntity(e);
      if(!map) for(let y=20;y<=60;y++) for(let x=20;x<=60;x++){ G.terrain[y*80+x]=0; G.ore[y*80+x]=0; }
      const W=(x,y)=>{ G.terrain[y*80+x]=2; };
      // Gruppenziel je Einheit mitschreiben (angeklicktes Feld, nicht der Formationsplatz)
      const grp=new Map(); for(const k of ['issueMove','issueAttackMove']){ const f=G[k]; G[k]=(us,tx,ty,q)=>{ for(const u of us) grp.set(u,[tx,ty]); return f(us,tx,ty,q); }; }
      const fn=(new Function('return '+src))(); const s=fn(G,W);
      const goal=new Map(s.us.map(u=>[u,u.orders[0]&&u.orders[0].x!==undefined?[u.orders[0].x,u.orders[0].y]:null]));
      const target=new Map(s.us.map(u=>[u,u.orders[0]&&u.orders[0].t]));
      const t0=performance.now(); let t=0, done=null, jam=0; const step=1/G.SIM_HZ;
      const last=new Map(s.us.map(u=>[u,[u.x,u.y]])); const arr=new Map();
      while(t<s.limit){ G.step(step); t+=step;
        // Stau: Einheit hat einen Weg, kommt aber kaum voran (unter 20 % ihres Grundtempos)
        // gemessen in Fenstern von 0,5 s, damit das Einrasten auf Wegpunkte nicht als Stau zählt
        if(G.tick%30===0) for(const u of s.us){ const [lx,ly]=last.get(u); if(u.path.length&&Math.hypot(u.x-lx,u.y-ly)<G.UNITS[u.type].speed*60*0.5*0.2) jam+=0.5; last.set(u,[u.x,u.y]); }
        if(s.spread) for(const u of s.us) if(!u.orders.length&&!arr.has(u)) arr.set(u,t);
        if(done===null&&!s.harv&&s.us.every(u=>u.dead||!u.orders.length)) done=t; if(done!==null&&!s.perf) break; }
      const ms=performance.now()-t0;
      const left=s.us.filter(u=>!u.dead&&u.orders.length).length;
      const moving=s.us.filter(u=>!u.dead&&u.path.length).length;
      const far=s.us.filter(u=>{ const g=goal.get(u); return g&&Math.hypot(u.x-(g[0]*32+16),u.y-(g[1]*32+16))>1.5*32; }).length;
      // Restweg zum Gruppenziel (Wegstrecke in Feldern): zeigt Einheiten, die auf der falschen Seite eines Hindernisses stehen
      // „falsche Seite“: Restweg deutlich länger als die Luftlinie (gleiche Regel wie fitSlots im Spiel)
      const fields={}; let restMax=0, rest3=0;
      for(const [u,[tx,ty]] of grp){ if(u.dead) continue; const key=tx+','+ty;
        // Ziel verbaut: vom Rand des Hindernisses aus messen
        const st=[]; for(let r=0;!st.length&&r<6;r++) for(let y=ty-r;y<=ty+r;y++) for(let x=tx-r;x<=tx+r;x++) if(G.passable(x,y)) st.push([x,y]);
        const d=fields[key]||(fields[key]=G.distField(st));
        const ux=Math.floor(u.x/32), uy=Math.floor(u.y/32), v=d[uy*80+ux]; restMax=Math.max(restMax,v); if(v>1.5*Math.hypot(ux-tx,uy-ty)+2) rest3++; }
      const res={ziel:0,ersatz:0,abbruch:0,verloren:0,aktiv:0};
      if(!s.harv) for(const u of s.us){ if(u.dead) continue; const g=goal.get(u), tg=target.get(u);
        if(u.orders.length) res.aktiv++;
        else if(u.pwAbort!==undefined) res.abbruch++;
        else if(tg&&tg.dead) res.verloren++;
        else if(g&&Math.hypot(u.x-(g[0]*32+16),u.y-(g[1]*32+16))<=1.5*32) res.ziel++;
        else res.ersatz++; }
      const at=[...arr.values()]; return {name,res,rest:grp.size?(restMax===Infinity?'∞':restMax.toFixed(1))+' / '+rest3:'',far,jam:+jam.toFixed(1),spread:at.length?+(Math.max(...at)-Math.min(...at)).toFixed(1):null,done:done===null?null:+done.toFixed(1),left,moving,n:s.us.length,msPerSimSec:+(ms/t).toFixed(1),harvested:s.harv?Math.round(G.stats[0].harvested):undefined};
    },[name,SCEN[name].toString(),MAP[name]]);
    out.push(r); await p.close();
  }
  await browser.close();
  console.log('Szenario'.padEnd(13),'Einh.'.padStart(5),'fertig nach'.padStart(12),'offen'.padStart(6),'ms/Spielsek.'.padStart(13),'Erz'.padStart(7),'Stau (Einh.·s)'.padStart(15),'nicht am Ziel'.padStart(14),'Ankunftsspanne'.padStart(15),'  Ziel/Ersatz/Abbruch/verloren/aktiv','  Restweg max / falsche Seite');
  for(const r of out) console.log(r.name.padEnd(13),String(r.n).padStart(5),(r.done===null?'–':r.done+' s').padStart(12),String(r.left).padStart(6),String(r.msPerSimSec).padStart(13),String(r.harvested??'').padStart(7),String(r.jam).padStart(15),String(r.harv?'':r.far).padStart(14),(r.spread===null?'':r.spread+' s').padStart(15),(r.harv?'':'  '+[r.res.ziel,r.res.ersatz,r.res.abbruch,r.res.verloren,r.res.aktiv].join('/')).padEnd(36),r.rest);
})();
