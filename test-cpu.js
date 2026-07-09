"use strict";
// Integration test: 3D CPU opponent.
const WebSocket = require("ws");
const URL = "ws://localhost:3000";

function client(name) {
  const ws = new WebSocket(URL);
  ws.inbox = [];
  ws.snaps = [];
  ws.on("message", (d) => {
    const m = JSON.parse(d);
    if (m.t === "s") { ws.lastSnap = m; ws.snaps.push(m); }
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
  // Chi creates 3D room, takes a paddle, summons CPU
  const chi = await client("chi");
  say(chi, { t: "create", mode: "3d", name: "Chi" });
  const { code } = await expectMsg(chi, "joined");
  await expectMsg(chi, "roster");
  say(chi, { t: "seat" });
  await expectMsg(chi, "seated");
  await expectMsg(chi, "roster");
  say(chi, { t: "cpu" });
  await expectMsg(chi, "start");
  const ros = await expectMsg(chi, "roster");
  ok(ros.seats.includes("CPU"), "CPU seated: " + JSON.stringify(ros.seats));
  ok(ros.bots[0] || ros.bots[1], "bots flag set");

  // CPU actually plays: poll until a point is scored (rallies vs an idle auto-hit paddle can run long)
  const t0 = Date.now();
  while (chi.lastSnap.sc[0] + chi.lastSnap.sc[1] === 0) {
    if (Date.now() - t0 > 25000) throw new Error("FAIL: no point scored in 25s: " + chi.lastSnap.sc.join("-"));
    await wait(200);
  }
  ok(true, "points scored vs idle human: " + chi.lastSnap.sc.join("-") + " after " + Math.round((Date.now() - t0) / 1000) + "s");
  const cpuSide = ros.seats[0] === "CPU" ? 0 : 1;
  const xs = new Set(chi.snaps.slice(-120).map((s) => s.p[cpuSide][0]));
  ok(xs.size > 5, "CPU paddle is moving (distinct x positions: " + xs.size + ")");

  // spectator sees CPU game and can take over the CPU paddle
  const dana = await client("dana");
  say(dana, { t: "join", code, mode: "3d", name: "Dana" });
  await expectMsg(dana, "joined");
  say(dana, { t: "spectate" });
  await expectMsg(dana, "spectating");
  dana.inbox = dana.inbox.filter((m) => m.t !== "roster");   // drop stale rosters
  say(dana, { t: "seat" });
  const seatedD = await expectMsg(dana, "seated");
  ok(seatedD.side === cpuSide, "Dana replaced CPU on side " + cpuSide);
  await expectMsg(dana, "start");
  const ros2 = await expectMsg(dana, "roster");
  ok(!ros2.seats.includes("CPU") && ros2.seats.includes("Dana"), "roster now Chi vs Dana: " + JSON.stringify(ros2.seats));
  ok(!ros2.bots[0] && !ros2.bots[1], "no bot flags after takeover");

  // CPU rejected in 2D room
  const eve = await client("eve");
  say(eve, { t: "create", mode: "2d", name: "Eve" });
  await expectMsg(eve, "joined");
  say(eve, { t: "cpu" });
  const err = await expectMsg(eve, "err");
  ok(/3D/.test(err.msg), "CPU rejected in 2D room");

  // bot cleanup: Chi leaves match vs CPU -> re-summon then leave
  const finn = await client("finn");
  say(finn, { t: "create", mode: "3d", name: "Finn" });
  const j2 = await expectMsg(finn, "joined");
  say(finn, { t: "seat" });
  await expectMsg(finn, "seated");
  say(finn, { t: "cpu" });
  await expectMsg(finn, "start");
  finn.close();
  await wait(300);
  // room should be gone: joining it again fails
  const gil = await client("gil");
  say(gil, { t: "join", code: j2.code, mode: "3d", name: "Gil" });
  const err2 = await expectMsg(gil, "err");
  ok(/not found/.test(err2.msg), "room deleted when last human left (CPU didn't keep it alive)");

  chi.close(); dana.close(); eve.close(); gil.close();
  console.log("\nALL " + pass + " CHECKS PASSED");
  process.exit(0);
})().catch((e) => { console.error(e.message); process.exit(1); });
