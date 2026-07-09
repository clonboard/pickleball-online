"use strict";
const WebSocket = require("ws");
const ws = new WebSocket("ws://localhost:3000");
const say = (m) => ws.send(JSON.stringify(m));
let n = 0;
ws.on("open", () => {
  say({ t: "create", mode: "3d", name: "Dbg" });
  setTimeout(() => say({ t: "seat" }), 100);
  setTimeout(() => say({ t: "cpu" }), 200);
  setTimeout(() => process.exit(0), 14000);
});
ws.on("message", (d) => {
  const m = JSON.parse(d);
  if (m.t === "s") {
    if (++n % 30 === 0) console.log(m.st, "ball", m.b.join(","), "p0", m.p[0].join(","), "p1", m.p[1].join(","), "score", m.sc.join("-"), "bn", m.bn);
  } else console.log(">>", JSON.stringify(m));
});
