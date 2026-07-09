"use strict";
// Regression test: a shot that lands in-bounds can never cost the hitter the rally.
// With an idle receiver, every rally must end in the HITTER's favor
// (double bounce, dead ball, or bounced-then-escaped — all the receiver's fault).
const WebSocket = require("ws");
const URL = "ws://localhost:3000";

function client(name) {
  const ws = new WebSocket(URL);
  ws.inbox = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.t === "s") ws.lastSnap = m;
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
  await wait(200);

  // play 5 rallies: server always swings the serve, receiver never swings.
  // the server must win every single rally — the old bug gave the receiver
  // the point whenever the ball bounced in and then escaped past the baseline.
  for (let rally = 1; rally <= 5; rally++) {
    // wait for serve state
    let t0 = Date.now();
    while (!alice.lastSnap || alice.lastSnap.st !== "serve") {
      if (Date.now() - t0 > 10000) throw new Error("FAIL: never reached serve state");
      await wait(50);
    }
    const server = alice.lastSnap.sv;
    const scBefore = [...alice.lastSnap.sc];
    const srv = server === 0 ? alice : bob;
    // pulse swing to serve
    say(srv, { t: "input", u: 0, d: 0, l: 0, r: 0, s: 1 });
    await wait(250);
    say(srv, { t: "input", u: 0, d: 0, l: 0, r: 0, s: 0 });
    // wait for the rally to resolve
    t0 = Date.now();
    while (alice.lastSnap.sc[0] + alice.lastSnap.sc[1] === scBefore[0] + scBefore[1]) {
      if (Date.now() - t0 > 15000) throw new Error("FAIL: rally " + rally + " never resolved");
      await wait(50);
    }
    const winner = alice.lastSnap.sc[0] > scBefore[0] ? 0 : 1;
    ok(winner === server,
      "rally " + rally + ": point to the hitter (server=" + (server === 0 ? "Alice" : "Bob") +
      ", reason: '" + alice.lastSnap.sb + "')");
    if (alice.lastSnap.st === "gameover") break;
  }

  alice.close(); bob.close();
  console.log("\nALL " + pass + " CHECKS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
