import { getStore } from "@netlify/blobs";
import repe from "../../public/repe.json";

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const clean = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const hostPin = () => String(globalThis.Netlify?.env?.get("HOST_PIN") ?? process.env.HOST_PIN ?? "").trim();
const isHost = (req) => { const p = hostPin(); return !!p && req.headers.get("x-pin") === p; };
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;

async function readAll(store, prefix) {
  const { blobs } = await store.list(prefix ? { prefix } : undefined);
  const all = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return all.filter(Boolean);
}
const strip = ({ token, ...s }) => s;
const body = async (req) => { try { return await req.json(); } catch { return null; } };

// Clean an item list sent by the host. Returns [items, error].
function cleanItems(list) {
  if (!Array.isArray(list)) return [null, "The item list is missing."];
  const seen = new Set(), out = [];
  for (const raw of list.slice(0, 200)) {
    const name = clean(raw?.name, 60);
    if (!name) continue;
    let id = clean(raw?.id, 40).replace(/[^\w-]/g, "");
    if (!id || seen.has(id)) id = (name.toLowerCase().normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "item") + "-" + crypto.randomUUID().slice(0, 4);
    seen.add(id);
    const qty = Math.min(999, Math.max(1, Math.floor(Number(raw?.qty)) || 1));
    out.push({ id, category: clean(raw?.category, 30) || "Other", name, unit: clean(raw?.unit, 40), qty });
  }
  if (!out.length) return [null, "Add at least one item."];
  return [out, null];
}

async function getSettings(settings) {
  const s = await settings.get("defaults", { type: "json" });
  return {
    name: repe.name, tagline: repe.tagline,
    minPicks: Math.max(1, Number(s?.minPicks ?? repe.minPicks) || 2),
    items: s?.items ?? repe.items,
  };
}

export default async (req) => {
  const events = getStore({ name: "events", consistency: "strong" });
  const signups = getStore({ name: "signups", consistency: "strong" });
  const settings = getStore({ name: "settings", consistency: "strong" });
  const [, kind, eid, what, signId] = new URL(req.url).pathname.split("/").filter(Boolean);
  const m = req.method;

  if (kind === "host" && m === "POST") return isHost(req) ? json({ ok: true }) : json({ error: "Wrong PIN.", code: "wrong_pin" }, 403);

  if (kind === "settings") {
    if (m === "GET") return json(await getSettings(settings));
    if (m === "PUT") {
      if (!isHost(req)) return json({ error: "Only the host can change this.", code: "host_only" }, 403);
      const b = await body(req); if (!b) return json({ error: "Something went wrong." }, 400);
      const [items, err] = cleanItems(b.items); if (err) return json({ error: err, code: "no_items" }, 400);
      const minPicks = Math.min(10, Math.max(1, Math.floor(Number(b.minPicks)) || 2));
      await settings.setJSON("defaults", { minPicks, items });
      return json(await getSettings(settings));
    }
    return json({ error: "Not found" }, 404);
  }

  if (kind !== "events") return json({ error: "Not found" }, 404);
  const MIN = (await getSettings(settings)).minPicks;

  if (!eid) {
    if (m === "GET") {
      const list = await readAll(events);
      const counts = {};
      for (const s of await readAll(signups)) counts[s.event] = (counts[s.event] || 0) + 1;
      return json(list.map(({ items, ...e }) => ({ ...e, people: counts[e.id] || 0 })).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)));
    }
    if (m === "POST") {
      if (!isHost(req)) return json({ error: "Only the host can add a gathering.", code: "host_only" }, 403);
      const b = await body(req); if (!b) return json({ error: "Something went wrong." }, 400);
      const title = clean(b.title, 60);
      if (!title || !DATE.test(b.date)) return json({ error: "Add a name and a date.", code: "need_title_date" }, 400);
      const e = { id: crypto.randomUUID().slice(0, 8), title, date: b.date, time: TIME.test(b.time) ? b.time : "", place: clean(b.place, 80), note: clean(b.note, 240), items: (await getSettings(settings)).items, at: Date.now() };
      await events.setJSON(e.id, e);
      return json(e, 201);
    }
    return json({ error: "Not found" }, 404);
  }

  const ev = await events.get(eid, { type: "json" });
  if (!ev) return json({ error: "This gathering doesn't exist anymore.", code: "event_gone" }, 404);

  if (!what) {
    if (m === "GET") return json(ev);
    if (m === "PUT") {
      if (!isHost(req)) return json({ error: "Only the host can edit a gathering.", code: "host_only" }, 403);
      const b = await body(req); if (!b) return json({ error: "Something went wrong." }, 400);
      const next = { ...ev };
      if ("title" in b) { const t = clean(b.title, 60); if (!t) return json({ error: "The name can't be empty.", code: "name_empty" }, 400); next.title = t; }
      if ("date" in b) { if (!DATE.test(b.date)) return json({ error: "Pick a date.", code: "pick_date" }, 400); next.date = b.date; }
      if ("time" in b) next.time = TIME.test(b.time) ? b.time : "";
      if ("place" in b) next.place = clean(b.place, 80);
      if ("note" in b) next.note = clean(b.note, 240);
      if ("items" in b) { const [items, err] = cleanItems(b.items); if (err) return json({ error: err, code: "no_items" }, 400); next.items = items; }
      await events.setJSON(eid, next);
      return json(next);
    }
    if (m === "DELETE") {
      if (!isHost(req)) return json({ error: "Only the host can remove a gathering.", code: "host_only" }, 403);
      for (const s of await readAll(signups, eid + "/")) await signups.delete(eid + "/" + s.id);
      await events.delete(eid);
      return json({ ok: true });
    }
    return json({ error: "Not found" }, 404);
  }
  if (what !== "signups") return json({ error: "Not found" }, 404);

  if (m === "GET" && !signId) {
    const all = await readAll(signups, eid + "/");
    return json(all.sort((a, b) => a.at - b.at).map(strip));
  }

  if (m === "POST" && !signId) {
    const b = await body(req); if (!b) return json({ error: "Something went wrong." }, 400);
    const name = clean(b.name, 40);
    if (!name) return json({ error: "Add your name first.", code: "need_name" }, 400);
    const picks = new Map();
    for (const p of Array.isArray(b.picks) ? b.picks : []) {
      const it = ev.items.find((i) => i.id === p?.item);
      const q = Math.floor(Number(p?.qty));
      if (it && q >= 1) picks.set(it.id, (picks.get(it.id) || 0) + q);
    }
    if (picks.size < MIN) return json({ error: `Pick at least ${MIN} different items.`, code: "min_picks", n: MIN }, 400);
    const all = await readAll(signups, eid + "/");
    for (const [item, q] of picks) {
      const it = ev.items.find((i) => i.id === item);
      const taken = all.reduce((s, x) => s + x.items.filter((p) => p.item === item).reduce((a, p) => a + p.qty, 0), 0);
      const left = it.qty - taken;
      if (q > left) return json({ error: left > 0 ? `Only ${left} left of ${it.name}.` : `Someone just took the last ${it.name}.`, code: left > 0 ? "only_left" : "none_left", n: left, item: it.name, itemId: it.id }, 409);
    }
    const s = { id: crypto.randomUUID().slice(0, 12), event: eid, name, items: [...picks].map(([item, qty]) => ({ item, qty })), at: Date.now() };
    const token = crypto.randomUUID();
    await signups.setJSON(eid + "/" + s.id, { ...s, token });
    return json({ signup: s, token }, 201);
  }

  if (m === "DELETE" && signId) {
    const s = await signups.get(eid + "/" + signId, { type: "json" });
    if (!s) return json({ ok: true });
    if (req.headers.get("x-token") !== s.token && !isHost(req)) return json({ error: "Only the person who signed up, or the host, can remove this.", code: "not_yours" }, 403);
    await signups.delete(eid + "/" + signId);
    return json({ ok: true });
  }

  return json({ error: "Not found" }, 404);
};

export const config = { path: ["/api/events", "/api/events/*", "/api/host", "/api/settings"] };
