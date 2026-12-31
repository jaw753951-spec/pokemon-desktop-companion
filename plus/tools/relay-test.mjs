// Exercises the relay alone: forwarding both ways, a stolen host slot, no host.
const base = process.argv[2] ?? 'ws://127.0.0.1:8787';
const room = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const key = 'a'.repeat(48);
const open = (url) => new Promise((ok, no) => { const ws = new WebSocket(url); ws.onopen = () => ok(ws); ws.onerror = () => no(new Error('refused ' + url)); });
const next = (ws) => new Promise((ok) => ws.addEventListener('message', (e) => ok(String(e.data)), { once: true }));
const out = {};
// No host yet: the guest hears HOST_OFFLINE with its request id.
const early = await open(`${base}/room/${room}/guest`);
early.send(JSON.stringify({ rid: 'r0' }));
out.offline = await next(early);
const host = await open(`${base}/room/${room}/host?key=${key}`);
host.onmessage = (e) => { const p = JSON.parse(String(e.data)); const m = JSON.parse(p.m); host.send(JSON.stringify({ g: p.g, m: JSON.stringify({ rid: m.rid, ok: true, value: 'echo:' + m.x }) })); };
const guest = await open(`${base}/room/${room}/guest`);
guest.send(JSON.stringify({ rid: 'r1', x: 'hello' }));
out.answer = await next(guest);
// Another "host" with the wrong key is refused.
out.stolen = await open(`${base}/room/${room}/host?key=${'b'.repeat(48)}`).then(() => 'ACCEPTED (bad)', (e) => 'refused');
// A big message still goes through (200 kB).
guest.send(JSON.stringify({ rid: 'r2', x: 'y'.repeat(200000) }));
out.big = (await next(guest)).length;
console.log(JSON.stringify(out));
for (const ws of [early, host, guest]) ws.close();
process.exit(0);
