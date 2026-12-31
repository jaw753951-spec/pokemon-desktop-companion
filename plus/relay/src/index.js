/**
 * The friend room's relay.
 *
 * A friend room is run by the host's game; this only carries messages between
 * it and the guest, so two players behind home routers can reach each other
 * with nothing but the invite code. Each room is one Durable Object, named by
 * the room id in the code. The host's game holds one WebSocket to it, each
 * guest window another; a guest's message goes to the host tagged with the
 * guest's connection, and the host's answer comes back to that connection.
 * What the messages say — the room's token, the trades, the battle — is the
 * games' business: the relay never reads it.
 *
 *   GET /room/<id>/host?key=<host key>   (WebSocket) the host's game
 *   GET /room/<id>/guest                  (WebSocket) a guest
 *   GET /health                           a plain "ok"
 *
 * The host key is a secret only the host's game knows. The first host to
 * connect sets it; anyone else who learns the room id cannot take the host's
 * place. A room nobody has used for a day forgets everything.
 */
import { DurableObject } from 'cloudflare:workers';

const ROOM_ID = /^[a-f0-9]{16}$/;
const HOST_KEY = /^[a-f0-9]{32,64}$/;
/** As big as a room's own largest request, with some room for the envelope. */
const MAX_MESSAGE = 300_000;
const MAX_GUESTS = 4;
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health') return new Response('ok');
    const match = url.pathname.match(/^\/room\/([^/]+)\/(host|guest)$/);
    if (!match || !ROOM_ID.test(match[1])) return new Response('not found', { status: 404 });
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('expected a websocket', { status: 426 });
    const room = env.ROOMS.get(env.ROOMS.idFromName(match[1]));
    return room.fetch(request);
  },
};

export class Room extends DurableObject {
  async fetch(request) {
    const url = new URL(request.url);
    const role = url.pathname.endsWith('/host') ? 'host' : 'guest';
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    if (role === 'host') {
      const key = url.searchParams.get('key') ?? '';
      if (!HOST_KEY.test(key)) return new Response('bad key', { status: 403 });
      const hash = await digest(key);
      const known = await this.ctx.storage.get('hostKey');
      if (known && known !== hash) return new Response('room taken', { status: 409 });
      if (!known) await this.ctx.storage.put('hostKey', hash);
      // A host coming back replaces its older connection.
      for (const old of this.ctx.getWebSockets('host')) old.close(4000, 'replaced');
      this.ctx.acceptWebSocket(server, ['host']);
    } else {
      if (this.ctx.getWebSockets('guest').length >= MAX_GUESTS) return new Response('room full', { status: 429 });
      this.ctx.acceptWebSocket(server, ['guest', 'g:' + crypto.randomUUID()]);
    }
    await this.ctx.storage.setAlarm(Date.now() + FORGET_AFTER_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) {
      ws.close(1009, 'too large');
      return;
    }
    const tags = this.ctx.getTags(ws);
    if (tags.includes('host')) {
      // { g: <guest tag>, m: <the answer> } goes to that guest as it is.
      let parcel;
      try { parcel = JSON.parse(message); } catch { return; }
      if (typeof parcel?.g !== 'string' || typeof parcel.m !== 'string') return;
      for (const guest of this.ctx.getWebSockets(parcel.g)) safeSend(guest, parcel.m);
      return;
    }
    const tag = tags.find(t => t.startsWith('g:'));
    const host = this.ctx.getWebSockets('host')[0];
    if (!host) {
      // Nobody to answer: say so in the shape the games read, with the
      // request's own id so the waiting call ends at once.
      let rid = null;
      try { rid = JSON.parse(message)?.rid ?? null; } catch { /* not ours */ }
      safeSend(ws, JSON.stringify({ rid, ok: false, error: 'HOST_OFFLINE' }));
      return;
    }
    safeSend(host, JSON.stringify({ g: tag, m: message }));
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch { /* already closed */ }
  }

  async webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch { /* already closed */ }
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) {
      await this.ctx.storage.setAlarm(Date.now() + FORGET_AFTER_MS);
      return;
    }
    await this.ctx.storage.deleteAll();
  }
}

function safeSend(ws, text) {
  try { ws.send(text); } catch { /* the other side has gone */ }
}

async function digest(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
}
