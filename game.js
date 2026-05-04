import * as THREE from 'three';

// =========================================================================
// CONFIG
// =========================================================================
const CONFIG = {
  arenaSize: 50,
  wallHeight: 6,
  playerEyeHeight: 1.7,
  playerRadius: 0.45,
  playerSpeed: 7,
  playerTurnSpeed: 2.6,
  playerMaxHP: 100,
  playerDamage: 16,
  playerFireCooldown: 0.28,
  playerRange: 80,

  enemyEyeHeight: 1.6,
  enemyRadius: 0.55,
  enemySpeed: 3.8,
  enemyMaxHP: 100,
  enemyDamage: 7,
  enemyFireCooldown: 1.4,
  enemyAimSpread: 0.06,    // radians at close range
  enemyDesiredDist: 9,     // tries to maintain this distance
  enemyDistTolerance: 2.5,
  enemyDetectRange: 60,

  tracerDuration: 0.07,
  fogDensity: 0.012,
};

// =========================================================================
// CORE THREE SETUP
// =========================================================================
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1626);
scene.fog = new THREE.FogExp2(0x0d1626, CONFIG.fogDensity);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 200);
camera.position.set(0, CONFIG.playerEyeHeight, 0);

// =========================================================================
// LIGHTING
// =========================================================================
const hemi = new THREE.HemisphereLight(0xb8d0f0, 0x1a2438, 1.6);
scene.add(hemi);

const ambient = new THREE.AmbientLight(0xa0b8d0, 0.55);
scene.add(ambient);

const dir = new THREE.DirectionalLight(0xe6f0ff, 1.6);
dir.position.set(20, 28, 12);
dir.castShadow = true;
dir.shadow.mapSize.set(2048, 2048);
dir.shadow.camera.near = 1;
dir.shadow.camera.far = 80;
dir.shadow.camera.left = -35;
dir.shadow.camera.right = 35;
dir.shadow.camera.top = 35;
dir.shadow.camera.bottom = -35;
dir.shadow.bias = -0.0008;
scene.add(dir);

const cornerLightColors = [0x00e5ff, 0xff3b5c, 0x00e5ff, 0xff3b5c];
const cornerLightPositions = [
  [-22, 4.5, -22], [22, 4.5, -22], [22, 4.5, 22], [-22, 4.5, 22],
];
cornerLightPositions.forEach((pos, i) => {
  const light = new THREE.PointLight(cornerLightColors[i], 2.4, 36, 1.4);
  light.position.set(...pos);
  scene.add(light);

  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 14, 14),
    new THREE.MeshBasicMaterial({ color: cornerLightColors[i] })
  );
  beacon.position.copy(light.position);
  scene.add(beacon);
});

// Central fill light high above the arena to define the floor and silhouettes
const centerFill = new THREE.PointLight(0xc8d8f0, 1.6, 60, 1.5);
centerFill.position.set(0, 14, 0);
scene.add(centerFill);

// =========================================================================
// ARENA
// =========================================================================
const HALF = CONFIG.arenaSize / 2;

// Floor
const floorGeo = new THREE.PlaneGeometry(CONFIG.arenaSize, CONFIG.arenaSize, 40, 40);
floorGeo.rotateX(-Math.PI / 2);
const floorMat = new THREE.MeshStandardMaterial({
  color: 0x46546c,
  roughness: 0.85,
  metalness: 0.12,
});
const floor = new THREE.Mesh(floorGeo, floorMat);
floor.receiveShadow = true;
scene.add(floor);

// Floor grid lines
const gridHelper = new THREE.GridHelper(CONFIG.arenaSize, 25, 0x00e5ff, 0x12303a);
gridHelper.position.y = 0.01;
gridHelper.material.opacity = 0.35;
gridHelper.material.transparent = true;
scene.add(gridHelper);

// Walls
const wallMat = new THREE.MeshStandardMaterial({
  color: 0x586d8c,
  roughness: 0.55,
  metalness: 0.3,
  emissive: 0x14253c,
  emissiveIntensity: 0.6,
});

const wallMeshes = [];
function makeWall(w, h, d, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  scene.add(m);
  wallMeshes.push(m);
  return m;
}

// 4 outer walls
makeWall(CONFIG.arenaSize, CONFIG.wallHeight, 1, 0, CONFIG.wallHeight / 2, -HALF);
makeWall(CONFIG.arenaSize, CONFIG.wallHeight, 1, 0, CONFIG.wallHeight / 2,  HALF);
makeWall(1, CONFIG.wallHeight, CONFIG.arenaSize, -HALF, CONFIG.wallHeight / 2, 0);
makeWall(1, CONFIG.wallHeight, CONFIG.arenaSize,  HALF, CONFIG.wallHeight / 2, 0);

// Wall trim glow strips at the top
const trimMat = new THREE.MeshBasicMaterial({ color: 0x00e5ff });
function makeTrim(w, d, x, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), trimMat);
  m.position.set(x, CONFIG.wallHeight + 0.05, z);
  scene.add(m);
}
makeTrim(CONFIG.arenaSize, 0.2, 0, -HALF);
makeTrim(CONFIG.arenaSize, 0.2, 0,  HALF);
makeTrim(0.2, CONFIG.arenaSize, -HALF, 0);
makeTrim(0.2, CONFIG.arenaSize,  HALF, 0);

// Obstacles (cover blocks). Each is a static AABB used for collision and LOS.
const obstacles = []; // { mesh, min:Vec3, max:Vec3 }

function addObstacle(w, h, d, x, z, color = 0x4a5b78) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.55,
    metalness: 0.3,
    emissive: 0x0e1a2c,
    emissiveIntensity: 0.6,
  });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  scene.add(m);

  // Glow stripe on top
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(w * 0.85, 0.06, d * 0.85),
    new THREE.MeshBasicMaterial({ color: 0x00e5ff })
  );
  stripe.position.set(x, h + 0.04, z);
  scene.add(stripe);

  obstacles.push({
    mesh: m,
    min: new THREE.Vector3(x - w / 2, 0, z - d / 2),
    max: new THREE.Vector3(x + w / 2, h, z + d / 2),
    width: w, depth: d, height: h,
  });
}

// Symmetric cover layout. Spawn lanes (around x=0 at front/back) are kept clear
// so the player and enemy can see each other on round start.
addObstacle(3, 2.5, 3, -10, -8);
addObstacle(3, 2.5, 3,  10,  8);
addObstacle(3, 2.5, 3, -10,  8);
addObstacle(3, 2.5, 3,  10, -8);
addObstacle(5, 1.6, 1.6, -16, 0);
addObstacle(5, 1.6, 1.6,  16, 0);
addObstacle(1.6, 1.4, 1.6,  -5, -3);
addObstacle(1.6, 1.4, 1.6,   5,  3);
addObstacle(2.4, 2.0, 2.4,   0,  0);

// Outer wall AABBs for collision
const wallAABBs = [
  { min: new THREE.Vector3(-HALF, 0, -HALF - 1), max: new THREE.Vector3( HALF, CONFIG.wallHeight, -HALF) }, // back
  { min: new THREE.Vector3(-HALF, 0,  HALF),     max: new THREE.Vector3( HALF, CONFIG.wallHeight,  HALF + 1) }, // front
  { min: new THREE.Vector3(-HALF - 1, 0, -HALF), max: new THREE.Vector3(-HALF, CONFIG.wallHeight,  HALF) }, // left
  { min: new THREE.Vector3( HALF, 0, -HALF),     max: new THREE.Vector3( HALF + 1, CONFIG.wallHeight,  HALF) }, // right
];

// Combined collidable AABBs for circle-vs-AABB collision
const collidables = [...obstacles.map(o => ({ min: o.min, max: o.max })), ...wallAABBs];

// =========================================================================
// PLAYER GUN MODEL (camera-attached)
// =========================================================================
const gunGroup = new THREE.Group();
camera.add(gunGroup);
scene.add(camera);

const gunMat = new THREE.MeshStandardMaterial({ color: 0x1a1f29, roughness: 0.4, metalness: 0.7 });
const gunAccentMat = new THREE.MeshStandardMaterial({
  color: 0x00e5ff, emissive: 0x00e5ff, emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.5,
});

const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.18, 0.55), gunMat);
gunBody.position.set(0.28, -0.22, -0.55);
gunGroup.add(gunBody);

const gunBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 12), gunMat);
gunBarrel.rotation.x = Math.PI / 2;
gunBarrel.position.set(0.28, -0.18, -0.85);
gunGroup.add(gunBarrel);

const gunAccent = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.3), gunAccentMat);
gunAccent.position.set(0.28, -0.135, -0.5);
gunGroup.add(gunAccent);

const gunGrip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.12), gunMat);
gunGrip.position.set(0.28, -0.36, -0.4);
gunGroup.add(gunGrip);

// Muzzle flash light (toggled briefly)
const muzzleLight = new THREE.PointLight(0xffc070, 0, 6, 2);
muzzleLight.position.set(0.28, -0.18, -1.1);
gunGroup.add(muzzleLight);

// =========================================================================
// ENEMY
// =========================================================================
const enemyGroup = new THREE.Group();
scene.add(enemyGroup);

const enemyBodyMat = new THREE.MeshStandardMaterial({
  color: 0x3a1822, roughness: 0.5, metalness: 0.4, emissive: 0x12060a, emissiveIntensity: 0.7,
});
const enemyAccentMat = new THREE.MeshStandardMaterial({
  color: 0xff3b5c, emissive: 0xff3b5c, emissiveIntensity: 1.6, roughness: 0.3, metalness: 0.4,
});
const enemyHeadMat = new THREE.MeshStandardMaterial({
  color: 0x161b22, roughness: 0.4, metalness: 0.65,
});

// Body
const enemyTorso = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.1, 0.5), enemyBodyMat);
enemyTorso.position.y = 0.95;
enemyTorso.castShadow = true;
enemyGroup.add(enemyTorso);

// Chest core
const enemyCore = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 16), enemyAccentMat);
enemyCore.position.set(0, 1.05, 0.27);
enemyGroup.add(enemyCore);

// Hips
const enemyHips = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.45), enemyBodyMat);
enemyHips.position.y = 0.35;
enemyHips.castShadow = true;
enemyGroup.add(enemyHips);

// Legs
function makeLeg(x) {
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.28), enemyBodyMat);
  leg.position.set(x, 0.15, 0);
  leg.castShadow = true;
  enemyGroup.add(leg);
  return leg;
}
const legL = makeLeg(-0.18);
const legR = makeLeg( 0.18);

// Shoulders
function makeArm(x) {
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.85, 0.25), enemyBodyMat);
  arm.position.set(x, 0.95, 0);
  arm.castShadow = true;
  enemyGroup.add(arm);
  return arm;
}
const armL = makeArm(-0.55);
const armR = makeArm( 0.55);

// Head
const enemyHead = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.45, 0.5), enemyHeadMat);
enemyHead.position.y = 1.75;
enemyHead.castShadow = true;
enemyGroup.add(enemyHead);

// Visor
const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.04), enemyAccentMat);
visor.position.set(0, 1.78, 0.26);
enemyGroup.add(visor);

// Enemy gun
const enemyGun = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.55), enemyHeadMat);
enemyGun.position.set(0.55, 0.95, 0.35);
enemyGun.castShadow = true;
enemyGroup.add(enemyGun);

const enemyMuzzleLight = new THREE.PointLight(0xff5070, 0, 6, 2);
enemyMuzzleLight.position.set(0.55, 0.95, 0.7);
enemyGroup.add(enemyMuzzleLight);

// =========================================================================
// EFFECTS: TRACERS
// =========================================================================
const tracerGeo = new THREE.BufferGeometry();
const tracers = []; // { line, life, total }

function spawnTracer(start, end, color = 0x00e5ff) {
  const points = [start.clone(), end.clone()];
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 1 });
  const line = new THREE.Line(geo, mat);
  scene.add(line);
  tracers.push({ line, life: CONFIG.tracerDuration, total: CONFIG.tracerDuration });
}

function updateTracers(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const t = tracers[i];
    t.life -= dt;
    if (t.life <= 0) {
      scene.remove(t.line);
      t.line.geometry.dispose();
      t.line.material.dispose();
      tracers.splice(i, 1);
    } else {
      t.line.material.opacity = t.life / t.total;
    }
  }
}

// Hit spark (small expanding sphere) for impacts
const sparks = [];
function spawnSpark(pos, color = 0xffaa55) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 8, 8),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 })
  );
  m.position.copy(pos);
  scene.add(m);
  sparks.push({ mesh: m, life: 0.25, total: 0.25 });
}
function updateSparks(dt) {
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    s.life -= dt;
    if (s.life <= 0) {
      scene.remove(s.mesh);
      s.mesh.geometry.dispose();
      s.mesh.material.dispose();
      sparks.splice(i, 1);
    } else {
      const t = 1 - s.life / s.total;
      s.mesh.scale.setScalar(1 + t * 4);
      s.mesh.material.opacity = 1 - t;
    }
  }
}

// =========================================================================
// GAME STATE
// =========================================================================
const state = {
  running: false,
  ended: false,
  player: {
    pos: new THREE.Vector3(0, 0, 21),
    yaw: 0, // camera default forward = -Z, so yaw=0 looks at enemy at z=-21
    hp: CONFIG.playerMaxHP,
    fireCD: 0,
    hits: 0,
    shots: 0,
  },
  enemy: {
    pos: new THREE.Vector3(0, 0, -21),
    yaw: 0,
    hp: CONFIG.enemyMaxHP,
    fireCD: 1.2, // gives the player a moment
    walkPhase: 0,
    moveDir: new THREE.Vector3(),
    strafeDir: 1,
    strafeTimer: 0,
  },
  keys: { up: false, down: false, left: false, right: false, fire: false },
};

function resetState() {
  state.running = false;
  state.ended = false;
  state.player.pos.set(0, 0, 21);
  state.player.yaw = 0;
  state.player.hp = CONFIG.playerMaxHP;
  state.player.fireCD = 0;
  state.player.hits = 0;
  state.player.shots = 0;

  state.enemy.pos.set(0, 0, -21);
  state.enemy.yaw = 0;
  state.enemy.hp = CONFIG.enemyMaxHP;
  state.enemy.fireCD = 1.2;
  state.enemy.walkPhase = 0;
  state.enemy.strafeDir = Math.random() < 0.5 ? -1 : 1;
  state.enemy.strafeTimer = 1.5 + Math.random() * 1.5;

  applyPlayerTransform();
  applyEnemyTransform();
  updateHUD();
}

function applyPlayerTransform() {
  camera.position.set(state.player.pos.x, CONFIG.playerEyeHeight, state.player.pos.z);
  camera.rotation.set(0, state.player.yaw, 0);
}

function applyEnemyTransform() {
  enemyGroup.position.set(state.enemy.pos.x, 0, state.enemy.pos.z);
  enemyGroup.rotation.y = state.enemy.yaw;
}

// =========================================================================
// COLLISION (circle vs AABB)
// =========================================================================
function resolveCollision(pos, radius) {
  for (const box of collidables) {
    const closestX = Math.max(box.min.x, Math.min(pos.x, box.max.x));
    const closestZ = Math.max(box.min.z, Math.min(pos.z, box.max.z));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist === 0) {
        // pos exactly on edge/inside; push along nearest axis
        const overlapX = Math.min(pos.x - box.min.x, box.max.x - pos.x);
        const overlapZ = Math.min(pos.z - box.min.z, box.max.z - pos.z);
        if (overlapX < overlapZ) {
          pos.x += (pos.x - (box.min.x + box.max.x) / 2 > 0 ? 1 : -1) * (overlapX + radius);
        } else {
          pos.z += (pos.z - (box.min.z + box.max.z) / 2 > 0 ? 1 : -1) * (overlapZ + radius);
        }
      } else {
        const push = (radius - dist);
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      }
    }
  }
  // Clamp to inner arena bounds
  const limit = HALF - radius - 0.1;
  pos.x = Math.max(-limit, Math.min(limit, pos.x));
  pos.z = Math.max(-limit, Math.min(limit, pos.z));
}

// =========================================================================
// LINE OF SIGHT (ray vs obstacle AABBs only)
// =========================================================================
const _losDir = new THREE.Vector3();
function hasLineOfSight(from, to) {
  _losDir.subVectors(to, from);
  const length = _losDir.length();
  _losDir.normalize();
  const ray = new THREE.Ray(from, _losDir);

  for (const o of obstacles) {
    const box = new THREE.Box3(o.min, o.max);
    const hit = ray.intersectBox(box, _tmpVec);
    if (hit) {
      const d = hit.distanceTo(from);
      if (d < length - 0.1) return false;
    }
  }
  return true;
}
const _tmpVec = new THREE.Vector3();

// =========================================================================
// SHOOTING
// =========================================================================
const _shotOrigin = new THREE.Vector3();
const _shotDir = new THREE.Vector3();
const _shotEnd = new THREE.Vector3();
const raycaster = new THREE.Raycaster();

function playerShoot() {
  if (state.player.fireCD > 0 || !state.running) return;
  state.player.fireCD = CONFIG.playerFireCooldown;
  state.player.shots++;

  // Recoil-ish gun kick
  gunGroup.position.z = 0.06;
  gunGroup.rotation.x = -0.08;

  // Muzzle effects
  flashMuzzle();
  muzzleLight.intensity = 2.4;

  // Cast from camera forward
  camera.getWorldPosition(_shotOrigin);
  camera.getWorldDirection(_shotDir);

  raycaster.set(_shotOrigin, _shotDir);
  raycaster.far = CONFIG.playerRange;

  const candidates = [enemyGroup, ...obstacles.map(o => o.mesh), ...wallMeshes, floor];
  const hits = raycaster.intersectObjects(candidates, true);
  let endPoint = _shotOrigin.clone().addScaledVector(_shotDir, CONFIG.playerRange);
  let hitEnemy = false;
  let hitPos = null;

  if (hits.length > 0) {
    const first = hits[0];
    endPoint = first.point.clone();
    hitPos = first.point.clone();
    // Determine if it's part of the enemy
    let obj = first.object;
    while (obj) {
      if (obj === enemyGroup) { hitEnemy = true; break; }
      obj = obj.parent;
    }
  }

  // Tracer originates from gun barrel tip in world space
  const barrelTip = new THREE.Vector3(0.28, -0.18, -1.05);
  barrelTip.applyMatrix4(camera.matrixWorld);
  spawnTracer(barrelTip, endPoint, 0x6ef0ff);

  if (hitEnemy) {
    state.player.hits++;
    damageEnemy(CONFIG.playerDamage);
    spawnSpark(hitPos, 0xff8da0);
    showHitMarker();
  } else if (hitPos) {
    spawnSpark(hitPos, 0xffaa55);
  }

  updateHUD();
}

function enemyShoot() {
  if (!state.running) return;

  // Aim point = player camera position with slight spread depending on distance
  const enemyMuzzle = new THREE.Vector3();
  enemyGun.getWorldPosition(enemyMuzzle);

  const target = camera.position.clone();
  const dist = enemyMuzzle.distanceTo(target);
  const spread = CONFIG.enemyAimSpread * (1 + dist / 30);

  // Apply random spread
  target.x += (Math.random() - 0.5) * spread * dist;
  target.y += (Math.random() - 0.5) * spread * dist * 0.5;
  target.z += (Math.random() - 0.5) * spread * dist;

  const dir = target.clone().sub(enemyMuzzle).normalize();

  raycaster.set(enemyMuzzle, dir);
  raycaster.far = 90;

  const candidates = [...obstacles.map(o => o.mesh), ...wallMeshes];
  const hits = raycaster.intersectObjects(candidates, true);

  let endPoint = enemyMuzzle.clone().addScaledVector(dir, 90);
  let hitObstacle = false;

  if (hits.length > 0) {
    endPoint = hits[0].point.clone();
    hitObstacle = true;
  }

  // Determine player hit: closest approach of ray to player position (within radius)
  const toPlayer = camera.position.clone().sub(enemyMuzzle);
  const along = toPlayer.dot(dir);
  let hitPlayer = false;
  if (along > 0) {
    const closest = enemyMuzzle.clone().addScaledVector(dir, along);
    const playerCenter = new THREE.Vector3(state.player.pos.x, CONFIG.playerEyeHeight - 0.4, state.player.pos.z);
    const missDist = closest.distanceTo(playerCenter);
    if (missDist < 0.55 && (!hitObstacle || along < endPoint.distanceTo(enemyMuzzle))) {
      hitPlayer = true;
      endPoint = closest;
    }
  }

  spawnTracer(enemyMuzzle, endPoint, 0xff8da0);
  enemyMuzzleLight.intensity = 2.4;

  if (hitPlayer) {
    damagePlayer(CONFIG.enemyDamage);
    flashDamage();
  } else {
    spawnSpark(endPoint, 0xff8060);
  }
}

// =========================================================================
// DAMAGE
// =========================================================================
function damagePlayer(amount) {
  state.player.hp = Math.max(0, state.player.hp - amount);
  updateHUD();
  if (state.player.hp <= 0) endGame(false);
}

function damageEnemy(amount) {
  state.enemy.hp = Math.max(0, state.enemy.hp - amount);
  updateHUD();
  if (state.enemy.hp <= 0) endGame(true);
}

// =========================================================================
// HUD
// =========================================================================
const els = {
  hud: document.getElementById('hud'),
  playerBar: document.getElementById('player-health-bar'),
  playerHpText: document.getElementById('player-health-text'),
  enemyBar: document.getElementById('enemy-health-bar'),
  enemyHpText: document.getElementById('enemy-health-text'),
  hitCount: document.getElementById('hit-count'),
  shotCount: document.getElementById('shot-count'),
  damageOverlay: document.getElementById('damage-overlay'),
  hitMarker: document.getElementById('hit-marker'),
  muzzleFlash: document.getElementById('muzzle-flash'),
  startScreen: document.getElementById('start-screen'),
  endScreen: document.getElementById('end-screen'),
  endTitle: document.getElementById('end-title'),
  endSubtitle: document.getElementById('end-subtitle'),
  endHits: document.getElementById('end-hits'),
  endShots: document.getElementById('end-shots'),
  endAcc: document.getElementById('end-accuracy'),
  startBtn: document.getElementById('start-btn'),
  restartBtn: document.getElementById('restart-btn'),
};

function updateHUD() {
  const pPct = (state.player.hp / CONFIG.playerMaxHP) * 100;
  const ePct = (state.enemy.hp / CONFIG.enemyMaxHP) * 100;
  els.playerBar.style.width = pPct + '%';
  els.enemyBar.style.width = ePct + '%';
  els.playerHpText.textContent = Math.round(state.player.hp);
  els.enemyHpText.textContent = Math.round(state.enemy.hp);

  els.playerBar.classList.toggle('low', pPct < 50 && pPct >= 25);
  els.playerBar.classList.toggle('crit', pPct < 25);

  els.hitCount.textContent = state.player.hits;
  els.shotCount.textContent = state.player.shots;
}

let damageTimeout, hitMarkerTimeout, muzzleTimeout;
function flashDamage() {
  els.damageOverlay.classList.add('flash');
  clearTimeout(damageTimeout);
  damageTimeout = setTimeout(() => els.damageOverlay.classList.remove('flash'), 240);
}
function showHitMarker() {
  els.hitMarker.classList.add('show');
  clearTimeout(hitMarkerTimeout);
  hitMarkerTimeout = setTimeout(() => els.hitMarker.classList.remove('show'), 160);
}
function flashMuzzle() {
  els.muzzleFlash.classList.add('flash');
  clearTimeout(muzzleTimeout);
  muzzleTimeout = setTimeout(() => els.muzzleFlash.classList.remove('flash'), 60);
}

// =========================================================================
// INPUT
// =========================================================================
window.addEventListener('keydown', (e) => {
  switch (e.code) {
    case 'ArrowUp':    state.keys.up = true; e.preventDefault(); break;
    case 'ArrowDown':  state.keys.down = true; e.preventDefault(); break;
    case 'ArrowLeft':  state.keys.left = true; e.preventDefault(); break;
    case 'ArrowRight': state.keys.right = true; e.preventDefault(); break;
    case 'Space':      state.keys.fire = true; e.preventDefault(); break;
  }
});
window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'ArrowUp':    state.keys.up = false; break;
    case 'ArrowDown':  state.keys.down = false; break;
    case 'ArrowLeft':  state.keys.left = false; break;
    case 'ArrowRight': state.keys.right = false; break;
    case 'Space':      state.keys.fire = false; break;
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// =========================================================================
// PLAYER UPDATE
// =========================================================================
function updatePlayer(dt) {
  const k = state.keys;

  // Rotation
  if (k.left)  state.player.yaw += CONFIG.playerTurnSpeed * dt;
  if (k.right) state.player.yaw -= CONFIG.playerTurnSpeed * dt;

  // Movement
  let move = 0;
  if (k.up) move += 1;
  if (k.down) move -= 1;

  if (move !== 0) {
    const speed = CONFIG.playerSpeed * dt * move;
    // Camera looks down -Z, so forward in world space:
    const forward = new THREE.Vector3(-Math.sin(state.player.yaw), 0, -Math.cos(state.player.yaw));
    state.player.pos.x += forward.x * speed;
    state.player.pos.z += forward.z * speed;
    resolveCollision(state.player.pos, CONFIG.playerRadius);
  }

  // Fire
  state.player.fireCD = Math.max(0, state.player.fireCD - dt);
  if (k.fire) playerShoot();

  // Gun recoil ease back
  gunGroup.position.z += (0 - gunGroup.position.z) * Math.min(1, dt * 12);
  gunGroup.rotation.x += (0 - gunGroup.rotation.x) * Math.min(1, dt * 12);
  muzzleLight.intensity *= Math.max(0, 1 - dt * 14);

  applyPlayerTransform();
}

// =========================================================================
// ENEMY AI
// =========================================================================
const _toPlayer = new THREE.Vector3();
const _enemyEye = new THREE.Vector3();
const _playerEye = new THREE.Vector3();

function updateEnemy(dt) {
  const e = state.enemy;

  _enemyEye.set(e.pos.x, CONFIG.enemyEyeHeight, e.pos.z);
  _playerEye.set(state.player.pos.x, CONFIG.playerEyeHeight, state.player.pos.z);
  _toPlayer.subVectors(_playerEye, _enemyEye);
  const dist = _toPlayer.length();

  // Face the player
  const desiredYaw = Math.atan2(_toPlayer.x, _toPlayer.z);
  let yawDiff = desiredYaw - e.yaw;
  while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
  while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
  e.yaw += yawDiff * Math.min(1, dt * 4);

  const los = hasLineOfSight(_enemyEye, _playerEye);

  // Movement
  e.strafeTimer -= dt;
  if (e.strafeTimer <= 0) {
    e.strafeDir = Math.random() < 0.5 ? -1 : 1;
    e.strafeTimer = 1.2 + Math.random() * 1.6;
  }

  let moveX = 0, moveZ = 0;
  if (dist < CONFIG.enemyDetectRange) {
    const forward = new THREE.Vector3(_toPlayer.x, 0, _toPlayer.z).normalize();
    const right = new THREE.Vector3(forward.z, 0, -forward.x);

    if (!los) {
      // Move toward player to regain LOS
      moveX = forward.x;
      moveZ = forward.z;
    } else if (dist > CONFIG.enemyDesiredDist + CONFIG.enemyDistTolerance) {
      moveX = forward.x;
      moveZ = forward.z;
    } else if (dist < CONFIG.enemyDesiredDist - CONFIG.enemyDistTolerance) {
      moveX = -forward.x;
      moveZ = -forward.z;
    }
    // Add strafing
    moveX += right.x * 0.7 * e.strafeDir;
    moveZ += right.z * 0.7 * e.strafeDir;
  }

  const moveLen = Math.hypot(moveX, moveZ);
  if (moveLen > 0.001) {
    const inv = 1 / moveLen;
    moveX *= inv; moveZ *= inv;
    e.pos.x += moveX * CONFIG.enemySpeed * dt;
    e.pos.z += moveZ * CONFIG.enemySpeed * dt;
    resolveCollision(e.pos, CONFIG.enemyRadius);

    // Walk bob
    e.walkPhase += dt * 7;
    const bob = Math.sin(e.walkPhase) * 0.06;
    legL.rotation.x =  Math.sin(e.walkPhase) * 0.7;
    legR.rotation.x = -Math.sin(e.walkPhase) * 0.7;
    armL.rotation.x = -Math.sin(e.walkPhase) * 0.4;
    enemyGroup.position.y = bob;
  } else {
    legL.rotation.x *= Math.max(0, 1 - dt * 8);
    legR.rotation.x *= Math.max(0, 1 - dt * 8);
    armL.rotation.x *= Math.max(0, 1 - dt * 8);
    enemyGroup.position.y *= Math.max(0, 1 - dt * 8);
  }

  // Shooting
  e.fireCD -= dt;
  if (e.fireCD <= 0 && los && dist < CONFIG.enemyDetectRange) {
    enemyShoot();
    e.fireCD = CONFIG.enemyFireCooldown * (0.85 + Math.random() * 0.3);
  }

  enemyMuzzleLight.intensity *= Math.max(0, 1 - dt * 14);

  applyEnemyTransform();
}

// =========================================================================
// GAME FLOW
// =========================================================================
function startGame() {
  resetState();
  els.startScreen.classList.add('hidden');
  els.endScreen.classList.add('hidden');
  els.endScreen.classList.remove('defeat');
  els.hud.classList.remove('hidden');
  // Brief grace so the same Space keydown that started the game doesn't immediately shoot.
  state.player.fireCD = 0.4;
  state.running = true;
}

function endGame(victory) {
  if (state.ended) return;
  state.ended = true;
  state.running = false;

  els.endTitle.textContent = victory ? 'VICTORY' : 'DEFEAT';
  els.endSubtitle.textContent = victory
    ? 'You eliminated the opponent.'
    : 'The opponent took you down.';
  els.endScreen.classList.toggle('defeat', !victory);

  els.endHits.textContent = state.player.hits;
  els.endShots.textContent = state.player.shots;
  const acc = state.player.shots > 0 ? Math.round((state.player.hits / state.player.shots) * 100) : 0;
  els.endAcc.textContent = acc + '%';

  setTimeout(() => {
    els.hud.classList.add('hidden');
    els.endScreen.classList.remove('hidden');
  }, 700);
}

els.startBtn.addEventListener('click', startGame);
els.restartBtn.addEventListener('click', startGame);

// Allow Enter / Space on title screen to start
window.addEventListener('keydown', (e) => {
  if ((e.code === 'Enter' || e.code === 'Space') && !state.running) {
    if (!els.startScreen.classList.contains('hidden')) {
      e.preventDefault();
      startGame();
    } else if (!els.endScreen.classList.contains('hidden')) {
      e.preventDefault();
      startGame();
    }
  }
});

// =========================================================================
// MAIN LOOP
// =========================================================================
const clock = new THREE.Clock();
function loop() {
  const dt = Math.min(0.05, clock.getDelta()); // clamp to avoid huge jumps
  if (state.running) {
    updatePlayer(dt);
    updateEnemy(dt);
  }
  updateTracers(dt);
  updateSparks(dt);

  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}

resetState();
loop();
