// BANIA.IO server. Runs the same game rules as index.html, one sandbox per room.
const fs = require('fs'), vm = require('vm'), { WebSocketServer } = require('ws');
const game = fs.readFileSync(__dirname + '/index.html', 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
const fake = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : fake(), set: () => true, apply: () => fake() });
const sim = `
state='play'; over=()=>{}; toast=()=>{}; burst=()=>{};
P=[['Arberi',...SKINS[0].slice(1,4),0],...BOTS].map((b,i)=>({id:i+1,name:b[0],bot:b[0],look:b.slice(1,4),skin:b.slice(1,4),style:b[4],level:1+i%3,k:0,n:0,alive:false}));
P.forEach(spawn);
function step(dt){now+=dt;
 for(const p of P){if(!p.alive){if(!p.human&&now>p.back)spawn(p);continue}
  if(!p.human){if(now>p.think)think(p);steer(p)}
  const df=Math.atan2(Math.sin(p.want-p.a),Math.cos(p.want-p.a));p.a+=Math.max(-10*dt,Math.min(10*dt,df));
  const v=S*(p.human?7:6+p.level*.3)*dt;p.x=Math.max(2,Math.min(W-2,p.x+Math.cos(p.a)*v));p.y=Math.max(2,Math.min(W-2,p.y+Math.sin(p.a)*v));
  const a=p.x/S|0,b=p.y/S|0;if(a!=p.cx||b!=p.cy){if(a!=p.cx&&b!=p.cy)enter(p,a,p.cy);if(p.alive)enter(p,a,b)}}
 for(const p of P)for(const o of P)if(p.id<o.id&&p.alive&&o.alive&&Math.hypot(p.x-o.x,p.y-o.y)<S*.8){const u=p.trail.length,w=o.trail.length;if(u&&(!w||u>=w))die(p,o);else if(w)die(o,p)}}
function join(name,skin){const p=P.find(q=>!q.human);if(!p)return 0;die(p);Object.assign(p,{human:true,name,skin:(SKINS[skin]||SKINS[0]).slice(1,4),k:0});spawn(p);return p.id}
function quit(id){const p=P[id-1];die(p);Object.assign(p,{human:false,name:p.bot,skin:p.look,k:0,back:now+3})}
function turn(id,a){P[id-1].want=a}
function info(id){const p=P[id-1];return{alive:p.alive,pct:pc(p),rank:ranked().indexOf(p)+1}}
function grid(){return String.fromCharCode(...G)}
function list(){return P.map(p=>[p.name,p.skin,p.x|0,p.y|0,p.a,p.alive?1:0,p.n,p.k,p.trail,p.human?1:0])}
`;
const rooms = new Map();
function makeRoom(code) {
  const box = vm.createContext({ document: fake(), localStorage: {}, structuredClone, addEventListener() {}, requestAnimationFrame() {}, setTimeout() {}, clearTimeout() {} });
  vm.runInContext(game, box); vm.runInContext(sim, box);
  const room = { code, box, clients: new Set(), grid: '' };
  rooms.set(code, room); return room;
}
const humans = r => r.clients.size;
function findRoom(want) {
  if (want === 'public') {
    for (const r of rooms.values()) if (r.code.startsWith('public') && humans(r) < 12) return r;
    return rooms.size < 20 && makeRoom('public' + Date.now());
  }
  if (want === 'new') {
    let c; do c = Math.random().toString(36).slice(2, 6).toUpperCase(); while (c.length < 4 || rooms.has(c));
    return rooms.size < 20 && makeRoom(c);
  }
  return rooms.get(want);
}
const wss = new WebSocketServer({ port: process.env.PORT || 8080, maxPayload: 64 });
wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams, room = findRoom(q.get('room'));
  if (!room || humans(room) >= 12) return ws.close();
  ws.id = room.box.join((q.get('name') || 'Player').slice(0, 14), Number(q.get('skin')) || 0);
  ws.fresh = true; room.clients.add(ws);
  ws.on('message', m => { const a = Number(m); if (Number.isFinite(a)) room.box.turn(ws.id, a); });
  ws.on('error', () => {});
  ws.on('close', () => { if (room.clients.delete(ws)) room.box.quit(ws.id); if (!room.clients.size) rooms.delete(room.code); });
});
let tick = 0, last = Date.now();
setInterval(() => {
  const t = Date.now(), dt = Math.min(0.05, (t - last) / 1000); last = t; tick++;
  for (const room of rooms.values()) {
    room.box.step(dt);
    for (const ws of room.clients) {
      const i = room.box.info(ws.id);
      if (!i.alive) { ws.send(JSON.stringify({ dead: true, pct: i.pct, rank: i.rank })); room.clients.delete(ws); room.box.quit(ws.id); ws.close(); }
    }
    if (tick % 2) continue;
    const g = room.box.grid(), changed = g !== room.grid, p = room.box.list(); room.grid = g;
    const packed = Buffer.from(g, 'latin1').toString('base64');
    for (const ws of room.clients) {
      if (ws.bufferedAmount > 200000) { ws.fresh = true; continue; }
      const msg = { p };
      if (changed || ws.fresh) msg.g = packed;
      if (ws.fresh) { msg.my = ws.id; msg.code = room.code.startsWith('public') ? 'public' : room.code; ws.fresh = false; }
      ws.send(JSON.stringify(msg));
    }
  }
}, 33);
console.log('BANIA.IO server running');
