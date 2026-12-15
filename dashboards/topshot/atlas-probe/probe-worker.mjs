import { runProbe } from "./atlas-probe.mjs";
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/ping") return new Response("ok");
    if (url.pathname === "/probe") return Response.json(await runProbe("cloudflare-worker", { burst: true }));
    return new Response("not found", { status: 404 });
  },
};
