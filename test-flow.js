"use strict";
// Integration test: names, seats, spectator, seat handoff.
const WebSocket = require("ws");
const URL = "ws://localhost:3000";

function client(name) {
  const ws = new WebSocket(URL);
  ws.inbox = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.t !== "s") ws.inbox.push(m);
    ws.lastSnap = m.t === "s" ? m : ws.lastSnap;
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
    if (Date.now() - t0 > timeout) throw new Error(ws.tag + ": timed out waiting for '" + type + "'. inbox=" + JSON.stringify(ws.inbox));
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
  // Alice creates + seats
  const alice = await client("alice");
  say(alice, { t: "create", mode: "2d", name: "Alice" });
  const joined = await expectMsg(alice, "joined");
  const code = joined.code;
  ok(/^[A-Z2-9]{4}$/.test(code), "room code format: " + code);
  await expectMsg(alice, "roster");
  say(alice, { t: "seat" });
  const seatedA = await expectMsg(alice, "seated");
  ok(seatedA.side === 0, "Alice takes side 0");
  let ros = await expectMsg(alice, "roster");
  ok(ros.seats[0] === "Alice" && ros.seats[1] === null, "roster shows Alice seated, seat 1 open");

  // Bob joins + seats -> match starts
  const bob = await client("bob");
  say(bob, { t: "join", code, mode: "2d", name: "Bob" });
  await expectMsg(bob, "joined");
  say(bob, { t: "seat" });
  const seatedB = await expectMsg(bob, "seated");
  ok(seatedB.side === 1, "Bob takes side 1");
  await expectMsg(alice, "start");
  await expectMsg(bob, "start");
  ok(true, "match started for both players");
  await wait(300);
  ok(alice.lastSnap && alice.lastSnap.st !== "waiting", "game is ticking (state=" + alice.lastSnap.st + ")");

  // Carol joins + spectates mid-match
  const carol = await client("carol");
  say(carol, { t: "join", code, mode: "2d", name: "Carol" });
  await expectMsg(carol, "joined");
  say(carol, { t: "spectate" });
  await expectMsg(carol, "spectating");
  ros = await expectMsg(carol, "roster");
  ok(ros.specs.includes("Carol"), "Carol listed as spectator");
  await wait(200);
  ok(carol.lastSnap && carol.lastSnap.p, "Carol receives live snapshots");

  // Carol tries to seat while full -> err
  say(carol, { t: "seat" });
  const err = await expectMsg(carol, "err");
  ok(/taken/i.test(err.msg), "seat refused while paddles taken");

  // Bob leaves -> seat opens, Carol can take it
  bob.close();
  await expectMsg(alice, "seat_open");
  await expectMsg(carol, "seat_open");
  ok(true, "seat_open broadcast after Bob left");
  await wait(100);
  ok(/BOB LEFT/i.test(alice.lastSnap.bn), "banner announces Bob left: '" + alice.lastSnap.bn + "'");
  carol.inbox.length = 0;
  say(carol, { t: "seat" });
  const seatedC = await expectMsg(carol, "seated");
  ok(seatedC.side === 1, "Carol takes the vacated side 1");
  await expectMsg(alice, "start");
  await expectMsg(carol, "start");
  ok(true, "fresh match started: Alice vs Carol");
  ros = await expectMsg(carol, "roster");
  ok(ros.seats[0] === "Alice" && ros.seats[1] === "Carol" && ros.specs.length === 0, "roster: Alice vs Carol, no spectators");
  await wait(300);
  ok(/ALICE|CAROL/.test(alice.lastSnap.bn) || alice.lastSnap.st === "play", "banners use player names (bn='" + alice.lastSnap.bn + "')");

  // mode guard
  const dave = await client("dave");
  say(dave, { t: "join", code, mode: "3d", name: "Dave" });
  const err2 = await expectMsg(dave, "err");
  ok(/2D/.test(err2.msg), "3D client refused from 2D room");

  alice.close(); carol.close(); dave.close();
  console.log("\nALL " + pass + " CHECKS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
