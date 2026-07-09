"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, "public");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".ico": "image/x-icon",
};

// ---------- static file server ----------
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/") p = "/index.html";
  if (p === "/3d") p = "/3d.html";
  const file = path.join(PUB, path.normalize(p));
  if (!file.startsWith(PUB)) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});

const TICK = 1 / 60;

// =====================================================================
// 2D engine (side view, pixels)
// =====================================================================
const W2 = 960;
const GROUND = 462;
const CL = 96, CR = 864;
const NETX = W2 / 2;
const NETTOP = GROUND - 76;
const G2 = 1400;
const BR2 = 9;
const PW = 30, PH = 78;
const SPD2 = 430;

const SWING_T = 0.18;   // active hit window after pressing swing
const SWING_CD = 0.5;   // lockout between swings (whiff punishment)

function makePlayer2(side) {
  return { x: side === 0 ? CL + 110 : CR - 110, y: GROUND - 110, vx: 0, vy: 0, cool: 0, swingT: 0, swingCool: 0, sHeld: false };
}
function createGame2() {
  return {
    state: "waiting", stateT: 0,
    score: [0, 0], server: 0, lastHitter: 0,
    bounces: 0, bounceSide: -1,
    banner: "WAITING FOR PLAYERS", sub: "Share the room code",
    names: ["HOME", "AWAY"],
    botSeats: [false, false],
    players: [makePlayer2(0), makePlayer2(1)],
    inputs: [{ u: 0, d: 0, l: 0, r: 0, s: 0 }, { u: 0, d: 0, l: 0, r: 0, s: 0 }],
    ball: { x: NETX, y: -100, vx: 0, vy: 0 },
    events: [],
  };
}
function startServe2(g) {
  g.state = "serve";
  g.autoServe = g.botSeats[g.server];
  g.stateT = g.autoServe ? 1.0 : 6.0;
  g.bounces = 0; g.bounceSide = -1;
  g.lastHitter = g.server;
  g.players[0] = makePlayer2(0);
  g.players[1] = makePlayer2(1);
  const s = g.players[g.server];
  g.ball.x = s.x + (g.server === 0 ? 26 : -26);
  g.ball.y = s.y - 10;
  g.ball.vx = g.ball.vy = 0;
  g.banner = g.names[g.server] + " TO SERVE";
  g.sub = g.autoServe ? "" : "Press SPACE to serve";
}
function launchServe2(g) {
  g.state = "play"; g.banner = ""; g.sub = "";
  const dir = g.server === 0 ? 1 : -1;
  g.ball.vx = dir * (330 + Math.random() * 60);
  g.ball.vy = -540 - Math.random() * 40;
  g.players[g.server].cool = 0.4;
  g.events.push("hit");
}

// shared scoring (2D + 3D)
function pointTo(g, winner, why) {
  g.score[winner]++;
  g.events.push("point");
  const hi = Math.max(g.score[0], g.score[1]);
  const diff = Math.abs(g.score[0] - g.score[1]);
  if (hi >= 11 && diff >= 2) {
    g.state = "gameover";
    g.banner = g.names[winner] + " WINS " + g.score[winner] + "–" + g.score[1 - winner];
    g.sub = "Players can press R for a rematch";
    g.events.push("win");
  } else {
    g.state = "point";
    g.stateT = 1.4;
    g.server = winner;
    g.banner = "POINT " + g.names[winner];
    g.sub = why;
  }
}

function processSwing(g, i, dt) {
  const p = g.players[i];
  p.swingT = Math.max(0, p.swingT - dt);
  p.swingCool = Math.max(0, p.swingCool - dt);
  const s = !!g.inputs[i].s;
  if (s && !p.sHeld && p.swingCool <= 0) {   // rising edge starts a swing
    p.swingT = SWING_T;
    p.swingCool = SWING_CD;
    g.events.push("swing");
  }
  p.sHeld = s;
}
function movePlayer2(g, i, dt) {
  const p = g.players[i], k = g.inputs[i];
  p.vx = (k.r ? SPD2 : 0) - (k.l ? SPD2 : 0);
  p.vy = (k.d ? SPD2 : 0) - (k.u ? SPD2 : 0);
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  if (i === 0) p.x = Math.max(CL - 30, Math.min(NETX - 46, p.x));
  else p.x = Math.max(NETX + 46, Math.min(CR + 30, p.x));
  p.y = Math.max(190, Math.min(GROUND - PH / 2 - 4, p.y));
  p.cool = Math.max(0, p.cool - dt);
  processSwing(g, i, dt);
}
function tryHit2(g, i) {
  const p = g.players[i];
  if (p.swingT <= 0 || p.cool > 0) return;
  const b = g.ball;
  const hw = PW / 2 + BR2 + 6, hh = PH / 2 + BR2 + 6;
  if (Math.abs(b.x - p.x) > hw || Math.abs(b.y - p.y) > hh) return;
  const onOwnSide = i === 0 ? b.x < NETX + 20 : b.x > NETX - 20;
  if (!onOwnSide) return;
  const dir = i === 0 ? 1 : -1;
  const d = Math.abs(NETX - b.x);
  const rel = Math.max(-1, Math.min(1, (b.y - p.y) / (PH / 2)));
  b.vx = dir * (300 + d * 0.42 + Math.abs(p.vx) * 0.35 + Math.random() * 40);
  b.vy = -500 - Math.max(0, -p.vy) * 0.35 + rel * 130 + Math.random() * 40 - 20;
  // shot shaping: hold toward-net to drive (smash down when the ball is high), away to lob
  const kk = g.inputs[i];
  const toward = i === 0 ? kk.r : kk.l;
  const away = i === 0 ? kk.l : kk.r;
  if (toward) {
    b.vx *= 1.3;
    b.vy = b.y < NETTOP - 50 ? 140 + Math.random() * 40    // ball above net: hammer it down
                             : -360 - Math.random() * 30;  // low ball: flat risky drive
  } else if (away) {
    b.vx *= 0.78;
    b.vy = -680 - Math.random() * 40;                      // lob
  }
  b.vx = Math.max(-980, Math.min(980, b.vx));
  b.vy = Math.max(-760, b.vy);
  p.cool = 0.32;
  p.swingT = 0;
  g.lastHitter = i;
  g.bounces = 0; g.bounceSide = -1;
  g.events.push("hit");
}
function updateBall2(g, dt) {
  const b = g.ball;
  const px = b.x;
  b.vy += G2 * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  const crossed = (px - NETX) * (b.x - NETX) <= 0;
  if (crossed && b.y + BR2 > NETTOP) {
    b.x = px < NETX ? NETX - BR2 - 2 : NETX + BR2 + 2;
    b.vx *= -0.22;
    b.vy = Math.max(b.vy, 60);
    g.events.push("net");
  }
  if (b.x < BR2) { b.x = BR2; b.vx = Math.abs(b.vx) * 0.5; }
  if (b.x > W2 - BR2) { b.x = W2 - BR2; b.vx = -Math.abs(b.vx) * 0.5; }
  if (b.y + BR2 >= GROUND) {
    b.y = GROUND - BR2;
    if (b.x < CL - BR2 || b.x > CR + BR2) {   // ball edge on the line is in
      if (g.bounces > 0) {
        // already bounced in-bounds since the last hit — the receiver let it escape
        pointTo(g, g.lastHitter, g.names[1 - g.lastHitter] + " let it get away");
      } else {
        pointTo(g, 1 - g.lastHitter, g.names[g.lastHitter] + " hit it out");
      }
      return;
    }
    const side = b.x < NETX ? 0 : 1;
    if (side !== g.bounceSide) { g.bounceSide = side; g.bounces = 1; }
    else g.bounces++;
    if (g.bounces >= 2) {
      pointTo(g, 1 - side, "Double bounce on " + g.names[side] + "'s side");
      return;
    }
    b.vy = -Math.abs(b.vy) * 0.62;
    b.vx *= 0.94;
    g.events.push("bounce");
    if (Math.abs(b.vy) < 90) {
      pointTo(g, 1 - side, "Ball died on " + g.names[side] + "'s side");
    }
  }
}
function settleBall2(g, dt) {
  const b = g.ball;
  b.vy += G2 * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  if (b.y + BR2 >= GROUND) {
    b.y = GROUND - BR2;
    b.vy = -Math.abs(b.vy) * 0.5;
    b.vx *= 0.9;
  }
}
function tick2(g, dt) {
  movePlayer2(g, 0, dt);
  movePlayer2(g, 1, dt);
  if (g.state === "serve") {
    const s = g.players[g.server];
    g.ball.x = s.x + (g.server === 0 ? 26 : -26);
    g.ball.y = s.y - 10;
    g.stateT -= dt;
    const swungServe = !g.autoServe && s.swingT > 0;
    if (g.stateT <= 0 || swungServe) launchServe2(g);
  } else if (g.state === "play") {
    tryHit2(g, 0); tryHit2(g, 1);
    updateBall2(g, dt);
  } else if (g.state === "point") {
    settleBall2(g, dt);
    g.stateT -= dt;
    if (g.stateT <= 0) startServe2(g);
  }
}

// =====================================================================
// 3D engine (meters; x along court, net at x=0; y up; z across width)
// =====================================================================
const HL = 6.7;
const HW = 3.05;
const NETH = 0.86;
const G3 = 12;
const BR3 = 0.1;
const SPD3 = 6.5;
const PY = 1.0;
const HITR = 1.05;

function makePlayer3(side) {
  return { x: side === 0 ? -(HL - 1.5) : HL - 1.5, z: 0, vx: 0, vz: 0, cool: 0, swingT: 0, swingCool: 0, sHeld: false };
}
function createGame3() {
  return {
    mode3d: true,
    state: "waiting", stateT: 0,
    score: [0, 0], server: 0, lastHitter: 0,
    bounces: 0, bounceSide: -1,
    banner: "WAITING FOR PLAYERS", sub: "Share the room code",
    names: ["HOME", "AWAY"],
    botSeats: [false, false],
    players: [makePlayer3(0), makePlayer3(1)],
    inputs: [{ u: 0, d: 0, l: 0, r: 0, s: 0 }, { u: 0, d: 0, l: 0, r: 0, s: 0 }],
    ball: { x: 0, y: -5, z: 0, vx: 0, vy: 0, vz: 0 },
    events: [],
  };
}
function startServe3(g) {
  g.state = "serve";
  g.autoServe = g.botSeats[g.server];
  g.stateT = g.autoServe ? 1.0 : 6.0;
  g.bounces = 0; g.bounceSide = -1;
  g.lastHitter = g.server;
  g.players[0] = makePlayer3(0);
  g.players[1] = makePlayer3(1);
  const s = g.players[g.server];
  const dir = g.server === 0 ? 1 : -1;
  g.ball.x = s.x + dir * 0.5;
  g.ball.y = PY + 0.3;
  g.ball.z = s.z;
  g.ball.vx = g.ball.vy = g.ball.vz = 0;
  g.banner = g.names[g.server] + " TO SERVE";
  g.sub = g.autoServe ? "" : "Press SPACE to serve";
}
function launchServe3(g) {
  g.state = "play"; g.banner = ""; g.sub = "";
  const dir = g.server === 0 ? 1 : -1;
  g.ball.vx = dir * (7.2 + Math.random() * 1.2);
  g.ball.vy = 4.4 + Math.random() * 0.5;
  g.ball.vz = (Math.random() - 0.5) * 2.4;
  g.players[g.server].cool = 0.4;
  g.events.push("hit");
}
function movePlayer3(g, i, dt) {
  const p = g.players[i], k = g.inputs[i];
  const toNet = i === 0 ? 1 : -1;
  const zdir = i === 0 ? 1 : -1;
  p.vx = ((k.u ? SPD3 : 0) - (k.d ? SPD3 : 0)) * toNet;
  p.vz = ((k.r ? SPD3 : 0) - (k.l ? SPD3 : 0)) * zdir;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  if (i === 0) p.x = Math.max(-HL - 0.6, Math.min(-0.7, p.x));
  else p.x = Math.max(0.7, Math.min(HL + 0.6, p.x));
  p.z = Math.max(-HW - 0.5, Math.min(HW + 0.5, p.z));
  p.cool = Math.max(0, p.cool - dt);
  processSwing(g, i, dt);
}
function tryHit3(g, i) {
  const p = g.players[i];
  if (p.swingT <= 0 || p.cool > 0) return;
  const b = g.ball;
  const dx = b.x - p.x, dy = b.y - PY, dz = b.z - p.z;
  if (dx * dx + dy * dy + dz * dz > HITR * HITR) return;
  const onOwnSide = i === 0 ? b.x < 0.3 : b.x > -0.3;
  if (!onOwnSide) return;
  const dir = i === 0 ? 1 : -1;
  const dNet = Math.abs(b.x);
  const speed = 6.6 + dNet * 0.55 + Math.abs(p.vx) * 0.35 + Math.random() * 0.8;
  b.vx = dir * speed;
  b.vy = 3.7 + Math.max(0, dNet - 2) * 0.28 + Math.random() * 0.6;
  // shot shaping: hold W (toward net) to drive/smash downwards, S (away) to lob
  const kk = g.inputs[i];
  if (kk.u) {
    b.vx *= 1.28;
    b.vy = b.y > NETH + 0.25 ? -0.6 - (b.y - NETH) * 0.5   // ball above net: smash down
                             : 1.7;                         // low ball: flat risky drive
  } else if (kk.d) {
    b.vx *= 0.8;
    b.vy = 5.6 + Math.random() * 0.5;                       // lob
  }
  const targetZ = (Math.random() - 0.5) * 4.4;
  const flightT = Math.max(0.55, (dNet + 4) / speed);
  b.vz = (targetZ - b.z) / flightT + p.vz * 0.4;
  b.vz = Math.max(-4, Math.min(4, b.vz));
  p.cool = 0.32;
  p.swingT = 0;
  g.lastHitter = i;
  g.bounces = 0; g.bounceSide = -1;
  g.events.push("hit");
}
function updateBall3(g, dt) {
  const b = g.ball;
  const px = b.x;
  b.vy -= G3 * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  const crossed = px * b.x <= 0 && px !== b.x;
  if (crossed && b.y - BR3 < NETH && Math.abs(b.z) < HW + 0.3) {
    b.x = px < 0 ? -BR3 - 0.02 : BR3 + 0.02;
    b.vx *= -0.2;
    if (b.vy > 0) b.vy *= 0.4;
    g.events.push("net");
  }
  if (b.y - BR3 <= 0) {
    b.y = BR3;
    const out = Math.abs(b.x) > HL + BR3 || Math.abs(b.z) > HW + BR3;   // ball edge on the line is in
    if (out) {
      if (g.bounces > 0) {
        // already bounced in-bounds since the last hit — the receiver let it escape
        pointTo(g, g.lastHitter, g.names[1 - g.lastHitter] + " let it get away");
      } else {
        pointTo(g, 1 - g.lastHitter, g.names[g.lastHitter] + " hit it out");
      }
      return;
    }
    const side = b.x < 0 ? 0 : 1;
    if (side !== g.bounceSide) { g.bounceSide = side; g.bounces = 1; }
    else g.bounces++;
    if (g.bounces >= 2) {
      pointTo(g, 1 - side, "Double bounce on " + g.names[side] + "'s side");
      return;
    }
    b.vy = Math.abs(b.vy) * 0.62;
    b.vx *= 0.94;
    b.vz *= 0.94;
    g.events.push("bounce");
    if (b.vy < 1.1) {
      pointTo(g, 1 - side, "Ball died on " + g.names[side] + "'s side");
    }
  }
}
function settleBall3(g, dt) {
  const b = g.ball;
  b.vy -= G3 * dt;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
  b.z += b.vz * dt;
  if (b.y - BR3 <= 0) {
    b.y = BR3;
    b.vy = Math.abs(b.vy) * 0.5;
    b.vx *= 0.9;
    b.vz *= 0.9;
  }
}
function tick3(g, dt) {
  movePlayer3(g, 0, dt);
  movePlayer3(g, 1, dt);
  if (g.state === "serve") {
    const s = g.players[g.server];
    const dir = g.server === 0 ? 1 : -1;
    g.ball.x = s.x + dir * 0.5;
    g.ball.y = PY + 0.3;
    g.ball.z = s.z;
    g.stateT -= dt;
    const swungServe = !g.autoServe && s.swingT > 0;
    if (g.stateT <= 0 || swungServe) launchServe3(g);
  } else if (g.state === "play") {
    tryHit3(g, 0); tryHit3(g, 1);
    updateBall3(g, dt);
  } else if (g.state === "point") {
    settleBall3(g, dt);
    g.stateT -= dt;
    if (g.stateT <= 0) startServe3(g);
  }
}

// =====================================================================
// rooms + websocket
// =====================================================================
// room: { code, mode, seats:[ws|null, ws|null], specs:Set<ws>, g }
const rooms = new Map();
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function newCode() {
  for (;;) {
    let c = "";
    for (let i = 0; i < 4; i++) c += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
    if (!rooms.has(c)) return c;
  }
}
function cleanName(n) {
  return String(n || "").replace(/[^\w \-'.]/g, " ").replace(/\s+/g, " ").trim().slice(0, 12);
}
function send(ws, msg) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
}
function members(room) {
  // real connections only — CPU seats are not members
  const out = [];
  if (room.seats[0] && !room.seats[0].bot) out.push(room.seats[0]);
  if (room.seats[1] && !room.seats[1].bot) out.push(room.seats[1]);
  for (const s of room.specs) out.push(s);
  return out;
}
function broadcast(room, msg) {
  for (const ws of members(room)) send(ws, msg);
}
function setNames(room) {
  room.g.names = [
    room.seats[0] && room.seats[0].name ? room.seats[0].name.toUpperCase() : "HOME",
    room.seats[1] && room.seats[1].name ? room.seats[1].name.toUpperCase() : "AWAY",
  ];
}
function freshGame(room) {
  room.g = room.mode === "3d" ? createGame3() : createGame2();
  room.g.botSeats = [!!(room.seats[0] && room.seats[0].bot), !!(room.seats[1] && room.seats[1].bot)];
  setNames(room);
  return room.g;
}
function startServeAny(room) {
  if (room.mode === "3d") startServe3(room.g);
  else startServe2(room.g);
}
function broadcastRoster(room) {
  const specNames = [];
  for (const s of room.specs) specNames.push(s.name || "GUEST");
  broadcast(room, {
    t: "roster",
    seats: [room.seats[0] ? room.seats[0].name || "PLAYER" : null,
            room.seats[1] ? room.seats[1].name || "PLAYER" : null],
    bots: [!!(room.seats[0] && room.seats[0].bot), !!(room.seats[1] && room.seats[1].bot)],
    specs: specNames,
  });
}
function humanSeats(room) {
  let n = 0;
  for (const s of room.seats) if (s && !s.bot) n++;
  return n;
}
function dropBots(room) {
  for (let i = 0; i < 2; i++) if (room.seats[i] && room.seats[i].bot) room.seats[i] = null;
}

// ---------- 3D CPU opponent ----------
function botThink(room) {
  const g = room.g;
  for (let i = 0; i < 2; i++) {
    const seat = room.seats[i];
    if (!seat || !seat.bot) continue;
    const p = g.players[i], b = g.ball, k = g.inputs[i];
    const homeX = (i === 0 ? -1 : 1) * (HL - 1.4);
    let tx = homeX, tz = 0;
    const incoming = (i === 0 && b.vx < 0) || (i === 1 && b.vx > 0);
    const onMySide = i === 0 ? b.x < 0 : b.x > 0;
    if (g.state === "play" && (incoming || onMySide)) {
      tx = b.x + b.vx * 0.22;
      tz = b.z + b.vz * 0.18;
    }
    tz += Math.sin((room.botT || 0) * 2.3) * 0.35;   // imperfection: drifts off the ball
    if (i === 0) tx = Math.max(-HL - 0.5, Math.min(-0.8, tx));
    else tx = Math.max(0.8, Math.min(HL + 0.5, tx));
    tz = Math.max(-HW - 0.4, Math.min(HW + 0.4, tz));
    const dx = tx - p.x, dz = tz - p.z, dead = 0.16;
    const toNet = i === 0 ? 1 : -1, zdir = i === 0 ? 1 : -1;
    k.u = dx * toNet > dead;
    k.d = dx * toNet < -dead;
    k.r = dz * zdir > dead;
    k.l = dz * zdir < -dead;
    // swing when the ball is close enough to strike
    const bx = g.ball.x - p.x, by = g.ball.y - PY, bz = g.ball.z - p.z;
    const near = bx * bx + by * by + bz * bz < 1.2;
    k.s = g.state === "play" && near;
  }
}
const r2 = (n) => Math.round(n * 100) / 100;
// paddle state: 0 = ready, 1 = mid-swing, 2 = recovering (whiff/hit lockout)
const swingState = (p) => (p.swingT > 0 ? 1 : p.cool > 0 || p.swingCool > 0 ? 2 : 0);
function snapshot(room) {
  const g = room.g;
  let msg;
  if (room.mode === "3d") {
    msg = {
      t: "s", st: g.state,
      p: g.players.map((p) => [r2(p.x), r2(p.z), swingState(p)]),
      b: [r2(g.ball.x), r2(g.ball.y), r2(g.ball.z)],
      sc: g.score, sv: g.server, bn: g.banner, sb: g.sub, ev: g.events,
    };
  } else {
    msg = {
      t: "s", st: g.state,
      p: g.players.map((p) => [Math.round(p.x), Math.round(p.y), swingState(p)]),
      b: [Math.round(g.ball.x), Math.round(g.ball.y)],
      sc: g.score, sv: g.server, bn: g.banner, sb: g.sub, ev: g.events,
    };
  }
  g.events = [];
  broadcast(room, msg);
}

setInterval(() => {
  for (const room of rooms.values()) {
    if (members(room).length > 0) {
      room.botT = (room.botT || 0) + TICK;
      if (room.seats.some((s) => s && s.bot)) botThink(room);
      if (room.mode === "3d") tick3(room.g, TICK);
      else tick2(room.g, TICK);
      snapshot(room);
    }
  }
}, 1000 * TICK);

const wss = new WebSocketServer({ server });

wss.on("connection", (ws) => {
  ws.room = null;
  ws.role = null;   // 'seat' | 'spec' | null
  ws.side = -1;
  ws.name = "";

  ws.on("message", (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (typeof m !== "object" || m === null) return;

    if (m.t === "create") {
      leaveRoom(ws);
      ws.name = cleanName(m.name);
      const mode = m.mode === "3d" ? "3d" : "2d";
      const code = newCode();
      const room = { code, mode, seats: [null, null], specs: new Set(), g: null };
      rooms.set(code, room);
      ws.room = room;
      ws.role = "spec";       // undecided members watch until they take a seat
      room.specs.add(ws);
      freshGame(room);
      send(ws, { t: "joined", code, mode });
      broadcastRoster(room);
    } else if (m.t === "join") {
      leaveRoom(ws);
      ws.name = cleanName(m.name);
      const code = String(m.code || "").toUpperCase().trim();
      const mode = m.mode === "3d" ? "3d" : "2d";
      const room = rooms.get(code);
      if (!room) { send(ws, { t: "err", msg: "Room " + code + " not found" }); return; }
      if (room.mode !== mode) {
        send(ws, { t: "err", msg: "Room " + code + " is a " + room.mode.toUpperCase() + " game — open the " + room.mode.toUpperCase() + " page to join it" });
        return;
      }
      ws.room = room;
      ws.role = "spec";
      room.specs.add(ws);
      send(ws, { t: "joined", code, mode });
      broadcastRoster(room);
    } else if (m.t === "seat") {
      const room = ws.room;
      if (!room || ws.role === "seat") return;
      let side = !room.seats[0] ? 0 : !room.seats[1] ? 1 : -1;
      if (side === -1) {
        // a human can take over a CPU paddle
        if (room.seats[0].bot) side = 0;
        else if (room.seats[1].bot) side = 1;
      }
      if (side === -1) { send(ws, { t: "err", msg: "Both paddles are taken — spectate instead" }); return; }
      room.specs.delete(ws);
      room.seats[side] = ws;
      ws.role = "seat";
      ws.side = side;
      send(ws, { t: "seated", side });
      if (room.seats[0] && room.seats[1]) {
        const g = freshGame(room);
        g.server = Math.random() < 0.5 ? 0 : 1;
        startServeAny(room);
        broadcast(room, { t: "start" });
      } else {
        setNames(room);
        room.g.banner = "WAITING FOR PLAYERS";
        room.g.sub = "Share the room code";
      }
      broadcastRoster(room);
    } else if (m.t === "cpu") {
      const room = ws.room;
      if (!room) return;
      if (room.mode !== "3d") { send(ws, { t: "err", msg: "CPU opponent is only available on the 3D court" }); return; }
      const side = !room.seats[0] ? 0 : !room.seats[1] ? 1 : -1;
      if (side === -1) { send(ws, { t: "err", msg: "Both paddles are taken" }); return; }
      room.seats[side] = { bot: true, name: "CPU" };
      if (room.seats[0] && room.seats[1]) {
        const g = freshGame(room);
        g.server = Math.random() < 0.5 ? 0 : 1;
        startServeAny(room);
        broadcast(room, { t: "start" });
      }
      broadcastRoster(room);
    } else if (m.t === "spectate") {
      const room = ws.room;
      if (!room) return;
      if (ws.role === "seat" && room.seats[ws.side] === ws) {
        room.seats[ws.side] = null;
        ws.side = -1;
        if (humanSeats(room) === 0) dropBots(room);   // CPU doesn't play alone
        vacatedSeat(room, ws.name);
      }
      ws.role = "spec";
      room.specs.add(ws);
      send(ws, { t: "spectating" });
      broadcastRoster(room);
    } else if (m.t === "input") {
      if (!ws.room || ws.role !== "seat" || ws.side < 0) return;
      const k = ws.room.g.inputs[ws.side];
      k.u = !!m.u; k.d = !!m.d; k.l = !!m.l; k.r = !!m.r; k.s = !!m.s;
    } else if (m.t === "rematch") {
      const room = ws.room;
      if (!room || ws.role !== "seat" || room.g.state !== "gameover") return;
      if (room.seats[0] && room.seats[1]) {
        const g = freshGame(room);
        g.server = Math.random() < 0.5 ? 0 : 1;
        startServeAny(room);
      }
    }
  });

  ws.on("close", () => leaveRoom(ws));
});

function vacatedSeat(room, name) {
  const g = freshGame(room);
  g.banner = (name ? name.toUpperCase() : "A PLAYER") + " LEFT THE MATCH";
  g.sub = "Waiting for a new challenger — room " + room.code;
  broadcast(room, { t: "seat_open" });
}

function leaveRoom(ws) {
  const room = ws.room;
  if (!room) return;
  ws.room = null;
  if (ws.role === "seat" && room.seats[ws.side] === ws) {
    room.seats[ws.side] = null;
    ws.side = -1;
    if (humanSeats(room) === 0) dropBots(room);   // CPU doesn't play alone
    if (members(room).length > 0) vacatedSeat(room, ws.name);
  } else {
    room.specs.delete(ws);
  }
  ws.role = null;
  if (members(room).length === 0) {
    rooms.delete(room.code);
  } else {
    broadcastRoster(room);
  }
}

server.listen(PORT, () => {
  const nets = require("os").networkInterfaces();
  const lan = [];
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      if (n.family === "IPv4" && !n.internal) lan.push(n.address);
    }
  }
  console.log("Floodlight Pickleball server running:");
  console.log("  Local:   http://localhost:" + PORT + "  (2D)");
  console.log("  Local:   http://localhost:" + PORT + "/3d  (3D)");
  for (const ip of lan) console.log("  Network: http://" + ip + ":" + PORT);
});
