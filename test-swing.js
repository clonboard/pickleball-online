"use strict";
// Integration test: swing-to-hit mechanic.
const WebSocket = require("ws");
const URL = "ws://localhost:3000";

function client(name) {
  const ws = new WebSocket(URL);
  ws.inbox = [];
  ws.events = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.t === "s") { ws.lastSnap = m; for (const e of m.ev || []) ws.events.push(e); }
    else ws.inbox.push(m);
  });
  ws.tag = name;
  return new Promise((res) => ws.on("open", () => res(ws)));
}
const say = (ws, m) => ws.send(JSON.stringify(m));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function expectMsg(ws, type, timeout = 2000) {
  const t0 = Date.now();
  for (;;) {
    const i = ws.inbox.findIndex((m) => m.t === type);
    if (i >= 0) return ws.inbox.splice(i, 1)[0];
    if (Date.now() - t0 > timeout) throw new Error(ws.tag + ": timed out waiting for '" + type + "'");
    await wait(25);
  }
}
let pass = 0;
function ok(cond, label) {
  if (!cond) throw new Error("FAIL: " + label);
  pass++;
  console.log("  ok - " + label);
}

(async () => {
  const alice = await client("alice");
  say(alice, { t: "create", mode: "2d", name: "Alice" });
  const { code } = await expectMsg(alice, "joined");
  say(alice, { t: "seat" });
  await expectMsg(alice, "seated");
  const bob = await client("bob");
  say(bob, { t: "join", code, mode: "2d", name: "Bob" });
  await expectMsg(bob, "joined");
  say(bob, { t: "seat" });
  await expectMsg(bob, "seated");
  await expectMsg(alice, "start");

  // 1. serve no longer auto-launches after 1s — waits for the server's swing
  await wait(2000);
  ok(alice.lastSnap.st === "serve", "still in serve state after 2s (no auto-launch)");
  ok(/SPACE/i.test(alice.lastSnap.sb), "serve prompt shown: '" + alice.lastSnap.sb + "'");

  // 2. whoever is serving launches it with a swing
  const server = alice.lastSnap.sv;
  const srv = server === 0 ? alice : bob;
  alice.events.length = 0;
  say(srv, { t: "input", u: 0, d: 0, l: 0, r: 0, s: 1 });
  await wait(400);
  say(srv, { t: "input", u: 0, d: 0, l: 0, r: 0, s: 0 });
  ok(alice.lastSnap.st === "play", "swing launched the serve (state=" + alice.lastSnap.st + ")");
  ok(alice.events.includes("swing"), "swing event broadcast");
  ok(alice.events.includes("hit"), "serve hit event broadcast");

  // 3. idle receiver never returns it — exactly one hit (the serve) then a point
  alice.events.length = 0;
  const t0 = Date.now();
  while (!alice.events.includes("point")) {
    if (Date.now() - t0 > 15000) throw new Error("FAIL: rally never ended");
    await wait(100);
  }
  const hits = alice.events.filter((e) => e === "hit").length;
  ok(hits === 0, "no paddle contact without a swing (hits after serve: " + hits + ")");
  ok(alice.lastSnap.sc[0] + alice.lastSnap.sc[1] === 1, "point awarded: " + alice.lastSnap.sc.join("-"));

  // 4. paddle state field reports swing phases (0/1/2)
  say(alice, { t: "input", u: 0, d: 0, l: 0, r: 0, s: 1 });
  await wait(120);
  const stMid = alice.lastSnap.p[0][2];
  await wait(400);
  const stAfter = alice.lastSnap.p[0][2];
  say(alice, { t: "input", u: 0, d: 0, l: 0, r: 0, s: 0 });
  ok(stMid === 1, "mid-swing state=1 (got " + stMid + ")");
  ok(stAfter === 2, "recovery state=2 after window (got " + stAfter + ")");

  alice.close(); bob.close();
  console.log("\nALL " + pass + " CHECKS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
