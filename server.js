// BANIA.IO server. Runs the same game rules as index.html, one sandbox per room.
const fs = require('fs'), vm = require('vm'), { WebSocketServer } = require('ws');
const game = fs.readFileSync(__dirname + '/index.html', 'utf8').match(/<script>([\s\S]*)<\/script>/)[1];
const fake = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : fake(), set: () => true, apply: () => fake() });
const sim = `
state='play'; over=()=>{}; toast=()=>{}; burst=()=>{};
P=[['Arberi',...SKINS[0].slice(1,4),0],...BOTS].map((b,i)=>({id:i+1,name:b[0],bot:b[0],look:b.slice(1,4),skin:b.slice(1,4),style:b[4],level:1+i%3,k:0,n:0,alive:false,off:true}));
let want=2;
// keep the chosen number of AI bots in the match
function fill(){const bots=P.filter(p=>!p.human&&!p.off),room=Math.min(want,12-P.filter(p=>p.human).length);
 for(let i=bots.length;i<room;i++){const p=P.find(q=>q.off&&!q.human);p.off=false;spawn(p)}
 for(const p of bots.slice(room)){die(p);p.off=true}}
function setBots(n){want=n}
// remember who killed each player
const baseDie=die;die=(p,by)=>{if(p.alive)p.by=by?by.id:0;baseDie(p,by)};
function step(dt){now+=dt;
 for(const p of P){if(!p.alive){if(!p.human&&!p.off&&now>p.back)spawn(p);continue}
  if(!p.human){if(now>p.think)think(p);steer(p)}
  const df=Math.atan2(Math.sin(p.want-p.a),Math.cos(p.want-p.a));p.a+=Math.max(-10*dt,Math.min(10*dt,df));
  const v=p.still?0:S*(p.human?7:6+p.level*.3)*dt;p.x=Math.max(2,Math.min(W-2,p.x+Math.cos(p.a)*v));p.y=Math.max(2,Math.min(W-2,p.y+Math.sin(p.a)*v));
  const a=p.x/S|0,b=p.y/S|0;if(a!=p.cx||b!=p.cy){if(a!=p.cx&&b!=p.cy)enter(p,a,p.cy);if(p.alive)enter(p,a,b)}}
 for(const p of P)for(const o of P)if(p.id<o.id&&p.alive&&o.alive&&Math.hypot(p.x-o.x,p.y-o.y)<S*.8){const u=p.trail.length,w=o.trail.length;if(u&&(!w||u>=w))die(p,o);else if(w)die(o,p)}}
function join(name,skin){const p=P.find(q=>q.off&&!q.human)||P.find(q=>!q.human);if(!p)return 0;die(p);Object.assign(p,{human:true,off:false,still:false,name,skin:(SKINS[skin]||SKINS[0]).slice(1,4),k:0});spawn(p);fill();return p.id}
function quit(id){const p=P[id-1];die(p);Object.assign(p,{human:false,off:true,still:false,name:p.bot,skin:p.look,k:0});fill()}
function turn(id,a){P[id-1].want=a}
function still(id,v){P[id-1].still=v}
function info(id){const p=P[id-1];return{alive:p.alive,by:p.by,pct:pc(p),rank:ranked().filter(q=>!q.off).indexOf(p)+1}}
function grid(){return String.fromCharCode(...G)}
function list(){return P.map(p=>[p.name,p.skin,p.x|0,p.y|0,p.a,p.alive?1:0,p.n,p.k,p.trail,p.human?1:0,p.off?1:0])}
`;
const rooms = new Map();
function makeRoom(code) {
  const box = vm.createContext({ document: fake(), localStorage: {}, structuredClone, addEventListener() {}, requestAnimationFrame() {}, setTimeout() {}, clearTimeout() {} });
  vm.runInContext(game, box); vm.runInContext(sim, box);
  const room = { code, box, clients: new Set(), grid: '', started: code.startsWith('public'), bots: 2 };
  rooms.set(code, room); return room;
}
const humans = r => r.clients.size;
function enter(room, ws) { ws.id = room.box.join(ws.name, ws.skin); ws.fresh = true; }
// private rooms wait here until the host (first person in) starts the match
function lobby(room) {
  const list = [...room.clients], names = list.map(c => c.name);
  list.forEach((c, i) => c.send(JSON.stringify({ lobby: { code: room.code, names, host: i === 0, bots: room.bots } })));
}
function findRoom(want) {
  if (want === 'public') {
    for (const r of rooms.values()) if (r.code.startsWith('public') && humans(r) < 10) return r;
    return rooms.size < 20 && makeRoom('public' + Date.now());
  }
  if (want === 'new') {
    let c; do c = Math.random().toString(36).slice(2, 6).toUpperCase(); while (c.length < 4 || rooms.has(c));
    return rooms.size < 20 && makeRoom(c);
  }
  return rooms.get(want);
}
const wss = new WebSocketServer({ port: process.env.PORT || 8080, maxPayload: 512 });
wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;

if (q.get('health') === '1') {
  ws.on('error', () => {});
  return;
}

const room = findRoom(q.get('room'));
  if (!room || humans(room) >= 12) return ws.close();
  ws.name = room.box.clean((q.get('name') || 'Player').slice(0, 14), 'geek'); ws.skin = Number(q.get('skin')) || 0; ws.id = 0;
  // same username as someone already in the room gets (1), (2), ...
  const base = ws.name, taken = n => [...room.clients].some(c => c.name.toLowerCase() === n.toLowerCase());
  for (let i = 1; taken(ws.name); i++) ws.name = base + ' (' + i + ')';
  let said = 0;
  room.clients.add(ws);
  if (room.started) enter(room, ws); else lobby(room);
  ws.on('message', m => {
    const text = String(m);
    if (text[0] === 'm') {
      const msg = room.box.clean(text.slice(1, 81).trim(), 'im such a geek');
      if (msg && Date.now() - said > 700) { said = Date.now(); for (const c of room.clients) c.send(JSON.stringify({ chat: [ws.name, msg] })); }
      return;
    }
    if (text === 'c1' || text === 'c0') { if (ws.id) room.box.still(ws.id, text === 'c1'); return; }
    if (room.started) { const a = Number(text); if (ws.id && Number.isFinite(a)) room.box.turn(ws.id, a); return; }
    if (ws !== room.clients.values().next().value) return;
    if (/^b[0248]$/.test(text)) { room.bots = Number(text[1]); lobby(room); }
    if (text === 'start') { room.started = true; room.box.setBots(room.bots); for (const c of room.clients) enter(room, c); }
  });
  ws.on('error', () => {});
  ws.on('close', () => { if (room.clients.delete(ws) && ws.id) room.box.quit(ws.id); if (!room.clients.size) rooms.delete(room.code); else if (!room.started) lobby(room); });
});
let tick = 0, last = Date.now();
setInterval(() => {
  const t = Date.now(), dt = Math.min(0.05, (t - last) / 1000); last = t; tick++;
  for (const room of rooms.values()) {
    if (!room.started) continue;
    room.box.step(dt);
    for (const ws of room.clients) {
      const i = room.box.info(ws.id);
      if (!i.alive) { ws.send(JSON.stringify({ dead: true, by: i.by, pct: i.pct, rank: i.rank })); room.clients.delete(ws); room.box.quit(ws.id); ws.close(); }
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
