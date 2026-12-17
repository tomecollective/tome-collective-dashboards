// Runs inside a temporary Cloudflare preview to check the worker's network can read the service.
import { atlas, sleep } from "./atlas.mjs";
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/ping") return new Response("ok");
    if (url.pathname !== "/probe") return new Response("not found", { status: 404 });
    const calls = [];
    const one = async (label, method, body) => {
      try {
        const r = await atlas(method, body);
        calls.push({ label, status: r.status, ms: r.ms, bytes: r.bytes, totalCount: r.json?.pagination?.totalCount, lowAskCents: r.json?.edition?.lowAskCents, text: r.text });
      } catch (e) { calls.push({ label, error: String(e) }); }
    };
    await one("GetEdition 668", "EditionService/GetEdition", { editionId: "668" });
    await sleep(1000);
    await one("SearchEditions page 1", "EditionService/SearchEditions", { hasListings: true, limit: 100, offset: 0, sortByOption: "RELEASE_DATE", sortByDirection: "DESC" });
    await sleep(1000);
    await one("SearchEditions page 2", "EditionService/SearchEditions", { hasListings: true, limit: 100, offset: 100, sortByOption: "RELEASE_DATE", sortByDirection: "DESC" });
    return Response.json({ where: "cloudflare-preview", calls });
  },
};
