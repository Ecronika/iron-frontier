// Auswertung der Vergleichspartien (ohne Browser, von tests/winrate.js und tests/winstats.test.js genutzt).
// Eine Partie: {map, seed, facs:[f0,f1], styles:[s0,s1], res:'win'|'loss'|'draw'|'timeout', winner:0|1|null, time, ...}

const FACS=[['pakt','schwarm'],['schwarm','pakt']];
const STYLES=['angriff','wirtschaft','defensiv'];

// Partien je Seed. fraktionen: beide Startseiten mit vertauschten Fraktionen.
// spielweisen (B05): für jede Spielweise vier Partien je Seed, gekreuzt über Fraktion und Startseite.
function buildRuns(mode,maps,seeds,offset=0){
  const runs=[];
  for(const map of maps) for(let s=offset+1;s<=offset+seeds;s++){
    if(mode==='spielweisen') for(const st of STYLES) for(const facs of FACS) for(const styles of [[st,'ausgewogen'],['ausgewogen',st]])
      runs.push({map,seed:s,facs,styles,probe:st});
    else for(const facs of FACS) runs.push({map,seed:s,facs,styles:['ausgewogen','ausgewogen']});
  }
  return runs;
}

// 95-%-Wilson-Intervall für k Erfolge in n Versuchen (null ohne Versuche)
function wilson(k,n){
  if(!n) return null;
  const z=1.96, p=k/n, d=1+z*z/n, c=p+z*z/(2*n), w=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n));
  return [(c-w)/d,(c+w)/d];
}

// Höchstens dieser Anteil Zeitüberschreitungen, sonst ist die Bewertung gesperrt
const MAX_TIMEOUT=0.1;
// Tobias' Zielwerte für Fraktionsunterschiede, angewandt auf die Abweichung der Siegrate von 50 %
const grade=d=>d<=2?'sehr gut':d<=5?'ok':d<=8?'untersuchen':'korrigieren';

// Kennzahlen aus Sicht der Partei, die in Partie g auf Startseite side(g) spielt (B01):
// winRate nur über entschiedene Partien, score zählt reguläre Unentschieden halb, Zeitüberschreitungen zählen nirgends
function summarize(games,side){
  const wins=games.filter(g=>g.winner!=null&&g.winner===side(g)).length;
  const losses=games.filter(g=>g.winner!=null&&g.winner!==side(g)).length;
  const draws=games.filter(g=>g.res==='draw').length;
  const timeouts=games.filter(g=>g.res==='timeout').length;
  const decided=wins+losses, completed=decided+draws;
  const winRate=decided?wins/decided:null, score=completed?(wins+0.5*draws)/completed:null;
  const ci=wilson(wins,decided), dev=winRate==null?null:Math.abs(winRate-0.5)*100;
  const blocked=!decided||timeouts/games.length>MAX_TIMEOUT;
  return {n:games.length,wins,losses,draws,timeouts,decided,winRate,score,ci,dev,
    verdict:blocked?'nicht auswertbar':grade(dev)};
}

// Median (bei gerader Anzahl Mittel der beiden mittleren Werte), null bei leerer Liste
function median(a){
  if(!a.length) return null;
  const s=[...a].sort((x,y)=>x-y), m=s.length>>1;
  return s.length%2?s[m]:(s[m-1]+s[m])/2;
}
// Spielzeit m:ss, auf ganze Sekunden gerundet (nie „1:60“)
function fmtTime(t){
  if(t==null||!isFinite(t)) return '–';
  const s=Math.round(t);
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');
}
// Endspieldauer: Spielende minus Beginn der letzten Ausfallphase der früher ausgefallenen Seite (nur entschiedene Partien)
function endPhase(g){
  const e=(g.econEnd||[]).filter(v=>v!=null);
  return e.length&&g.winner!=null?g.time-Math.min(...e):null;
}

module.exports={FACS,STYLES,buildRuns,wilson,summarize,median,fmtTime,endPhase,MAX_TIMEOUT};
