// B08: Zeitüberschreitungen eines Vergleichslaufs über die Zeitgrenze hinaus weiterspielen und den Zustand protokollieren.
// Start: node tests/zeitlimit.js <rohdaten.json> [bis Sekunde=9000] [Takt=300] [--json datei]
// Je Partie ab 2400 s alle Takt Sekunden: Gebäude- und Schadensruhe, KI-Plan, Einheiten, Wirtschaft, Auftragsabbrüche.
const path=require('path'), fs=require('fs');
const {chromium}=require('playwright');
const W=require('./winstats');
const URL='file://'+path.resolve(__dirname,'../index.html');
const args=process.argv.slice(2), opt=k=>{ const i=args.indexOf(k); return i>=0?args.splice(i,2)[1]:null; };
const JSON_OUT=opt('--json');
const games=W.load(JSON.parse(fs.readFileSync(args[0],'utf8'))).games.filter(g=>g.res==='timeout');
const MAXT=+args[1]||9000, EVERY=+args[2]||300;

(async()=>{
  const browser=await chromium.launch(), out=[];
  await Promise.all([0,1,2,3].map(async()=>{ while(games.length){
    const r=games.shift(), p=await browser.newPage(), errs=[];
    p.on('pageerror',e=>errs.push(e.message));
    await p.goto(URL); await p.waitForTimeout(100);
    const res=await p.evaluate(([r,maxt,every])=>{
      const G=__game, log=[]; G.setSeed(r.seed*7919); G.startGame('normal','normal',r.map,r.facs,r.styles);
      while(G.endResult==null&&G.time<maxt-1e-6){
        G.step(Math.min(20,maxt-G.time));
        if(G.time>=2400&&Math.round(G.time)%every===0){ const s=G.stallInfo();
          log.push({t:s.t,ruheGebaeude:s.sinceBuildings,ruheSchaden:s.sinceDamage,plan:s.plan,einheiten:s.units,wirtschaft:s.eco,
            credits:s.credits,abbrueche:s.cancels,bewegungsabbrueche:s.aborts,erreichbar:s.reachable,untaetig:s.idle,patt:s.stalled?s.reasons:null}); }
      }
      return {res:G.endResult||'timeout',time:Math.round((G.endResult?G.endTime:G.time)*10)/10,log};
    },[r,MAXT,EVERY]);
    await p.close();
    out.push({map:r.map,seed:r.seed,facs:r.facs,styles:r.styles,...res,errs});
    const last=res.log[res.log.length-1]||{};
    console.log(`${r.map} Seed ${r.seed} ${r.facs.join('/')} ${r.styles.join('/')}: ${res.res} nach ${W.fmtTime(res.time)}`
      +(last.t?` · zuletzt (${W.fmtTime(last.t)}) Gebäuderuhe ${last.ruheGebaeude} s, Schadensruhe ${last.ruheSchaden} s, Einheiten ${last.einheiten}, Wirtschaft ${last.wirtschaft}, Plan ${JSON.stringify(last.plan)}`:''));
  }}));
  await browser.close();
  if(JSON_OUT) fs.writeFileSync(JSON_OUT,JSON.stringify(out,null,1));
})();
