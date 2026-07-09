# Floodlight Pickleball 🏓

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/clonboard/pickleball-online)

Online multiplayer pickleball under the night lights — 2D and 3D courts, real rooms, spectators, and a CPU opponent.

- **2D court:** `/`
- **3D court:** `/3d`

## How to play

1. Enter your name, create a room, and send the invite link (or 4-letter code) to a friend.
2. Joiners choose **Play** or **Spectate** — spectators watch live with a broadcast camera.
3. Move with **WASD** or arrows. Press **Space** to swing — the paddle only connects mid-swing, and a whiff locks you out for half a second. Space also serves.
4. Shape your shot: hold **toward the net** while swinging to drive (or smash downward when the ball is high), hold **away** to lob.
5. One bounce allowed per side. Past the lines is out. Net cords are live. Rally scoring, first to **11 win by 2**.

On the 3D court you can also click **Play vs CPU** for a solo match — and a friend can take over the CPU's paddle at any time.

## Architecture

One Node process: HTTP static file server + authoritative WebSocket game server (60 Hz physics, rooms, rally rules). Clients render server snapshots — canvas in 2D, Three.js in 3D.

## Run locally

```bash
npm install
npm start          # http://localhost:3000
```

Integration tests (against a running server):

```bash
node test-flow.js && node test-swing.js && node test-rules.js && node test-cpu.js
```
