# ARENA :: 1v1

A 3D first-person shooter set in a single arena, fought against a single computer-controlled opponent. Built with vanilla JavaScript, [Three.js](https://threejs.org/), and zero build tooling.

![Arena](https://img.shields.io/badge/engine-three.js-00e5ff) ![No Build](https://img.shields.io/badge/build-none-success)

## Controls

| Key            | Action                |
| -------------- | --------------------- |
| `↑` / `↓`     | Move forward / back   |
| `←` / `→`     | Turn left / right     |
| `SPACE`        | Fire weapon (hold for auto-fire) |
| `ENTER`        | Start / restart round (on title or end screen) |

## Goal

Reduce the opponent's health to zero before yours hits zero.

- Both fighters start with **100 HP**.
- Your shots do **16 damage**; the opponent's do **7 damage**.
- Each fighter has a fire cooldown, so timing and aim matter more than panicking on the trigger.
- Use the cover blocks scattered around the arena to break the opponent's line of sight.

## Running locally

The page uses ES modules and an import map, so it must be served over HTTP (you can't just open the HTML file from the filesystem).

Pick whichever serves you fastest:

```bash
python3 -m http.server 8765
```

```bash
npx serve .
```

```bash
php -S localhost:8765
```

Then open `http://localhost:8765/` in any modern browser (Chrome, Edge, Firefox, Safari).

## Project layout

```
.
├── index.html      # HUD, start / end overlays, mounts the canvas + game.js
├── styles.css      # Sci-fi HUD theme, crosshair, damage flash, screens
├── game.js         # Three.js scene, player + enemy AI, shooting, game loop
├── vercel.json     # Vercel static-hosting config (caching + headers)
├── deploy.sh       # One-shot GitHub + Vercel deployment script
├── .gitignore
└── README.md
```

## Deploying to Vercel via GitHub

This project is fully static, so deployment is essentially "push to GitHub, point Vercel at it." The included `deploy.sh` automates the whole flow.

### One-time setup

Install and authenticate the two CLIs the script uses:

```bash
brew install gh                         # or see https://cli.github.com
npm i -g vercel                         # https://vercel.com/cli

gh auth login                           # log in to GitHub
vercel login                            # log in to Vercel
```

### Deploy

```bash
./deploy.sh
```

This will:

1. Initialize git (if needed) and commit any local changes.
2. Create a public GitHub repo named `arena-1v1` under your user (if it doesn't already exist) and push `main`.
3. Link the folder to a Vercel project of the same name (creating one if needed).
4. Deploy to **production** and print the live URL.

The script is idempotent — re-running it just commits new changes, pushes, and triggers another deploy.

### Configuration

Override defaults via env vars:

```bash
REPO_NAME=arena-fps         ./deploy.sh   # different repo name
VISIBILITY=private          ./deploy.sh   # private repo
VERCEL_PROJECT=my-fps-game  ./deploy.sh   # different Vercel project name
PROD=0                      ./deploy.sh   # preview deploy instead of production
```

### Auto-deploy on every push

After the first deploy, open the Vercel project → **Settings → Git** and confirm the GitHub repo is connected. From then on, every `git push origin main` will automatically trigger a new production deployment.

### Manual alternative (no script)

If you'd rather click through the dashboard:

1. `git init && git add -A && git commit -m "init" && gh repo create arena-1v1 --public --source=. --push`
2. Go to <https://vercel.com/new>, import the repo, accept the defaults (no build command, output dir `./`), click **Deploy**.

## How it works

- **Rendering** — Three.js (`r160`) loaded directly via CDN with an import map. ACES filmic tone-mapping, soft shadows, exponential fog, and atmospheric corner point-lights set the mood.
- **Player** — A `PerspectiveCamera` carries an attached gun model. Movement is yaw-relative (turning then walking forward). Collision uses circle-vs-AABB resolution against obstacles and walls.
- **Shooting** — A `Raycaster` is cast from the camera forward. The first hit determines the damage target. A short fading line tracer plus a muzzle-flash light and HUD flash sell the shot.
- **Enemy AI** — Simple state-free behavior tree per frame: face the player, check line-of-sight via ray vs obstacle AABBs, then move to maintain a comfortable distance, strafe, and fire on cooldown when LOS is clear.
- **HUD** — DOM-based overlay (no canvas-drawn UI). Player and opponent health bars, hit/shot counters, damage screen flash, hit-marker, and start/end overlays.

## Tweaking

Most balance and feel knobs live in the `CONFIG` object at the top of `game.js`:

```js
const CONFIG = {
  arenaSize: 50,
  playerSpeed: 7,
  playerTurnSpeed: 2.6,
  playerDamage: 16,
  playerFireCooldown: 0.28,
  enemySpeed: 3.8,
  enemyDamage: 7,
  enemyFireCooldown: 1.4,
  // ...
};
```

Adjust to taste — make the opponent slower, give the player less HP, change the arena size — no rebuild required.
