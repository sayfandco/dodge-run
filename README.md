<div align="center">

<img src="public/icons/icon-192.png" width="96" alt="Dodge Run icon">

# Dodge Run by Sayf & Co.

**A 3D endless runner for Chrome, Android and every modern browser.**
Dodge, jump and slide through the city. Collect coins and diamonds, unlock runners and climb the leaderboard.

▶ **Play:** https://dodgerun.sayfandco.com

</div>

---

## Features

- **3D endless runner:** three lanes, jump, slide, low barriers, overhead signs and trams, with speed that builds as you go. **Ramps** lead up to the tram roofs so you can race across the rooftops.
- **Golden-hour city:** custom WebGL lighting with a sunset sky and sun, a distant skyline, ACES tone mapping, glass windows that light up, wet asphalt, tram rails, street lamps with glow, trees, and Sayf & Co. billboards.
- **Juice:** 3-2-1 countdown, camera swoop, speed lines, particles, screen flashes, floating pickup text, haptics, synthesised sound effects and a procedural music track that intensifies as you speed up.
- **First-run tutorial:** slow-motion hints teach jump, slide, dodge and ramps.
- **Works everywhere:** desktop (keyboard), phones and tablets (swipe). It is an installable **PWA**, so on Android Chrome you can *Add to Home screen* and it runs full-screen like an app, even offline.
- **Accounts with a live wallet:** every player gets a guest account instantly, and can save it as a full account (username, password, optional email) to play on any device. Coins, diamonds, runners and upgrades are stored on the server.
- **Coins and diamonds:** coins come from runs, diamonds are rare finds on the track and in daily rewards.
- **Power-ups:** Magnet, Shield, 2x Score, **Jetpack** (fly over the traffic through a trail of sky coins) and **Super Jump** (leap onto tram roofs).
- **Shop:** 6 runners (coins or diamonds), upgrades for all five power-ups (up to level 5), and a diamond-to-coin exchange.
- **Settings:** sound, music, vibration, graphics quality (High/Low), replay tutorial.
- **Revive:** keep a run going by spending diamonds (1, 2, 4, then 8).
- **Daily rewards:** a 7-day login streak.
- **Global leaderboard:** top 50 players plus your own rank.
- **Server-side anti-cheat:** each run is timed on the server, and coins, diamonds, distance and score are capped to what is possible in that time.
- **Brand:** Sayf & Co. navy `#0F1D30` and gold `#C9A55C`.
- **No frontend dependencies:** a small custom WebGL renderer keeps the download tiny, with automatic resolution scaling for low-end Android phones.

## Controls

| Action | Keyboard | Touch |
|---|---|---|
| Change lane | ← → or A D | Swipe left / right |
| Jump | ↑, W or Space | Swipe up or tap |
| Slide / drop fast | ↓ or S | Swipe down |
| Get on the rooftops | Run up a ramp (or Super Jump) | |
| Pause | Esc or P | ❚❚ button |

## Project structure

```
public/            Game client (static files)
  index.html       Screens: menu, HUD, pause, revive, results, modals
  css/style.css    Sayf & Co. themed UI
  js/engine.js     WebGL renderer: procedural materials, sky, glow sprites, tone mapping
  js/game.js       Game simulation, level generator, scene drawing
  js/main.js       UI, run lifecycle, shop, daily, leaderboard, account
  js/api.js        API client (token in localStorage)
  js/input.js      Keyboard + swipe controls
  js/audio.js      Synthesised sound effects + procedural music (Web Audio)
  sw.js            Service worker (offline play)
  manifest.webmanifest, icons/
server/            Node.js API + static server (no framework)
  index.js         Entry point (starts the server)
  app.js           HTTP server, routing, security headers, rate limits
  api.js           Endpoints
  economy.js       Prices, rewards, anti-cheat limits (single source of truth)
  auth.js          scrypt password hashing, signed tokens
  store/           MySQL store (production) and JSON file store (development)
test/              API tests (node --test)
```

## API

| Method | Path | What it does |
|---|---|---|
| GET | `/api/catalog` | Runners, upgrades, daily rewards, revive costs |
| POST | `/api/auth/guest` | Create a guest account |
| POST | `/api/auth/register` | Create an account (upgrades the current guest and keeps progress) |
| POST | `/api/auth/login` | Log in with username or email |
| GET | `/api/me` | Profile and live wallet |
| POST | `/api/runs/start` | Start a run (server timestamp) |
| POST | `/api/runs/revive` | Spend diamonds to revive |
| POST | `/api/runs/finish` | Submit the run; rewards are checked and credited |
| POST | `/api/shop/skin` · `/equip` · `/upgrade` · `/exchange` | Shop |
| POST | `/api/daily/claim` | Claim the daily reward |
| GET | `/api/leaderboard` | Top 50 and your rank |

## Run locally

Needs Node.js 18 or newer.

```bash
npm install
npm start          # http://localhost:3000 (uses ./data JSON store when DB_NAME is empty)
npm test           # API tests
```

## Deploy to Hostinger (dodgerun.sayfandco.com)

1. **Database:** in hPanel go to *Databases → MySQL* and create a database and user. The tables are created automatically on first start.
2. **Website:** add `dodgerun.sayfandco.com` as a **Node.js** website and connect this GitHub repository (branch `main`).
   - Entry file: `server/index.js` · Start command: `npm start` · Node 18+.
3. **Environment variables:**
   ```
   NODE_ENV=production
   TOKEN_SECRET=<long random string>
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=<mysql user>
   DB_PASSWORD=<mysql password>
   DB_NAME=<mysql database>
   ```
   Generate `TOKEN_SECRET` with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Keep it fixed; changing it logs everyone out.
4. Deploy. Check `https://dodgerun.sayfandco.com/api/health`, which returns `{"ok":true,"store":"mysql"}`.

Pushes to `main` redeploy automatically.

## Tuning the economy

All prices, rewards and limits are in `server/economy.js`. Change a number there and redeploy; the client reads them from `/api/catalog`.

---

© Sayf & Co. All rights reserved. · [sayfandco.com](https://sayfandco.com/)
