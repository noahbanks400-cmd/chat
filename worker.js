import { DurableObject } from "cloudflare:workers";

export default {
  fetch(request, env) {
    const room = new URL(request.url).searchParams.get("room");
    if (!room || request.headers.get("Upgrade") !== "websocket") {
      return new Response("Chat server is running.");
    }
    return env.ROOMS.get(env.ROOMS.idFromName(room.slice(0, 60))).fetch(request);
  },
};

export class ChatRoom extends DurableObject {
  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    const history = (await this.ctx.storage.get("history")) || [];
    history.forEach((m) => server.send(JSON.stringify(m)));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    const last = ws.deserializeAttachment() || 0;
    if (Date.now() - last < 700 || raw.length > 2000) return;
    ws.serializeAttachment(Date.now());

    let data;
    try { data = JSON.parse(raw); } catch { return; }
    const message = {
      user: String(data?.user || "Guest").slice(0, 20),
      text: String(data?.text || "").slice(0, 500),
      time: Date.now(),
    };
    if (!message.text) return;

    const history = (await this.ctx.storage.get("history")) || [];
    history.push(message);
    await this.ctx.storage.put("history", history.slice(-50));
    this.ctx.getWebSockets().forEach((s) => {
      try { s.send(JSON.stringify(message)); } catch {}
    });
  }
}
