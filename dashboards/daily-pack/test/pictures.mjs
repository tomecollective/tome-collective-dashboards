// Draws share pictures the way the Worker does: node test/pictures.mjs <folder>. With "plain" it remakes the two stand-ins in worker/public/share.
import fs from 'fs'; import {posterSVG} from '../worker/worker.mjs'; import {Resvg,initWasm} from '../worker/share/resvg.mjs';
const W=new URL('../worker/share/',import.meta.url), rd=f=>fs.readFileSync(new URL(f,W));
await initWasm(await WebAssembly.compile(rd('resvg.wasm'))); const fontBuffers=['t','f5','f6','m'].map(k=>new Uint8Array(rd(k+'.bin'))), logo='data:image/png;base64,'+rd('logo.bin').toString('base64');
export const paint=async s=>{ const r=new Resvg(posterSVG(s,logo),{font:{fontBuffers,defaultFontFamily:'Tome Fredoka'}}), i=r.render(), png=i.asPng(); i.free(); r.free(); return png; };
if(process.argv[1]===new URL(import.meta.url).pathname){ const plain=process.argv[2]==='plain', out=plain?new URL('../public/share/',W).pathname:process.argv[2]+'/';
 const L=plain?{score:{kind:'score',name:'Beat the clock',score:24,top:0,ot:0},card:{kind:'card',item:'nyc-legendary',words:['A free pack every day','Open a pack','Just for fun']}}:{score:{kind:'score',name:'Paperback Swish',score:149,top:29,ot:2},base:{kind:'card',name:'Paperback Swish',item:'dal-base'},toronto:{kind:'card',name:'Paperback Swish',item:'tor-legendary'},torontorare:{kind:'card',name:'Paperback Swish',item:'tor-rare'},story:{kind:'card',name:'Midnight Librarian 7',item:'s1d-story'}};
 for(const [k,v] of Object.entries(L)) fs.writeFileSync(out+k+'.png',await paint(v)); }
