// The Worker's front door: worker.mjs has the game and the accounts, and this adds the part that turns a share picture's SVG into a PNG.
import { serve, posterSVG } from "./worker.mjs";
import { Resvg, initWasm } from "./share/resvg.mjs";
import wasm from "./share/resvg.wasm";
import titan from "./share/t.bin"; import fredoka from "./share/f5.bin"; import fredokaBold from "./share/f6.bin"; import mono from "./share/m.bin"; import logo from "./share/logo.bin";
let ready = null, fonts, tome;
async function paint(s) {
  ready = ready || initWasm(wasm); await ready;
  fonts = fonts || [titan, fredoka, fredokaBold, mono].map(b => new Uint8Array(b));
  if (!tome) { let t = ""; for (const b of new Uint8Array(logo)) t += String.fromCharCode(b); tome = "data:image/png;base64," + btoa(t); }
  const r = new Resvg(posterSVG(s, tome), { font: { fontBuffers: fonts, defaultFontFamily: "Tome Fredoka" } }), i = r.render(), png = i.asPng(); i.free(); r.free(); return png;
}
export default { fetch: (request, env) => serve(request, env, paint) };
