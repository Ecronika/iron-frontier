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
// Bewertungsgrenzen je Messgröße (B09): Abweichung der Siegrate von 50 % in Prozentpunkten [sehr gut, akzeptabel].
// Fraktionen und Startseiten gesamt streng, KI-Spielweisen und einzelne Karten weiter.
const LIMITS={fraktion:[2,5],seite:[2,5],spielweise:[5,10],karte:[5,10]};
// EPS: |0.52-0.5|*100 ergibt 2.0000000000000018, exakte Grenzwerte zählen zur besseren Stufe (B09)
const EPS=1e-9;
const grade=(d,kind='fraktion')=>{ const [a,b]=LIMITS[kind]; return d<=a+EPS?'sehr gut':d<=b+EPS?'akzeptabel':'untersuchen'; };
// Statistische Sicherheit: liegt das ganze 95-%-Intervall außerhalb des akzeptablen Bereichs, ist die Abweichung gesichert;
// liegt die Siegrate außerhalb, das Intervall aber noch teilweise im Bereich, ist sie nur ein Hinweis.
function certainty(ci,kind){
  if(!ci) return null;
  const b=LIMITS[kind][1]/100;
  return ci[1]<0.5-b-EPS||ci[0]>0.5+b+EPS?'gesichert':ci[0]>=0.5-b-EPS&&ci[1]<=0.5+b+EPS?'im Ziel gesichert':'unsicher';
}

// Kennzahlen aus Sicht der Partei, die in Partie g auf Startseite side(g) spielt (B01):
// winRate nur über entschiedene Partien, score zählt reguläre Unentschieden halb, Zeitüberschreitungen zählen nirgends.
// Partien mit Skriptfehlern (B10) werden nur gezählt (errors) und fließen in keine Kennzahl ein.
// kind wählt die Bewertungsgrenzen (B09).
function summarize(all,side,kind='fraktion'){
  const games=all.filter(g=>!g.error), errors=all.length-games.length;
  const wins=games.filter(g=>g.winner!=null&&g.winner===side(g)).length;
  const losses=games.filter(g=>g.winner!=null&&g.winner!==side(g)).length;
  const draws=games.filter(g=>g.res==='draw').length;
  const timeouts=games.filter(g=>g.res==='timeout').length;
  const decided=wins+losses, completed=decided+draws;
  const winRate=decided?wins/decided:null, score=completed?(wins+0.5*draws)/completed:null;
  const ci=wilson(wins,decided), dev=winRate==null?null:Math.abs(winRate-0.5)*100;
  const blocked=!decided||timeouts/games.length>MAX_TIMEOUT;
  return {n:games.length,errors,wins,losses,draws,timeouts,decided,winRate,score,ci,dev,
    verdict:blocked?'nicht auswertbar':grade(dev,kind),certainty:blocked?null:certainty(ci,kind)};
}

// Median (bei gerader Anzahl Mittel der beiden mittleren Werte), null bei leerer Liste
function median(a){
  if(!a.length) return null;
  const s=[...a].sort((x,y)=>x-y), m=s.length>>1;
  return s.length%2?s[m]:(s[m-1]+s[m])/2;
}
// Perzentil p (0–1) mit linearer Interpolation, null bei leerer Liste
function percentile(a,p){
  if(!a.length) return null;
  const s=[...a].sort((x,y)=>x-y), i=(s.length-1)*p, lo=Math.floor(i);
  return lo+1<s.length?s[lo]+(s[lo+1]-s[lo])*(i-lo):s[lo];
}
// Rohdaten laden: neues Format {meta, games} (B10) oder altes Format (nur Partienliste)
const load=data=>Array.isArray(data)?{meta:null,games:data}:data;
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

module.exports={FACS,STYLES,LIMITS,buildRuns,wilson,grade,certainty,summarize,median,percentile,load,fmtTime,endPhase,MAX_TIMEOUT};
