// How hard is the round? Bots with slower or faster reactions. node test/bots.mjs            today's newest scoring
// node test/bots.mjs 2027-01-02     the scoring of another day          node test/bots.mjs survival     Survival: stages reached, and how many clear each one in three tries
import fs from 'fs'; const G=new Function(fs.readFileSync(new URL('../src/round.js',import.meta.url),'utf8')+';return {newRound,stepRound,replay,newMoves,noteMove,packMoves,HOOP,placeOf,SURVIVAL,stageName,carryOf}')();
const mode=process.argv.includes('survival')?'survival':'clock', day=process.argv.find(a=>/^\d{4}-/.test(a)), N=+(process.argv.find(a=>/^n=/.test(a))||'n=200').slice(2), cap=mode==='survival'?1e9:14400;
const stage=(seed,lag,err,from)=>{ const R=G.newRound(seed,day,mode,from),M=G.newMoves(); let want=.5; const q=[];
  while(!R.over){ const clean=G.HOOP.clean*R.size, go=R.items.filter(i=>(i.k==='ball'||i.k==='gold')&&!i.done).sort((a,b)=>a.t0+a.T-b.t0-b.T), i=go[0];
    if(i){ if(i.at2!==i.hop){ i.at2=i.hop; i.e=(Math.random()+Math.random()-1)*err; } const sees=!i.path||i.t0+i.T-R.t<30; // where a bouncing ball comes down is only clear near the end
      q.push((sees?i.lx:G.placeOf(i,R.t).x)+i.e); } else q.push(want); if(q.length>lag) want=q.shift();
    const bad=R.items.find(b=>!b.done&&b.k!=='ball'&&b.k!=='gold'&&b.t0+b.T-R.t<9&&b.t0+b.T-R.t>=0&&Math.abs(b.lx-want)<clean+.01); // steps aside for a whistle or brick, if it can without missing
    let to=want; if(bad&&lag<20) { const a=bad.lx+(want>=bad.lx?1:-1)*(clean+.02); if(!i||i.t0+i.T-R.t>12||Math.abs(a-i.lx)<clean*.9) to=a; }
    G.stepRound(R,G.noteMove(M,R.t,Math.max(.04,Math.min(.96,to)))); }
  const Z=G.replay(seed,G.packMoves(M,R.t),day,mode,from); if(Z.score!==R.score||!Z.over||Z.t!==R.t||!Z.cleared!==!R.cleared) throw new Error('replay differs '+R.score+' '+Z.score); return R; };
const play=(seed,lag,err)=>{ let R=stage(seed,lag,err),t=R.t; while(R.cleared&&!R.done){ R=stage(seed,lag,err,{...G.carryOf(R),lev:R.lev+1}); t+=R.t; } R.t=t; return R; };
const KINDS=[['young kid',30,.36],['kid',24,.29],['casual',18,.22],['good',12,.16],['expert',7,.1],['ace',4,.06],['perfect',1,0]], pct=(a,f)=>(Math.round(a.filter(f).length/a.length*100)+'%').padStart(5);
if(mode==='survival') console.log(''.padEnd(10),'cleared in the best of three tries:',[1,2,3,4,5,6,7,8,9,10].map(m=>String(m).padStart(5)).join(''));
for(const [n,lag,err] of KINDS){ const a=Array.from({length:N},(_,i)=>play('h'+i,lag,err)),md=f=>{const v=a.map(f).sort((x,y)=>x-y); return [v[N*.1|0],v[N*.5|0],v[N*.9|0]].join(' / ');}, full=pct(a,r=>r.t>=cap);
  if(mode==='clock') { console.log(n.padEnd(10),'points',md(r=>r.score).padEnd(18),'seconds',md(r=>Math.round(r.t/60)).padEnd(16),'overtimes',md(r=>r.ot),' off the rim',md(r=>r.boards),' at the limit',full); continue; }
  const up=r=>r.lev+(r.done?1:0), tries=a.map((r,i)=>[r,play('h'+i,lag,err),play('h'+i,lag,err)]), best=tries.map(t=>Math.max(...t.map(up))); console.log(n.padEnd(10),'stage',md(r=>r.lev+1).padEnd(13),'seconds',md(r=>Math.round(r.t/60)).padEnd(15),[1,2,3,4,5,6,7,8,9,10].map(m=>pct(best,b=>b>=m)).join(''),' at the limit',full); const won=tries.flat().filter(r=>r.done).map(r=>r.score).sort((x,y)=>x-y); if(won.length>5) console.log('           scores of those who cleared all ten:',won[0],won[won.length>>1],won.at(-1),', different scores:',new Set(won).size,'of',won.length); }
