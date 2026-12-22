import { DurableObject } from "cloudflare:workers";

const MAX = 10 * 1024 * 1024, PART = 1024 * 1024;
const CORS = { "Access-Control-Allow-Origin": "*" };

export default {
  fetch(request, env) {
    const room = new URL(request.url).searchParams.get("room");
    if (!room) return new Response("Chat server is running.");
    return env.ROOMS.get(env.ROOMS.idFromName(room.slice(0, 60))).fetch(request);
  },
};

export class ChatRoom extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: { ...CORS, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type" } });
    }
    if (url.pathname === "/upload" && request.method === "POST") return this.upload(request, url);
    if (url.pathname === "/file") return this.download(url.searchParams.get("id"));
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Not found", { status: 404 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ id: crypto.randomUUID(), last: 0, call: false });
    const history = (await this.ctx.storage.get("history")) || [];
    history.forEach((m) => server.send(JSON.stringify(m)));
    this.count();
    return new Response(null, { status: 101, webSocket: client });
  }

  async upload(request, url) {
    const fail = (text, status) => new Response(text, { status, headers: CORS });
    if (Number(request.headers.get("Content-Length")) > MAX) return fail("Too big (10 MB max)", 413);
    if (Date.now() - (this.lastUpload || 0) < 2000) return fail("Slow down", 429);
    this.lastUpload = Date.now();
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > MAX) return fail("Empty or too big", 413);
    const type = (request.headers.get("Content-Type") || "").toLowerCase();
    if (type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg|bmp|heic|heif|avif|tiff?|ico)$/i.test(url.searchParams.get("name") || "")) return fail("Images can't be shared", 415);
    const id = crypto.randomUUID();
    const file = {
      id,
      name: (url.searchParams.get("name") || "file").slice(0, 80),
      type: (request.headers.get("Content-Type") || "application/octet-stream").slice(0, 100),
      parts: Math.ceil(bytes.length / PART),
    };
    for (let i = 0; i < file.parts; i++) await this.ctx.storage.put(`f:${id}:${i}`, bytes.slice(i * PART, (i + 1) * PART));
    await this.ctx.storage.put("m:" + id, file);
    await this.post({ user: (url.searchParams.get("user") || "Guest").slice(0, 20), text: "", file, time: Date.now() });
    return new Response("ok", { headers: CORS });
  }

  async download(id) {
    const file = await this.ctx.storage.get("m:" + id);
    if (!file) return new Response("Gone", { status: 404, headers: CORS });
    const chunks = [];
    for (let i = 0; i < file.parts; i++) chunks.push(await this.ctx.storage.get(`f:${id}:${i}`));
    const media = /^(video\/|audio\/)/.test(file.type);
    return new Response(new Blob(chunks), { headers: {
      ...CORS,
      "Content-Type": media ? file.type : "application/octet-stream",
      "Content-Disposition": `${media ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
    } });
  }

  async post(message) {
    const history = (await this.ctx.storage.get("history")) || [];
    history.push(message);
    while (history.length > 50) {
      const old = history.shift().file;
      if (!old) continue;
      await this.ctx.storage.delete("m:" + old.id);
      for (let i = 0; i < old.parts; i++) await this.ctx.storage.delete(`f:${old.id}:${i}`);
    }
    await this.ctx.storage.put("history", history);
    this.send(message);
  }

  send(data, only) {
    for (const s of this.ctx.getWebSockets()) {
      if (only && s.deserializeAttachment().id !== only) continue;
      try { s.send(JSON.stringify(data)); } catch {}
    }
  }

  count(skip) {
    const n = this.ctx.getWebSockets().filter((s) => s !== skip && s.deserializeAttachment().call).length;
    this.send({ type: "count", n });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 30000) return;
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    const me = ws.deserializeAttachment();
    if (data?.type === "signal") return this.send({ type: "signal", from: me.id, data: data.data }, data.to);
    if (data?.type === "join") {
      const ids = this.ctx.getWebSockets().map((s) => s.deserializeAttachment()).filter((a) => a.call && a.id !== me.id).map((a) => a.id);
      if (ids.length >= 5) return ws.send(JSON.stringify({ type: "full" }));
      ws.serializeAttachment({ ...me, call: true });
      ws.send(JSON.stringify({ type: "peers", ids }));
      return this.count();
    }
    if (data?.type === "leave") return this.drop(ws);
    const text = String(data?.text || "").slice(0, 500);
    if (!text || Date.now() - me.last < 700) return;
    ws.serializeAttachment({ ...me, last: Date.now() });
    await this.post({ user: String(data.user || "Guest").slice(0, 20), text, time: Date.now() });
  }

  drop(ws, closed) {
    const me = ws.deserializeAttachment();
    if (!me.call) return;
    ws.serializeAttachment({ ...me, call: false });
    this.send({ type: "left", id: me.id });
    this.count(closed ? ws : null);
  }

  webSocketClose(ws) { this.drop(ws, true); }
  webSocketError(ws) { this.drop(ws, true); }
}
