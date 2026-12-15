// Endless level generator.
//
// There is only ONE level in memory. Both players run through the same data,
// so their courses are always exact copies: each half of the screen is just a
// camera following one player through it. New sections are added on the right
// whenever the leading player gets near the end, so the level never runs out.
//
// The level is stitched together from hand-designed sections (a gap, some
// spikes, a moving platform...). Each section is built so it can always be
// cleared with a normal jump, and the sections get harder the further you go.

const T_EMPTY = 0;
const T_GROUND = 1;
const T_SPIKE = 2;
const T_SHOOTER = 3; // a solid block that fires spikes diagonally

// The four diagonal directions a shooter fires in
const SHOOTER_DIRS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
// a fair coin toss for each turn of a gear laser (well mixed, so it really is 50/50): 0..1
const coin = (k, id) => { let h = Math.imul(k ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(id + 0x632be5ab, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; return (h >>> 0) / 4294967296; };
// a gear laser's aims, all pointing down: each angle below flat to the right, and mirrored to the left (y points down)
const GEAR_DIRS = GEAR_LASER.below.map((d) => (d * Math.PI) / 180).flatMap((b) => [b, Math.PI - b]);

const MIN_GROUND_ROW = 8;  // highest the ground surface can go
const MAX_GROUND_ROW = 12; // lowest the ground surface can go

// Small random number generator that gives the same numbers for the same seed,
// so a level can be recreated exactly.
function makeRng(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// How tall a bush is in each of its columns: tops[x] = the first leafy row from the top
// (or null if that column is empty). Shared by drawing and hiding, so what you see is what hides you.
function bushShape(w, h, seed) {
  const bumps = 3 + Math.round(w / 6);
  const ph = seed * 1.7;
  return (x, y) => {
    const nx = (x + 0.5 - w / 2) / (w / 2), ny = (h - (y + 0.5)) / h; // nx -1..1, ny 0 (ground)..1 (top)
    if (ny < 0 || Math.abs(nx) > 1.05) return false;
    const a = Math.atan2(ny, nx);
    const lumpy = 1 + 0.09 * Math.sin(a * bumps + ph) + 0.05 * Math.sin(a * bumps * 2.3 + ph * 2);
    return Math.sqrt(nx * nx + ny * ny) <= lumpy && !(ny < 0.12 && Math.abs(nx) > 0.92);
  };
}

function bushTops(w, h, seed) {
  const inside = bushShape(w, h, seed);
  const tops = [];
  for (let x = 0; x < w; x++) {
    let top = null;
    for (let y = 0; y < h && top === null; y++) if (inside(x, y)) top = y;
    tops.push(top);
  }
  return tops;
}

// Where you stand on a river log (null: it's under water, or too far under to hold you)
function logTop(p) {
  return p.hidden || p.sinkY > 3 ? null : p.y + p.sinkY;
}

class Level {
  constructor(seed, startBiome = "prairie", options = {}) {
    this.rng = makeRng(seed);
    this.solo = options.solo === true; // 1 player: only orbs that help you on your own
    this.wild = options.wild === true; // Wild mode: dangers from the start, faster obstacles, more big traps
    this.easy = options.easy === true; // Easy mode: none of the special dangers (see EASY)
    this.baseAt = this.wild ? 0 : THREATS.baseAt;       // where the dangers start (meters)
    this.specialAt = this.wild ? 0 : THREATS.specialAt; // ...and the worse ones
    this.pace = this.wild ? WILD.speedUp : 1;           // obstacles' timing (smaller = faster)
    this.biome = startBiome;  // the biome new columns are built in
    this.colBiome = [];       // colBiome[x] = which biome each column is in
    this.ice = [];            // ice[x] = true where the ground's surface is slippery ice
    this.signs = [];          // wooden signs where a new biome starts
    this.sleepShrooms = [];   // giant sleep mushrooms (the way into the enchanted forest): { id, x (its foot), gy, seed, forest }
    this.leg = options.leg === true; // (a ruins biome portal's short stretch of a biome)
    this.realmEnd = options.realmEnd; // (an enchanted forest you're sent to: where it ends, pixels)
    this.sleepShroomsOn = options.sleepShrooms !== false; // (the enchanted forest turned off in the biome picker: no sleep mushrooms)
    this.realmExit = undefined;       // ...and where its calm ground at the end starts, once it's built (the fireflies come there)
    this.ruinsOn = options.ruins !== false; // (the arcane ruins turned off in the biome picker: no ruins portal)
    this.campOn = options.camp !== false;   // (the military camp turned off: no helicopter)
    this.heliSpots = [];      // where the military camp's helicopter comes (one per race): { x, used }
    this.ruinsGates = [];     // the ruins portal on the main course (one per race): { id, x, gy, state: off | on | broken, presses, openedAt, realm, burstAt, brokenAt }
    this.fireRows = [];       // ruins: rows of fire turrets (in place of spikes): { id, x0, n, gy, speed, kind, phase, second }
    this.laserSwords = [];    // ruins: laser swords { id, x (the pivot), gy, period, phase }
    this.runeTiles = [];      // ruins: rune tiles { id, x (its left edge), gy, kind, state: idle | armed | spent, t }
    this.laserGates = [];     // ruins: laser gates { id, x0, x1 (the emitters), gy, rhythm, phase, sway, swayPhase }
    this.mortars = [];        // ruins: lightning mortars { id, x, gy, phase, x0, x1 (it only fires while the leader's between these) }
    this.storms = [];         // ruins: storm engines { id, x, gy, period, phase }
    this.biomeGates = [];     // ruins: portals to a short stretch of another biome { x, gy, biome, forced }
    this.gearLasers = [];     // ruins: gear lasers { id, x (the post's middle), gy, cy (the gear's middle), fast, phase }
    this.stones = [];         // ruins, the last seconds: stones falling { x, t (seconds since its shadow appeared), w, hit }
    this.exitPortal = null;   // ruins: the way out at its far end { x, y (its middle) }
    this.icicles = [];        // icicles hanging under snowy ledges
    this.snowballSpots = [];  // where snowballs start rolling from
    this.bearSpots = [];      // twice per snow biome: when the leader gets here, a bear charges in
    this.jaguarSpots = [];    // once or twice per jungle biome: when the leader gets here, a jaguar's eyes appear
    this.missileSpots = [];   // in the prairie: when the leader gets here, a missile comes
    this.quick = [];          // quick[x] = true where the ground's surface is quicksand
    this.spikeKind = [];      // jungle: spikeKind[x] = "thorn" (a thorn bush) or a bamboo stake's height in pixels
    this.tumbleSpots = [];    // where tumbleweeds start rolling from
    this.cols = [];      // cols[x][row] = tile type
    this.platforms = []; // { kind: "static" | "move" | "fall", x, y, w }
    this.portals = [];   // entrances, each with the exit it leads to
    this.exits = [];     // where portals come out (drawn only)
    this.orbs = [];      // swap orbs
    this.maces = [];     // spiked balls swinging on chains
    this.shooters = [];  // blocks that fire spikes diagonally
    this.saws = [];      // spinning saw blades: sliding along a slot in the ground, or up and down a rail
    this.traps = [];     // bear traps in the prairie grass: { id, x (middle), size, bush }
    this.bushes = [];    // bushes you can hide in: { x0, w, h, gy, seed, berries, tops, torn }
    this.craters = [];    // where a nuke landed (the camp's red button): { x, gy, t } (a small glowing crater, fallout drifting down)
    this.nukeButton = null; // the camp's red button (in the middle of a camp you're taken to): { x, gy, state: ready | pressed, t }
    this.towers = [];     // the military camp's towers { id, x (left leg), w, gy, h, front, kind, threat, ... }
    this.covers = [];     // ...and cover from their searchlights { x, w, gy, kind }
    this.lastTower = null;
    this.wires = [];      // the military camp's tripwires { id, x (left stake), gy }
    this.lastWire = -99;
    this.mines = [];      // the military camp's landmines { id, x (its middle), gy }
    this.lastMine = -99;
    this.crates = [];     // the military camp: crates to smash open for bullets (gas cans alone) { id, x, gy, kind: shared | first | gas, bullets, taken }
    this.lastCrate = -99;
    this.scatterFrom = 0; // traps, bushes and sinkholes have been sprinkled over the course up to here
    this.sinkholes = [];  // desert sinkholes: { id, x (middle), col, size, gy, state: idle | open, openedAt }
    this.pending = [];    // sinkholes and thin ice a section wants: put in once the ground round them is built and checked
    this.ponds = [];      // snow: thin ice over water: { id, x0, x1 (pixels), gy, state: ice | water, frozen: players stuck in it }
    this.trees = [];      // forest: alive trees { id, x (its trunk), gy, seed, state: idle | crack | strike, t, cool, used (its first attack, the grab, is done), sx (where it strikes), grab, w, victim }
    this.lobbers = [];    // forest: Mushroom Lobbers { id, x (its middle), gy (the ground under it), dir (the way it leans), t (time to its next lob), squash (time since it last lobbed), seed }
    this.lobShots = [];   // ...and the little mushrooms they've lobbed, in the air { x, y, vx, vy, kind }
    this.bouncies = [];   // forest: bouncy mushrooms over gaps { id, x0 (its cap's middle), y (the cap's top), amp, period, phase (swaying), rotten, seed, bouncedAt }
    this.sporeShrooms = []; // forest: big spore mushrooms { id, x (its foot), gy, kind, seed, lean (-1 left, 1 right), born (grown from Leave's seed: when) }
    this.leaveTrees = []; // forest: Leave, the walking tree { id, x (its trunk), x1 (where its forest ends), gy, awake, state: idle | roots | leaves | seeds, t, next (to its next attack), front (runners past it), roots, spikes, grab, ... }
    this.leafShots = [];  // ...the leaves it's flung { x, y, sx, sy (where it left the branch), gx (where the bunch gathers), off (how high over the ground), vx, delay, t, dist }
    this.leaveSeeds = []; // ...and its seeds, in the air or lying on the ground { x, y, x0, y0, tx, gy, kind, t }
    this.flytraps = [];   // jungle: giant flytraps { id, x (middle), gy, big, state: open | windup | chew | chewNothing | opening, t, victim }
    this.fires = [];      // desert: ground set alight by a firehawk's stick { x (middle), gy, t }
    this.turrets = [];    // jungle: ancient turrets buried in the ground { id, x (middle), gy, dir (-1 shoots left, 1 right), wait, state, t, h (how far up) }
    this.palms = [];      // jungle: palm trees { id, x (trunk's foot), gy, h, kind, cx, cy (its crown), nuts: [[dx, dy]] (from the crown), drop: [dx, dy] (the one that falls) or null }
    this.lastPalm = 0;
    this.rivers = [];     // jungle: { id, x0, x1 (pixels), gy (the banks' top), wy (the water's surface) }; its logs are platforms
    this.time = 0;
    this.groundRow = MAX_GROUND_ROW;
    this.lastOrbCol = 0;
    this.nextId = 1;
    this.biomes = options.biomes !== false; // off: the whole course stays in the starting biome
    this.biomeList = options.biomeList || BIOMES; // the biomes it can change to
    this.biomeEnd = this.biomes ? this.rand(BIOME_LENGTH[0], BIOME_LENGTH[1]) : Infinity;
    this.biomeStart = 0;
    this.pondTarget = this.rand(THIN_ICE.perBiome[0], THIN_ICE.perBiome[1]); // thin ice patches this snow biome gets (at least)
    // With biomes off it's all prairie: every MISSILE.stretch meters counts as one "biome" for the missiles
    this.stretchEnd = this.biomes ? Infinity : MISSILE.stretch;
    this.addBiomeEvents(this.biomes ? this.biomeEnd : MISSILE.stretch);
    this.flat(30); // calm start
  }

  // ---- Reading the level ----

  tile(col, row) {
    if (col < 0) return T_GROUND; // invisible wall behind the start line
    if (row < 0 || row >= ROWS || col >= this.cols.length) return T_EMPTY;
    return this.cols[col][row];
  }

  isSolid(col, row) {
    const t = this.tile(col, row);
    return t === T_GROUND || t === T_SHOOTER;
  }

  // Make sure the level is generated at least up to this x position.
  ensure(x) {
    while (this.cols.length * TILE < x) this.addSection();
  }

  // Move the moving platforms. `time` is seconds since the race started.
  update(time) {
    this.time = time;
    for (const p of this.platforms) {
      if (p.kind === "log") { this.moveLog(p, time); continue; }
      if (p.kind !== "move") continue;
      const t = 0.5 - 0.5 * Math.cos(2 * Math.PI * (time / p.period + p.phase));
      const newX = p.x0 + (p.x1 - p.x0) * t;
      p.dx = newX - p.x;
      p.x = newX;
    }
    // the forest's floating shooters, and the platform on top of each that carries you along
    for (const s of this.shooters) {
      if (!s.float) continue;
      s.x = this.shooterX(s, time);
      const p = s.float.top, newX = s.x - TILE / 2;
      p.dx = newX - p.x;
      p.x = newX;
    }
  }

  // Where a bouncy mushroom's cap is (its middle) at time t: some sway left and right
  bouncyX(m, t) {
    return m.x0 + (m.amp ? m.amp * Math.sin(2 * Math.PI * (t / m.period + m.phase)) : 0);
  }

  // Where a shooter is at time t: most stay put, but in the forest they float left and right
  shooterX(s, t) {
    return s.float ? s.x0 + s.float.amp * Math.sin(2 * Math.PI * (t / s.float.period + s.float.phase)) : s.x;
  }

  // A log on a river: worked out from the clock (like the moving platforms), so both players see the
  // same one. u = how far it has drifted since it bobbed up at the far bank.
  moveLog(p, time) {
    const r = p.river;
    const u = (((time * r.speed + p.k * r.spacing + r.phase) % r.loop) + r.loop) % r.loop;
    const travel = r.x1 - r.x0 - p.w, riseU = r.speed * RIVER.rise, sinkU = r.speed * RIVER.sink;
    let x, sink = 0;
    p.hidden = false;
    if (u < travel) {
      x = r.x1 - p.w - u;
      if (u < riseU) sink = 5 * (1 - u / riseU); // still bobbing up
    } else if (u < travel + sinkU) {
      x = r.x0;                                   // bumped into the near bank: going under
      sink = 6 * (u - travel) / sinkU;
    } else {
      x = r.x1 - p.w;                             // under water, on its way back round
      p.hidden = true;
    }
    p.dx = p.hidden || Math.abs(x - p.x) > 8 ? 0 : x - p.x;
    p.x = x;
    p.sinkY = sink;
  }

  riverAt(x) {
    return this.rivers.find((r) => x >= r.x0 && x < r.x1) || null;
  }

  // Where a saw blade's center is at a given time. It glides from (x0, y0) to (x1, y1)
  // and back, slowing down at each end. Worked out from the clock like the maces.
  sawPos(s, time) {
    if (s.loose) return { x: s.loose.x, y: s.loose.y }; // (a forest saw that broke loose: it moves itself)
    if (s.gone) return { x: -1e6, y: -1e6 };
    const t = 0.5 - 0.5 * Math.cos(2 * Math.PI * (time / s.period + s.phase));
    return { x: s.x0 + (s.x1 - s.x0) * t, y: s.y0 + (s.y1 - s.y0) * t };
  }

  // Where a mace's chain links and ball are at a given time. Used both for
  // drawing and for hitting players, so what you see is exactly what hurts.
  //
  // It swings like a pendulum (fast at the bottom, slowing at each end). Each
  // link further down the chain lags slightly behind the one above it, so the
  // chain bends like a whip instead of swinging as a stiff stick.
  macePoints(m, time) {
    if (m.loose) { // (a forest mace whose vine snapped: the ball moves itself, and a stub of vine still swings)
      const rest = this.macePoints({ ...m, loose: null, length: m.length * 0.45 }, time);
      return { links: rest.links, ball: { x: m.loose.x, y: m.loose.y }, spin: m.loose.spin, speed: 0, stub: true };
    }
    const links = [];
    const steps = Math.max(4, Math.round(m.length / 5));
    const seg = m.length / steps;
    const phase = 2 * Math.PI * (time / m.period + m.phase);
    let x = m.x;
    let y = m.y;
    let angle = 0;
    for (let i = 1; i <= steps; i++) {
      const lag = (i / steps) * 0.55;
      angle = m.amplitude * Math.sin(phase - lag) + 0.05 * Math.sin(2 * (phase - lag)); // small wobble
      x += Math.sin(angle) * seg;
      y += Math.cos(angle) * seg;
      links.push({ x, y });
    }
    // Spin follows the swing (like it's rolling through the air) plus a steady twirl
    const spin = angle * 2.5 + time * m.spin;
    return { links, ball: { x, y }, spin, speed: Math.abs(Math.cos(phase)) };
  }

  // Top of the ground at an x position, or null over a pit. Lightning bolts run along this.
  // (Searched from the bottom up, so a ledge in the sky doesn't count as the ground.)
  groundTop(x) {
    const col = this.cols[Math.floor(x / TILE)];
    if (!col || col[ROWS - 1] !== T_GROUND) return null;
    let row = ROWS - 1;
    while (row > 0 && col[row - 1] === T_GROUND) row--;
    return row * TILE;
  }

  // Which biome a column is in
  biomeAt(col) {
    return this.colBiome[clamp(col, 0, this.colBiome.length - 1)] || this.biome;
  }

  // The closest place at or before x (looking back up to `range` pixels) where a runner can
  // safely come back after dying: firm, flat ground two tiles wide, with nothing dangerous
  // nearby (spikes, quicksand, pits, maces, shooter spikes or icicles about to drop).
  safeSpotBefore(x, range = 480) {
    return this.findSafeSpot(x, -1, range);
  }

  // The same, but looking forward (used to drop someone past a pit or in front of a player)
  safeSpotAfter(x, range = 480) {
    return this.findSafeSpot(x, 1, range);
  }

  findSafeSpot(x, dir, range) {
    const safeCol = (c) => {
      const col = this.cols[c];
      const g = this.groundTop(c * TILE);
      if (!col || g === null || this.isQuick(c)) return false;
      const row = g / TILE;
      for (let r = Math.max(0, row - 2); r < row; r++) if (col[r] !== T_EMPTY) return false; // room to stand (no spikes, no ledge)
      return true;
    };
    for (let c = Math.floor(x / TILE) + (dir > 0 ? 1 : 0); dir < 0 ? c * TILE > x - range && c > 0 : c * TILE < x + range && c < this.cols.length - 2; c += dir) {
      if (!safeCol(c) || !safeCol(c + 1) || !safeCol(c - 1)) continue;
      const g = this.groundTop(c * TILE);
      if (this.groundTop((c + 1) * TILE) !== g) continue;
      const px = c * TILE + 1;
      if (this.threatened(px, g - HITBOX_H)) continue;
      return { x: px, y: g - HITBOX_H };
    }
    return null;
  }

  // How big a trap or sinkhole at column c is: small, medium or (past baseAt) large.
  // Wild mode makes the large ones more likely.
  bigSize(c) {
    if (c < this.baseAt) return this.rand(0, 1);
    return this.wild ? Number(this.pickWeighted(WILD.bigOdds)) : this.rand(0, 2);
  }

  // A bear trap with its middle at column `col` (large ones only after 400 m)
  addTrap(col, bush) {
    const size = this.bigSize(this.col);
    this.traps.push({ id: this.nextId++, x: Math.round(col * TILE) + 0.5, size, bush });
  }

  // Could a hazard get someone standing still at (x, y)? A mace swinging through,
  // a shooter's spikes, or icicles that would drop on them.
  threatened(x, y, ignoreTraps = false) {
    if (this.maces.some((m) => Math.abs(m.x - (x + HITBOX_W / 2)) < this.maceReach(m) + HITBOX_W / 2)) return true;
    if (this.maces.some((m) => m.loose && !m.gone && Math.abs(m.loose.x - (x + HITBOX_W / 2)) < MACE_RADIUS + HITBOX_W + 4)) return true; // (one lying on the ground)
    if (this.saws.some((s) => x + HITBOX_W > Math.min(s.x0, s.x1) - s.r - 10 && x < Math.max(s.x0, s.x1) + s.r + 10)) return true;
    if (!ignoreTraps && this.traps.some((t) => Math.abs(t.x - (x + HITBOX_W / 2)) < TRAP.sizes[t.size] + HITBOX_W)) return true;
    if (this.wires && this.wires.some((w) => x + HITBOX_W > w.x - 6 && x < w.x + TRIPWIRE.width + 6)) return true; // (the camp's tripwires)
    if (this.mines && this.mines.some((m) => Math.abs(m.x - (x + HITBOX_W / 2)) < MINES.blast + HITBOX_W)) return true; // (the camp's landmines)
    if (!ignoreTraps && this.ponds.some((p) => x + HITBOX_W > p.x0 - 2 && x < p.x1 + 2)) return true;
    if (!ignoreTraps && this.flytraps.some((f) => Math.abs(f.x - (x + HITBOX_W / 2)) < this.flytrapReach(f) + HITBOX_W / 2 + 2)) return true;
    if (!ignoreTraps && this.sinkholes.some((s) => Math.abs(s.x - (x + HITBOX_W / 2)) < (s.size === 2 ? (SINK.gap + 1) * TILE : Math.max(SINK.catch[s.size], SINK.funnel[s.size][0])) + HITBOX_W)) return true;
    if (this.shooters.some((s) => s.float ? this.floatThreat(s, x, y) : Math.abs(s.x - x) < SHOOTER.range && this.shooterHits(s, x, y))) return true;
    if (this.turrets.some((t) => this.inTurretZone(t, x + HITBOX_W / 2))) return true;
    if (this.trees.some((t) => Math.abs(t.x - (x + HITBOX_W / 2)) < ALIVE_TREE.grabReach + HITBOX_W + 8)) return true; // (no coming back where an alive tree strikes)
    if (this.leaveTrees.some((L) => L.awake && x + HITBOX_W > L.x + LEAVE.body[0] - 8 && x < L.x + LEAVE.body[1] + LEAVE.clear)) return true; // (not right by Leave, the walking tree...)
    if (this.leaveTrees.some((L) => L.spikes.some((sp) => Math.abs(sp.x - (x + HITBOX_W / 2)) < LEAVE.spikeReach + HITBOX_W + 4))) return true; // (...nor where its roots strike)
    if (this.onFire(x + HITBOX_W / 2, HITBOX_W / 2 + 4)) return true;
    if (this.fireRows.some((r) => x + HITBOX_W > r.x0 - 4 && x < r.x0 + r.n * TILE + 4)) return true; // (no waiting on a fire row)
    if (this.laserGates.some((g) => x + HITBOX_W > g.x0 - 4 && x < g.x1 + 4)) return true; // (not under a laser gate)
    if (this.laserSwords.some((sw) => Math.abs(sw.x - (x + HITBOX_W / 2)) < this.swordReach() + HITBOX_W)) return true; // (anywhere its blade sweeps)
    if (this.runeTiles.some((rt) => rt.state !== "spent" && Math.abs(rt.x + TILE / 2 - (x + HITBOX_W / 2)) < RUNE_TILE.near + 8)) return true; // (not on or by a rune tile that hasn't gone off)
    if (this.storms.some((s) => Math.abs(x + HITBOX_W / 2 - s.x) < STORM.blast + 16)) return true; // (no coming back right by a storm engine)
    if (this.gearLasers.some((gl) => Math.abs(x + HITBOX_W / 2 - gl.x) < (gl.gy - gl.cy) / Math.tan((GEAR_LASER.below[0] * Math.PI) / 180) + 16)) return true; // (anywhere its beams can land)
    if (this.ruinsGates.some((g) => g.state !== "broken" && Math.abs(g.x - (x + HITBOX_W / 2)) < RUINS.grab + 8)) return true; // (not on its button, or in its grab)
    if (this.sleepShrooms.some((g) => Math.abs(g.x + SLEEP_SHROOM.lean - (x + HITBOX_W / 2)) < SLEEP_SHROOM.capW / 2 + SLEEP_SHROOM.drift * SLEEP_SHROOM.stem / SLEEP_SHROOM.fall + HITBOX_W)) return true; // (no waiting where its spores fall)
    return this.icicles.some((ic) => ic.x - x > -10 && ic.x - x < SNOW.icicleTrigger + 16);
  }

  // Where a sleep mushroom is in its puffs: { k (which puff), t (seconds since it started), on (how long it lasts),
  // dir (the way its spores drift: -1 or 1), warn (about to puff) }. Its puffs (3-10 s each, with a 10 s rest after)
  // are worked out from the clock, so both players see the same.
  sleepPhase(g, time) {
    const S = SLEEP_SHROOM, len = (k) => S.puff[0] + hash(k, g.id) * (S.puff[1] - S.puff[0]);
    const T = time + g.seed * (S.puff[1] + S.rest); // (each mushroom at its own point in its cycle)
    let m = g.memo && g.memo.start <= T ? g.memo : { k: 0, start: 0 }; // (where the current puff started: time only goes forward)
    while (T >= m.start + len(m.k) + S.rest) m = { k: m.k + 1, start: m.start + len(m.k) + S.rest };
    g.memo = m;
    const t = T - m.start, on = len(m.k);
    return { k: m.k, t, on, dir: hash(m.k, g.id + 3) < 0.5 ? -1 : 1, puffing: t < on, warn: t > on + S.rest - S.warn };
  }

  // The sleep spores falling from a sleep mushroom right now: a slow, light rain while it puffs (the last ones
  // still floating down after it stops), drifting off to one side. [{x, y, f (0 just dropped .. 1 landing)}]
  sleepSpores(g, time) {
    const S = SLEEP_SHROOM, ph = this.sleepPhase(g, time), out = [];
    const top = g.gy - S.stem + 2, life = (S.stem - 2) / S.fall, cx = g.x + S.lean;
    for (let i = Math.max(0, Math.ceil((ph.t - life) * S.rate)); i <= Math.floor(Math.min(ph.t, ph.on) * S.rate); i++) {
      const age = ph.t - i / S.rate;
      if (age < 0 || age > life) continue;
      const x = cx + (hash(i, g.id + ph.k * 13) - 0.5) * (S.capW - 6) + ph.dir * S.drift * age + Math.sin(age * 2 + i) * 2;
      out.push({ x, y: top + age * S.fall, f: age / life });
    }
    return out;
  }

  // Does a sleep spore touch someone at (x, y)?
  sleepSporeHits(g, x, y, time) {
    return this.sleepSpores(g, time).some((s) => s.x > x - 1 && s.x < x + HITBOX_W + 1 && s.y > y - 1 && s.y < y + HITBOX_H + 1);
  }

  // The spores drifting down from under a spore mushroom's cap right now: [{x, y, f (0 at the cap, 1 at the ground)}].
  // Worked out from the clock, so both players see the same ones.
  sporesOf(m, time) {
    const out = [], top = m.gy - SPORES.stem;
    if (m.born !== undefined && time < m.born + LEAVE.growUp) return out; // (one Leave's seed grew: none until it's grown)
    for (let n = 0; n < SPORES.count; n++) {
      // (each falls at its own pace, from its own start: not an even curtain, so there are gaps)
      const u = (time / SPORES.fall) * (0.75 + hash(n, m.id + 5) * 0.5) + hash(n, m.id + 9) + m.seed, cycle = Math.floor(u), f = u - cycle;
      const x = m.x + (m.lean || 0) * SPORES.lean + (hash(n + cycle * 7, m.id) - 0.5) * (SPORES.capW - 8) + Math.sin(f * 6 + n) * 2; // (under the cap, which leans over)
      out.push({ x, y: top + 2 + f * (m.gy - top - 2), f });
    }
    return out;
  }

  // Could a floating shooter's spikes reach someone standing at (x, y), from anywhere it floats to?
  // (Its spikes fly diagonally: they reach you if you're as far off to the side as above or below it.)
  floatThreat(s, x, y) {
    const cx = x + HITBOX_W / 2;
    const near = Math.max(0, Math.abs(cx - s.x0) - s.float.amp) - 8, far = Math.abs(cx - s.x0) + s.float.amp + 8;
    const top = y - 4 - s.y, bottom = y + HITBOX_H + 4 - s.y;
    const dyMin = top <= 0 && bottom >= 0 ? 0 : Math.min(Math.abs(top), Math.abs(bottom)), dyMax = Math.max(Math.abs(top), Math.abs(bottom));
    return dyMin < SHOOTER.range * Math.SQRT1_2 && near <= dyMax && far >= dyMin;
  }

  // Does any of a shooter's 4 spike paths pass through someone standing at (x, y)? (with room to spare)
  shooterHits(s, x, y) {
    const dist = this.shooterReach(s);
    return SHOOTER_DIRS.some(([dx, dy], i) => {
      for (let d = 0; d < dist[i]; d += 2) {
        const step = 4 + d * Math.SQRT1_2;
        const sx = s.x + dx * step, sy = s.y + dy * step;
        if (sx > x - 4 && sx < x + HITBOX_W + 4 && sy > y - 4 && sy < y + HITBOX_H + 4) return true;
      }
      return false;
    });
  }

  // Is the ground's surface in this column quicksand?
  isQuick(col) {
    return this.quick[col] === true;
  }

  // The part of the spike in this tile that hurts: [x, y, w, h]. Spikes only hurt in their pointy
  // part, not the whole tile. Ice spikes (in the snow) are taller and a little thinner; a cactus is
  // tall, but only its trunk hurts; a bamboo stake is thin and very tall; a thorn bush fills its tile.
  spikeBox(c, r) {
    const biome = this.biomeAt(c);
    if (biome === "desert") { const h = this.cactusHeight(c); return [c * TILE + 2, (r + 1) * TILE - h + 2, 4, h - 2]; }
    if (biome === "snow") return [c * TILE + 1.5, r * TILE + 1, 5, 7];
    if (biome === "forest") return [c * TILE + 2, r * TILE + 2, 4, 6]; // a thorny vine: its stem and barbs
    if (biome === "camp") return [c * TILE + 0.5, r * TILE + 1, 7, 7]; // a coil of barbed wire
    if (biome === "jungle") {
      const kind = this.spikeKind[c];
      if (typeof kind === "number") return [c * TILE + 3, (r + 1) * TILE - kind + 1, 3, kind - 1];
      return [c * TILE + 0.5, r * TILE + 1, 7, 7];
    }
    return [c * TILE + 1, r * TILE + 3, 6, 5];
  }

  // ---- Bushes in the jungle's background (where a jaguar hides) ----

  // The background bushes between x0 and x1: about one every 8 tiles, worked out from where they
  // are (not stored), sitting on the ground behind the course. { x (middle), y (bottom), v (look) }
  backBushes(x0, x1) {
    const out = [];
    for (let k = Math.floor(x0 / (8 * TILE)) - 1; k <= Math.floor(x1 / (8 * TILE)) + 1; k++) {
      if (k < 0 || hash(k, 311) > 0.72) continue;
      const x = (k * 8 + 1 + hash(k, 312) * 6) * TILE;
      if (this.biomeAt(Math.floor(x / TILE)) !== "jungle") continue;
      const g = this.groundTop(x);
      if (g === null || this.groundTop(x - 12) !== g || this.groundTop(x + 12) !== g) continue;
      out.push({ x, y: g + 1, v: Math.floor(hash(k, 313) * 4) });
    }
    return out;
  }

  // ---- Fire (from a firehawk's stick) ----

  // Is x within `margin` of ground that's burning?
  onFire(x, margin = 0) {
    return this.fires.some((f) => f.t < FIREHAWK.fireTime && Math.abs(f.x - x) < FIREHAWK.fireHalf + margin);
  }

  // ---- Ancient turrets ----

  // The stretch of ground a turret's arrows fly along while you're on it: in front of one that
  // shoots back at you, or after one that rises up behind you
  inTurretZone(t, x) {
    return t.dir < 0 ? x > t.x - 26 * TILE && x < t.x + 2 * TILE : x > t.x - 2 * TILE && x < t.x + 30 * TILE;
  }

  addTurret(c, dir) {
    this.turrets.push({ id: this.nextId++, x: c * TILE + TILE / 2, gy: this.groundRow * TILE, dir, wait: this.rand(TURRET.behind[0], TURRET.behind[1]), state: "hidden", t: 0, h: 0 });
  }

  // ---- Flytraps ----

  flytrapReach(f) {
    return FLYTRAP.reach[f.big ? 1 : 0];
  }

  // How long it rears back before snapping, and how close (to its middle) you set it off: just far
  // enough that someone running straight in at full speed is in its bite when it snaps
  flytrapWindup() {
    return this.wild ? WILD.flytrapWindup : FLYTRAP.windup;
  }

  flytrapSense(f) {
    return PHYSICS.runSpeed * this.flytrapWindup() + this.flytrapReach(f) + HITBOX_W / 2 - 4;
  }

  // A flytrap needs flat, open ground all round: room to bait it and back off on one side, room to be
  // spat out onto on both, and nothing else dangerous in reach while you do
  flytrapFits(c) {
    const add = () => this.flytraps.push({ x: c * TILE + TILE / 2, big: true }), remove = () => this.flytraps.pop();
    if (!this.spotFits(c, 9, true, "jungle", 0, add, remove)) return false;
    const x = c * TILE + TILE / 2;
    if (this.flytraps.some((f) => Math.abs(f.x - x) < 24 * TILE)) return false;
    if (this.rivers.some((r) => x > r.x0 - 12 * TILE && x < r.x1 + 12 * TILE)) return false;
    if (this.palms.some((p) => p.drop && Math.abs(p.cx + p.drop[0] - x) < 9 * TILE)) return false;
    for (let k = -9; k <= 9; k++) for (let r = this.groundTop(x) / TILE - 6; r < this.groundTop(x) / TILE; r++) if (this.tile(c + k, r) !== T_EMPTY) return false;
    // nothing else dangerous anywhere you might bait it from or be spat out onto
    for (let k = -9; k <= 9; k++) if (this.threatened(x - HITBOX_W / 2 + k * TILE, this.groundTop(x) - HITBOX_H)) return false;
    return true;
  }

  towerGap() { const [a, b] = this.wild ? TOWERS.wildEvery : TOWERS.every; this.nextTowerGap = a + Math.floor(this.rng() * (b - a + 1)); return this.nextTowerGap; }

  // A tower: on the course where the ground under it is flat (you run between its legs), otherwise behind the fence. A
  // searchlight only goes where there's cover from it on the way in
  tryTower(c) {
    const flat = (c0, n) => { const g = this.groundTop(c0 * TILE + 1); if (g === null) return null; for (let i = 0; i < n; i++) if (this.groundTop((c0 + i) * TILE + 4) !== g || (this.tile(c0 + i, Math.round(g / TILE) - 1) || T_EMPTY) !== T_EMPTY) return null; return g; };
    const kinds = ["wood", "steel", "concrete"], kind = kinds[Math.floor(this.rng() * 3)];
    let threat = TOWERS_THREATS[Math.floor(this.rng() * TOWERS_THREATS.length)];
    // one searchlight a camp, always: the first tower that can have one (with cover round it) gets it, no others
    if (this.lightAt === undefined || c - this.lightAt >= TOWERS.light.once) threat = "light";
    else if (threat === "light") threat = ["soldier", "grenade", "gas"][Math.floor(this.rng() * 3)];
    for (let k = -1; k <= 4; k++) if (this.groundTop((c + k) * TILE + 4) === null) return; // (v8.38: never over a gap or hole: tried again a tile on)
    const g = flat(c, 4), front = g !== null && this.rng() < TOWERS.front;
    const gy = front ? g : TOWERS.backBase; // (behind the fence: all on the same line, like the camp's tents, whatever the course does in front)
    const h = (front ? { wood: 52, steel: 62, concrete: 52 } : { wood: 44, steel: 56, concrete: 46 })[kind];
    const x = c * TILE, t = { id: this.nextId++, x, w: 24, gy, h, front, kind, threat, t: this.rng() * 2, state: "idle", aim: 0, lit: 0 };
    if (threat === "light") {
      const L = TOWERS.light, made = [];
      for (const d of L.covers) {
        const ck = ["tarp", "roof", "crates"][Math.floor(this.rng() * 3)], cw = { tarp: 28, roof: 30, crates: 26 }[ck], c0 = Math.round((x + 12 - d - cw / 2) / TILE);
        for (const shift of [0, -1, 1, -2, 2, -3, 3, -4]) { // (somewhere near there with flat ground)
          const cc = c0 + shift, cg = flat(cc, Math.ceil(cw / TILE));
          if (cg === null || made.some((m) => Math.abs(m.x - cc * TILE) < 36)) continue;
          made.push({ x: cc * TILE, w: cw, gy: cg, kind: ck }); break;
        }
      }
      if (made.length) { this.covers.push(...made); this.lightAt = c; } else threat = "soldier";
      t.threat = threat; t.phase = this.rng();
    }
    this.towers.push(t);
    this.lastTower = c; this.towerGap();
  }

  // A tripwire on flat, open ground, nothing dangerous round it, away from mines, crates and the red button
  tryWire(c) {
    const x = c * TILE;
    if (!this.spotFits(c + 1, 3, true, "camp", 0, () => {}, () => {})) return;
    if (this.mines.some((m) => Math.abs(m.x - x) < 8 * TILE) || this.crates.some((cr) => Math.abs(cr.x - x) < 5 * TILE) || (this.nukeButton && Math.abs(this.nukeButton.x - x) < 8 * TILE)) return;
    this.wires.push({ id: this.nextId++, x, gy: this.groundTop(x + 1) });
    this.lastWire = c;
  }

  // A landmine on flat, open ground, nothing dangerous round it, away from the crates and the red button (and not at the
  // camp's end): there's always room to see it and jump it
  tryMine(c) {
    const x = c * TILE + TILE / 2;
    if (!this.spotFits(c, 2, true, "camp", 0, () => {}, () => {})) return;
    if (this.crates.some((cr) => Math.abs(cr.x + 6 - x) < 5 * TILE) || (this.nukeButton && Math.abs(this.nukeButton.x + 10 - x) < 8 * TILE)) return;
    this.mines.push({ id: this.nextId++, x, gy: this.groundTop(c * TILE) });
    this.lastMine = c;
  }

  // A crate on flat, open ground, nothing dangerous round it (you stop and jump on it)
  tryCrate(c) {
    if (!this.spotFits(c, 1, true, "camp", 0, () => {}, () => {})) return;
    const G = CAMP_GUNS;
    this.crates.push({ id: this.nextId++, x: c * TILE - 2, gy: this.groundTop(c * TILE), kind: this.solo ? "gas" : this.rng() < G.firstChance ? "first" : "shared", bullets: this.rand(G.bullets[0], G.bullets[1]), taken: false });
    this.lastCrate = c;
  }

  addFlytrap(c) {
    this.flytraps.push({ id: this.nextId++, x: c * TILE + TILE / 2, gy: this.groundTop(c * TILE), big: this.bigSize(c) === 2, state: "open", t: 0, victim: null });
  }

  tryFlytrap(c) {
    if (!this.flytrapFits(c)) return false;
    this.addFlytrap(c);
    return true;
  }

  // How tall the cactus in this column is (cactuses are the desert's spikes)
  cactusHeight(col) {
    return DESERT.cactusHeights[Math.floor(hash(col, 77) * DESERT.cactusHeights.length)];
  }

  // Is the ground's surface in this column slippery ice?
  isIce(col) {
    return this.ice[col] === true;
  }

  // ---- Spike shooters ----
  //
  // Spikes aren't stored anywhere. A shooter fires a volley every `period`
  // seconds, so where every spike is can be worked out from the clock alone.
  // That keeps them cheap, and both halves of the screen always agree.

  // How far each of the 4 spikes can fly before hitting the ground (worked out once)
  shooterReach(s) {
    if (s.dist) return s.dist;
    const dist = this.reachFrom(s.x, s.y, s);
    // Only remember it once the ground it flies over has been built
    if (Math.floor((s.x + SHOOTER.range) / TILE) < this.cols.length) s.dist = dist;
    return dist;
  }

  reachFrom(x0, y0, s) {
    return SHOOTER_DIRS.map(([dx, dy]) => {
      for (let d = 0; d < SHOOTER.range; d++) {
        const x = x0 + dx * (4 + d * Math.SQRT1_2);
        const y = y0 + dy * (4 + d * Math.SQRT1_2);
        if (y < -8 || y > VIEW_H) return d;
        const col = Math.floor(x / TILE);
        const row = Math.floor(y / TILE);
        if (col === s.col && row === s.row) continue; // its own block
        if (this.isSolid(col, row)) return d;
      }
      return SHOOTER.range;
    });
  }

  // A floating shooter fires each volley from wherever it was at the time: how far that volley's
  // spikes go (remembered for the last few volleys)
  volleyReach(s, k, x) {
    const memo = (s.reaches ||= new Map());
    if (memo.has(k)) return memo.get(k);
    const dist = this.reachFrom(x, s.y, s);
    if (Math.floor((x + SHOOTER.range) / TILE) < this.cols.length) {
      memo.set(k, dist);
      if (memo.size > 6) memo.delete(memo.keys().next().value);
    }
    return dist;
  }

  // Every spike in the air from this shooter right now: [{x, y, dx, dy}]
  shooterSpikes(s, time) {
    const out = [];
    if (s.eye) return out; // (an eye-stone fires lasers instead: eyeState, eyeBeams)
    const life = SHOOTER.range / SHOOTER.speed;
    let k = Math.floor(time / s.period - s.phase);
    for (; ; k--) {
      const fired = (k + s.phase) * s.period, age = time - fired;
      if (age > life) break;
      const x0 = this.shooterX(s, fired); // (where it was when it fired)
      const dist = s.float ? this.volleyReach(s, k, x0) : this.shooterReach(s);
      const d = age * SHOOTER.speed;
      SHOOTER_DIRS.forEach(([dx, dy], i) => {
        if (d >= dist[i]) return;
        const step = 4 + d * Math.SQRT1_2;
        out.push({ x: x0 + dx * step, y: s.y + dy * step, dx, dy });
      });
    }
    return out;
  }

  // 0..1 as a shooter gets ready to fire (1 = about to fire)
  shooterCharge(s, time) {
    const untilNext = s.period - (((time / s.period - s.phase) % 1 + 1) % 1) * s.period;
    return untilNext < SHOOTER.warn ? 1 - untilNext / SHOOTER.warn : 0;
  }

  // How far left and right of its bolt a mace can reach
  maceReach(m) {
    return Math.sin(m.amplitude) * m.length + MACE_RADIUS + 4;
  }

  // ---- The arcane ruins ----

  // A row of n fire turrets set into the ground (flush with it), from here on
  fireRow(n) {
    const F = FIRE_ROW, x0 = this.col * TILE, gy = this.groundRow * TILE;
    const kind = this.pickWeighted(F.kinds), s = this.rng(), fast = s >= F.fast;
    // a second flame only joins a low one: always low on a fast row, low or switching on a slow one
    const second = kind === "low" && n >= F.second && this.rng() < 0.5 ? (!fast && this.rng() < 0.5 ? "switch" : "low") : false;
    this.fireRows.push({ id: this.nextId++, x0, n, gy, kind, speed: F.speed[0] + s * (F.speed[1] - F.speed[0]), fast, phase: this.rng(), second });
    for (let i = 0; i < n; i++) this.column(this.groundRow, false);
  }

  // The flames burning on a fire row right now: [{ i (which turret), h (how tall) }]. Worked out from the clock:
  // the flame runs along the row and back, resting (out) a moment at each end; a row of one goes on and off
  fireFlames(row, time) {
    const F = FIRE_ROW, out = [];
    // a flame is only tall while it runs right (away from you: you follow behind it); coming back it's always low
    const tallness = (kind, i, k, right = true) => !right || kind === "low" ? F.low : kind === "tall" ? F.tall : (i + k) % 2 ? F.tall : F.low;
    if (row.n === 1) {
      const T = F.single[0] + F.single[1], u = ((time / T + row.phase) % 1) * T, k = Math.floor(time / T + row.phase);
      if (u < F.single[0]) out.push({ i: 0, h: tallness(row.kind, 0, k) });
      return out;
    }
    const M = (row.n - 1) / row.speed, T = 2 * (M + F.rest);
    const at = (u) => { // where the flame is u seconds into its cycle (null: resting at an end)
      if (u < F.rest) return null;
      if (u < F.rest + M) return Math.round((u - F.rest) * row.speed);
      if (u < 2 * F.rest + M) return null;
      return row.n - 1 - Math.round((u - 2 * F.rest - M) * row.speed);
    };
    const right = (u) => u < F.rest + M; // (running right: the first half of its cycle)
    const u = ((time / T + row.phase) % 1) * T, i = at(u);
    if (i !== null) out.push({ i, h: tallness(row.kind, i, 0, right(u)) });
    if (row.second) { const v = (u + T / 2) % T, j = at(v); if (j !== null && j !== i) out.push({ i: j, h: tallness(row.second, j, 0, right(v)) }); } // (a second flame, half a cycle behind)
    return out;
  }

  // Where a beam starting at (x, y) going (dx, dy) stops: at solid ground, off the top or bottom of the view, or
  // at its furthest reach. Returns how long it is (pixels).
  beamLength(x, y, dx, dy, reach) {
    const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len;
    let k = 0;
    for (; k < reach; k++) {
      const bx = x + ux * k, by = y + uy * k;
      if (by < -4 || by > VIEW_H + 4) break;
      if (by >= 0 && this.isSolid(Math.floor(bx / TILE), Math.floor(by / TILE))) break;
    }
    return k;
  }

  // An eye-stone's laser state right now: { warn (0..1, the eye opening and aim lines), firing (beams on) }
  eyeState(s, time) {
    const k = Math.floor(time / s.period - s.phase), fired = (k + s.phase) * s.period, next = fired + s.period;
    if (time - fired < EYE.beam) return { warn: 0, firing: true };
    const until = next - time;
    return { warn: until < EYE.warn ? 1 - until / EYE.warn : 0, firing: false };
  }

  // Its four beams (or where they'll be): [{ x, y (start), dx, dy, len }]
  eyeBeams(s) { // (they start at the crystal tips)
    if (s.beams) return s.beams;
    s.beams = SHOOTER_DIRS.map(([dx, dy]) => { const x = s.x + dx * 9, y = s.y + dy * 9; return { x, y, dx, dy, len: this.beamLength(x, y, dx, dy, EYE.reach) }; });
    return s.beams;
  }

  // A laser gate right now: { y (the beam's height, pixels), on, warn (0..1 as it's about to come on) }. From the clock.
  laserState(g, time) {
    // v7.39: one shot on the way up and one on the way down, at this gate's own point through the slide
    const G = LASER_GATE, p = ((time / g.sway + g.swayPhase) % 1 + 1) % 1;
    const s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
    const y = g.gy - (G.low + (G.high - G.low) * s);
    const at = (G.shotAt[0] + hash(g.id, 7) * (G.shotAt[1] - G.shotAt[0])) / 2; // (a half trip is half the sway)
    let on = false, warn = 0;
    for (const c of [at, at + 0.5]) {
      const since = (((p - c) % 1) + 1) % 1 * g.sway, until = g.sway - since;
      if (since < G.on) on = true;
      else if (until <= G.warn) warn = Math.max(warn, 1 - until / G.warn);
    }
    const x = g.vertical ? g.x0 + G.edge + (g.x1 - g.x0 - 2 * G.edge) * s : null; // (a vertical one slides left and right)
    return { y, x, on, warn: on ? 0 : warn };
  }

  // A laser sword right now: { ang (radians from straight down), on, ghost (0..1: its outline flickering back, about to
  // light again) }. Worked out from the clock: it's off for LASER_SWORD.off around each pass through the middle
  swordState(sw, time) {
    const L = LASER_SWORD, u = ((time / sw.period + sw.phase) % 1 + 1) % 1, ang = ((L.swing * Math.PI) / 180) * Math.sin(u * Math.PI * 2);
    const since = (u % 0.5) * sw.period, half = L.off / 2; // (seconds since it last passed the middle)
    const off = since < half || since > sw.period / 2 - half;
    return { ang, on: !off, ghost: off && since < half && since > half - L.ghost ? 1 - (half - since) / L.ghost : 0 };
  }
  // How far either side of its pivot a laser sword's tip reaches
  swordReach() { return LASER_SWORD.up * Math.tan((LASER_SWORD.swing * Math.PI) / 180); }

  // A lightning mortar right now: { k (how many shots it's fired), u (seconds into this shot's cycle), turning (0..1
  // while it turns to face its runner), charge (0..1 while it glows, about to fire) }. Worked out from the clock.
  mortarState(m, time) {
    const M = MORTAR, T = time / M.period + m.phase, k = Math.floor(T), u = (T - k) * M.period;
    const turnAt = M.period - M.charge - M.turn;
    return { k, u, turning: u >= turnAt && u < turnAt + M.turn ? (u - turnAt) / M.turn : u >= turnAt + M.turn ? 1 : 0, charge: Math.max(0, (u - (M.period - M.charge)) / M.charge) };
  }

  // A storm engine right now: { charge (0..1 while it spins up), k (how many balls it's fired), spin (how far its rings
  // have turned: a slow turn, plus a burst of spin each charge-up) }. Worked out from the clock.
  stormState(s, time) {
    const T = time / s.period + s.phase, k = Math.floor(T), cyc = (T - k) * s.period;
    const charge = Math.max(0, (cyc - (s.period - STORM.charge)) / STORM.charge), burst = (STORM.charge * 16) / 3;
    return { charge, k, spin: time * 0.6 + k * burst + burst * charge ** 3 };
  }

  // A gear laser right now: { ang (where its barrel points), phase: turn | hold | warn | fire, u (0..1 through
  // that phase), dir (the way it's locked), fires (false: a fake-out) }. Worked out from the clock.
  gearState(gl, time) {
    const G = GEAR_LASER, turn = gl.fast ? G.turnFast : G.turn, L = turn + G.hold + G.warn + G.beam + 0.1;
    const DIRS = GEAR_DIRS;
    const T = time + gl.phase * L, k = Math.floor(T / L), u = T - k * L;
    const dirOf = (kk) => DIRS[Math.floor(hash(kk, gl.id) * DIRS.length)];
    const from = dirOf(k - 1), to = dirOf(k);
    // a coin toss picks the way it turns (so half the time it goes the long way round); an aim hardly any different
    // from the last one spins it all the way round, that same way
    let delta = ((to - from) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2); // (clockwise)
    if (coin(k, gl.id) < G.backChance) delta -= Math.PI * 2; // (anticlockwise)
    if (Math.abs(delta) < (G.minTurn * Math.PI) / 180) delta += Math.sign(delta || 1) * Math.PI * 2;
    const fires = !(gl.fast && hash(k, gl.id + 7) < G.fakeChance);
    if (u < turn) { const e = u / turn, ease = e * e * (3 - 2 * e); return { ang: from + delta * ease, phase: "turn", u: e, dir: to, fires }; }
    let v = u - turn;
    if (v < G.hold || !fires) return { ang: to, phase: "hold", u: v / G.hold, dir: to, fires };
    v -= G.hold;
    if (v < G.warn) return { ang: to, phase: "warn", u: v / G.warn, dir: to, fires };
    v -= G.warn;
    if (v < G.beam) return { ang: to, phase: "fire", u: v / G.beam, dir: to, fires };
    return { ang: to, phase: "hold", u: 1, dir: to, fires };
  }

  // A gear laser's beam pointing at angle `ang`: { x, y, dx, dy, len }
  gearBeam(gl, ang) {
    const dx = Math.round(Math.cos(ang) * 1000) / 1000, dy = Math.round(Math.sin(ang) * 1000) / 1000;
    const x = gl.x + dx * 19, y = gl.cy + dy * 19;
    return { x, y, dx, dy, len: this.beamLength(x, y, dx, dy, EYE.reach) };
  }

  // Does a beam pass through a box? (samples along it)
  beamHits(bm, x, y, w, h, pad = 1) {
    const n = Math.hypot(bm.dx, bm.dy), ux = bm.dx / n, uy = bm.dy / n;
    for (let k = 0; k < bm.len; k += 1.5) {
      const bx = bm.x + ux * k, by = bm.y + uy * k;
      if (bx > x - pad && bx < x + w + pad && by > y - pad && by < y + h + pad) return true;
    }
    return false;
  }

  // ---- Building blocks ----

  // Forest: n spike shooters floating left and right above the ground (in a stack if n > 1), each with a
  // platform on top that carries you along. Flat ground under all of it, with room to wait on either side.
  floatingShooters(d, n) {
    const heights = n === 1 ? [this.pickFrom([1, 2, 3, 4, 5, 6])] : this.pickFrom(n === 2 ? [[1, 4], [2, 5], [3, 6], [2, 6]] : [[1, 3, 5], [2, 4, 6], [1, 4, 7]]);
    const amps = heights.map(() => this.rand(FOREST.floatAmp[0], FOREST.floatAmp[1]));
    const reach = Math.max(...amps) + Math.max(4, Math.max(...heights) + 4);
    this.flat(reach);
    const col = this.col;
    this.flat(1);
    heights.forEach((height, i) => {
      const row = this.groundRow - height;
      if (row < 1) return;
      const amp = amps[i] * TILE, x0 = col * TILE + TILE / 2;
      const s = {
        col: -1, row, x: x0, x0, y: row * TILE + TILE / 2,
        period: (2.1 + this.rng() * 0.7 - d * 0.4) * this.pace,
        phase: this.rng(),
        float: { amp, period: (2 * Math.PI * amp) / FOREST.floatSpeed, phase: this.rng() },
      };
      s.float.top = this.addPlatform("float", 0, row, 1, { x: x0 - TILE / 2 });
      this.shooters.push(s);
    });
    this.flat(reach + 1);
  }

  get col() {
    return this.cols.length;
  }

  rand(min, max) {
    return min + Math.floor(this.rng() * (max - min + 1));
  }

  pickFrom(list) {
    return list[Math.floor(this.rng() * list.length)];
  }

  // [a, b] or [b, a], at random
  shuffleTwo(a, b) {
    return this.rng() < 0.5 ? [a, b] : [b, a];
  }

  pickWeighted(weights) {
    const total = Object.values(weights).reduce((a, b) => a + b, 0);
    let roll = this.rng() * total;
    for (const [name, weight] of Object.entries(weights)) {
      roll -= weight;
      if (roll < 0) return name;
    }
    return Object.keys(weights)[0];
  }

  column(groundRow, icy = false) {
    const c = new Uint8Array(ROWS);
    if (groundRow !== null) c.fill(T_GROUND, groundRow);
    this.colBiome.push(this.biome);
    this.ice.push(icy && groundRow !== null);
    this.quick.push(false);
    this.spikeKind.push(null);
    this.cols.push(c);
    return c;
  }

  flat(n, icy = this.iceBias) {
    if (this.squeeze) { // (a ruins biome stretch: a section's run-up squeezed tight; its spacing inside is left alone)
      if (this.squeezeCalls++ === 0) n = Math.min(n, this.squeeze);
      this.lastFlat = { start: this.col, n, things: this.thingCount() };
    }
    for (let i = 0; i < n; i++) this.column(this.groundRow, icy);
  }

  // How many things (dangers, platforms, spots...) the course has: to tell whether a section put any after its last flat ground
  thingCount() {
    let n = 0;
    for (const k in this) { const v = this[k]; if (Array.isArray(v) && !["cols", "colBiome", "ice", "quick", "spikeKind"].includes(k)) n += v.length; }
    return n;
  }

  // ...and once it's built, its empty landing ground cut back to the squeeze too (only plain flat ground, nothing on it)
  trimLanding() {
    const f = this.lastFlat;
    if (!f || f.start + f.n !== this.col || f.n <= this.squeeze || this.thingCount() !== f.things) return;
    for (let i = 0; i < f.n - this.squeeze; i++) { this.cols.pop(); this.colBiome.pop(); this.ice.pop(); this.quick.pop(); this.spikeKind.pop(); }
  }

  empty(n) {
    for (let i = 0; i < n; i++) this.column(null);
  }

  // In the jungle, spikes are thorn bushes unless `bamboo` gives each stake's height
  spikes(n, bamboo = null) {
    if (this.biome === "ruins") return this.fireRow(n); // (the ruins' spikes are fire turrets)
    for (let i = 0; i < n; i++) {
      this.column(this.groundRow, this.iceBias)[this.groundRow - 1] = T_SPIKE;
      if (this.biome === "jungle") this.spikeKind[this.cols.length - 1] = bamboo ? bamboo[i] : "thorn";
    }
  }

  addPlatform(kind, col, row, widthTiles, extra = {}) {
    const ruins = this.biome === "ruins" && (kind === "static" || kind === "move" || kind === "fall");
    if (ruins && kind === "fall") kind = "static"; // (the ruins' crumbling slabs are electric ones instead)
    const p = { id: this.nextId++, kind, x: col * TILE, y: row * TILE, w: widthTiles * TILE, dx: 0, ...extra };
    if (ruins) { // an electric slab: every other one in its group live, swapping together
      const prev = this.platforms.findLast((q) => q.elec);
      p.elec = prev && prev.elec.section === this.sectionNo ? { section: this.sectionNo, idx: prev.elec.idx + 1, phase: prev.elec.phase } : { section: this.sectionNo, idx: 0, phase: this.rng() < 0.5 ? 0 : 1 };
    }
    this.platforms.push(p);
    return p;
  }

  // An electric slab right now (worked out from the clock, so everyone sees the same): live or not, and whether it's
  // about to swap (its warning)
  elecState(p, time) {
    const E = ELEC;
    if (p.kind === "move") { // the sliding one keeps time with its slide: safe as it comes to your side and slides across (step on, ride it over), live on the way back
      const u = ((time / p.period + p.phase + E.moveLead) % 1 + 1) % 1, cut = E.moveLead + E.moveSafe, w = E.warn / p.period;
      return { live: u >= cut, warn: u >= cut ? u > 1 - w : u > cut - w };
    }
    const n = Math.floor(time / E.period);
    return { live: (n + p.elec.idx + p.elec.phase) % 2 === 0, warn: time - n * E.period > E.period - E.warn };
  }

  // 0 at the start, rising to 1 after about 900 tiles.
  difficulty() {
    return Math.min(1, this.col / 900);
  }

  // ---- Sections ----

  addSection() {
    this.sectionNo = (this.sectionNo || 0) + 1; // (the ruins' electric slabs: the ones in one section swap as a group)
    if (this.biome === "ruins" && this.landingFor && this.col >= this.landingFor.landCol - 2) { // where an optional biome portal's stretch lets you out: calm ground
      this.landingFor.calmX = this.col * TILE;
      this.landingFor = null;
      return this.flat(16, false);
    }
    if (this.biome === "ruins" && this.realmEnd === undefined && !this.leg && this.col >= RUINS.from) { // the ruins as the main course (a race that's all ruins): biome portals now and then, forced and optional in turn
      if (this.nextLegAt === undefined) this.nextLegAt = this.col + this.rand(10, 40);
      if (this.col >= this.nextLegAt) {
        this.legForced = !this.legForced;
        this.nextLegAt = this.col + this.rand(60, 110);
        if (!this.legForced || this.rng() < RUINS.forcedChance) return SECTIONS.biomeGate.call(this, this.legForced); // (v7.63: a forced one only half the time)
      }
    }
    if (this.biome === "ruins" && this.realmEnd !== undefined) { // the ruins' biome portals (see makeRuins)
      if (this.forcedAt !== undefined && this.col >= this.forcedAt) { this.forcedAt = undefined; return SECTIONS.biomeGate.call(this, true); }
      const lastChance = this.realmEnd / TILE - (RUINS.legLength[1] + 30); // (it, its stretch and the calm after it have to fit before the exit)
      if (this.optionalAt !== undefined && this.forcedAt === undefined && (this.col >= this.optionalAt || this.col >= lastChance)) { this.optionalAt = undefined; return SECTIONS.biomeGate.call(this, false); }
    }
    if (this.biome === "ruins" && !this.leg && !this.easy) { // the lightning mortar: just one at a time (one per trip into the ruins; one per stretch of a race that's all ruins)
      if (this.mortarAt === undefined) {
        if (this.realmEnd !== undefined) this.mortarAt = this.col + this.rand(4, Math.max(5, Math.floor(this.realmEnd / TILE - this.col - 40)));
        else if (this.col >= 60) { const len = this.rand(MORTAR.stretch[0], MORTAR.stretch[1]); this.mortarStretch = [this.col * TILE, (this.col + len) * TILE]; this.mortarAt = this.col + this.rand(10, len - 40); }
      }
      if (this.mortarAt !== undefined && this.col >= this.mortarAt && !this.mortarDone) {
        this.mortarDone = true;
        return SECTIONS.mortar.call(this);
      }
      if (this.realmEnd === undefined && this.mortarStretch && this.col * TILE >= this.mortarStretch[1]) { this.mortarAt = undefined; this.mortarDone = false; this.mortarStretch = null; } // (on to the next stretch)
    }
    if (this.buttonAt !== undefined && !this.nukeButton && this.col >= this.buttonAt) { // the camp's red button, in its middle, with calm ground round it
      this.flat(6, false);
      this.nukeButton = { x: this.col * TILE, gy: this.groundRow * TILE, state: "ready", t: 0 };
      return this.flat(9, false);
    }
    if (this.leg && this.col * TILE < this.realmEnd && this.realmEnd / TILE - this.col < 3) return this.flat(Math.ceil(this.realmEnd / TILE - this.col), false); // (a stretch: dangers right up to its end)
    if (this.realmEnd !== undefined && this.col * TILE >= this.realmEnd) {
      // The forest's over: calm ground from here on, and the fireflies come once you reach it. (The last
      // section can run a little past realmEnd, so this is where they come, not realmEnd itself: never mid-obstacle.)
      if (this.realmExit === undefined) {
        this.realmExit = this.col * TILE;
        if (this.biome === "camp") { // the camp's ways out: a jet with its canopy open for the first one there, a helicopter further on for the rest
          this.parkedJet = { x: this.realmExit + CAMP_JET.at * TILE, gy: this.groundRow * TILE, state: "wait", t: 0, k: 1, vx: 0, lift: 0, pitch: 0, ladderX: this.realmExit + CAMP_JET.at * TILE + 33 };
          this.parkedHeli = { x: this.realmExit + CAMP_HELI.past * TILE, gy: this.groundRow * TILE, state: "wait", riders: [], wait: 0, t: 0, door: 0 };
        }
        if (this.biome === "ruins") { // the ruins' way out: a portal floating over calm ground (jump into it)
          this.flat(8, false);
          this.exitPortal = { x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, y: this.groundRow * TILE - RUINS.gateUp }; // (the clean gateway, standing open: y is its ring's middle)
        }
      }
      return this.flat(20, false);
    }
    if (this.heliAt !== undefined && this.col >= this.heliAt) {
      this.heliAt = undefined;
      if (this.col >= CAMP.from) { // (one per race: where the helicopter comes, with open ground to grab its rope on)
        this.heliPlaced = true;
        this.heliSpots.push({ x: this.col * TILE, used: false });
        return this.flat(40, false);
      }
    }
    if (this.sleepAt !== undefined && this.col >= this.sleepAt) {
      this.sleepAt = undefined;
      if (this.col >= SLEEP_SHROOM.from) { this.sleepPlaced = true; return SECTIONS.sleepShroom.call(this); } // (one per race: one chance at the forest)
    }
    if (this.ruinsAt !== undefined && this.col >= this.ruinsAt) {
      this.ruinsAt = undefined;
      if (this.col >= RUINS.from) { this.ruinsPlaced = true; return SECTIONS.ruinsGate.call(this); } // (one per race)
    }
    if (this.col >= this.stretchEnd) {
      this.addBiomeEvents(MISSILE.stretch);
      this.stretchEnd += MISSILE.stretch;
    }
    if (this.col >= this.biomeEnd) return this.newBiome();
    // In the snow, many sections are built on ice: the run-up, the ground under the danger and the landing
    this.iceBias = this.biome === "snow" && this.rng() < SNOW.iceSections;

    const weights = { flat: 1, step: 2, spikes: 4, gap: 4, floating: 2, moving: 2, falling: 2, portal: 1, mace: 4 };
    if (this.col > 60) Object.assign(weights, { shooter: 5, saw: 5 });
    if (this.col > 60 && this.biome === "prairie") Object.assign(weights, { trap: 1, bush: 2 });
    if (this.col > 120 && this.col - this.lastOrbCol > ORBS.gap && (this.realmEnd === undefined || this.biome === "forest" || this.biome === "ruins") && !this.leg) weights.orb = ORBS.weight[this.biome]; // about 3 orbs per biome (in the dream forest and the ruins trip: just their own orbs)
    if (this.biome === "snow") Object.assign(weights, { ice: 4, icicles: 5, snowball: 3 });
    if (this.biome === "snow" && this.col > 60) weights.thinIce = 4;
    if (this.biome === "desert") Object.assign(weights, { quicksand: 5, tumbleweed: 4 });
    if (this.biome === "desert" && this.col > 60) weights.sinkhole = 3;
    if (this.biome === "jungle" && this.col > 40) weights.river = 4;
    if (this.biome === "jungle" && this.col > 60) Object.assign(weights, { flytrap: 7, turret: 5 });
    if (this.leg) { // a biome portal's stretch: mostly that biome's own dangers, packed in
      for (const k in weights) delete weights[k];
      Object.assign(weights, RUINS.legMix[this.biome]);
    }
    if (this.biome === "ruins") { // (its own mix: no portals)
      const orb = weights.orb;
      for (const k in weights) delete weights[k];
      Object.assign(weights, RUINS.mix);
      if (orb && this.realmEnd !== undefined) weights.orb = ORBS.weight.ruins; // (the ruins trip: its laser gun orbs)
      if (this.realmEnd === undefined) { // (the ruins as the main course, in a race that's all secret biomes: orbs too, and an easy start)
        if (orb) weights.orb = ORBS.weight.ruins;
        if (this.col <= 60) for (const k of ["shooter", "saw", "gearLaser", "storm", "laserGate", "runeTile", "laserSword"]) delete weights[k];
      }
    }
    if (this.biome === "forest") { // (its own mix, so its own dangers and the usual ones all get their turn)
      Object.assign(weights, FOREST.mix);
      if (this.col <= 60) for (const k of ["shooter", "shooterStack", "saw"]) delete weights[k];
      if (this.col <= 40) for (const k of ["bouncy", "lobber", "aliveTree"]) delete weights[k];
    }

    if (this.biome === "camp") for (const k of ["mace", "saw", "shooter", "step", "gap", "floating", "moving", "falling", "portal"]) { weights.flat += weights[k] || 0; delete weights[k]; } // (owner: no maces or saws in the camp, v8.29; no spike shooters, v8.41; v8.42: no steps or pits either, so flat ground all the way: the platform sections and the portal's low road all cross pits; their share goes to plain ground so the barbed wire is no thicker)
    if (this.easy) for (const k of EASY.noSections) delete weights[k]; // (Easy: none of the special dangers)
    let type = this.pickWeighted(weights);
    // Snow: make sure this biome gets its thin ice before it ends
    if (this.biome === "snow" && this.col > 60) {
      const have = this.ponds.filter((p) => p.x0 >= this.biomeStart * TILE).length + this.pending.filter((w) => w.kind === "pond" && w.c >= this.biomeStart).length;
      if (have < this.pondTarget && this.biomeEnd - this.col < (this.pondTarget - have) * 40 + 30) type = "thinIce";
    }
    if (this.leg) { // (a biome stretch: never the same danger twice running, and no room to breathe)
      if (type === this.lastLegType && Object.keys(weights).length > 1) { delete weights[type]; type = this.pickWeighted(weights); }
      this.lastLegType = type;
      this.squeeze = RUINS.legSqueeze[type] ?? RUINS.legSqueeze.default;
      this.squeezeCalls = 0; this.lastFlat = null;
    }
    SECTIONS[type].call(this, this.difficulty());
    if (this.squeeze) this.trimLanding();
    this.squeeze = 0;
    this.flat(this.leg ? RUINS.legGap : this.biome === "forest" ? this.rand(0, FOREST.gap) : this.biome === "ruins" ? this.rand(0, RUINS.gap) : this.rand(1, 3), false); // breathing room between sections (never icy; less in the forest and the ruins: they crowd in on you)
    this.scatter();
  }

  // Prairie: sprinkle bear traps and bushes all over the course, not just in their own sections.
  // Done a little behind the newest section, so everything around a spot is already built.
  scatter() {
    const until = this.col - SCATTER.behind;
    // what sinkhole and thin ice sections asked for, now that there's room round them to check
    this.pending = this.pending.filter((want) => {
      if (want.c + 15 >= until) return true;
      if (want.kind === "pond") {
        const mid = want.c + Math.floor(want.tiles / 2), half = Math.ceil(want.tiles / 2) + 5;
        if (this.spotFits(mid, half, false, "snow", 0, () => this.ponds.push({ x0: want.c * TILE, x1: (want.c + want.tiles) * TILE, state: "ice" }), () => this.ponds.pop())) this.addPond(want.c, want.tiles);
      } else if (want.kind === "flytrap") {
        if (this.flytrapFits(want.c)) this.addFlytrap(want.c);
      } else {
        let size = want.size;
        if (size === 2 && !this.sinkFits(want.c, 2)) size = this.rand(0, 1);
        if (this.sinkFits(want.c, size)) this.addSinkhole(want.c, size);
      }
      return false;
    });
    for (const bush of this.bushes) {
      if (!bush.wantsTrap || bush.x0 + bush.w >= until * TILE) continue;
      bush.wantsTrap = false;
      this.tryTrap(Math.floor((bush.x0 + bush.w / 2) / TILE), bush);
    }
    for (let c = Math.max(this.scatterFrom, 61); c < until; c++) {
      if (this.colBiome[c] === "camp") { // the camp's crates (only in a camp you're taken to: that's where the guns come from)
        const G = CAMP_GUNS;
        if (this.realmEnd !== undefined && c * TILE < this.realmEnd && c - this.lastCrate >= G.crateEvery && this.rng() < G.crateChance) this.tryCrate(c);
        if (!this.easy && (this.realmEnd === undefined || c * TILE < this.realmEnd)) { // (Easy: no towers)
          if (this.lastTower === null) this.lastTower = c + TOWERS.calm - this.towerGap();
          if (c >= this.lastTower + this.nextTowerGap) this.tryTower(c);
        }
        if (!this.easy && (this.realmEnd === undefined || c * TILE < this.realmEnd) && c - this.lastWire >= TRIPWIRE.every && this.rng() < TRIPWIRE.chance) this.tryWire(c); // (Easy: no tripwires)
        if (!this.easy && (this.realmEnd === undefined || c * TILE < this.realmEnd) && c - this.lastMine >= MINES.every && this.rng() < MINES.chance) this.tryMine(c); // (Easy: no mines)
        continue;
      }
      if (this.colBiome[c] === "jungle") {
        if (this.rng() < SCATTER.flytrap && !this.easy) this.tryFlytrap(c); // (Easy: none)
        if (c - this.lastPalm >= COCONUT.every[0] && this.rng() < 3 / (COCONUT.every[1] - COCONUT.every[0])) this.tryPalm(c);
        continue;
      }
      if (this.colBiome[c] === "snow") {
        if (this.rng() < SCATTER.pond) this.tryPond(c);
        continue;
      }
      if (this.colBiome[c] === "desert") {
        if (this.rng() < SCATTER.sink) this.trySink(c);
        continue;
      }
      if (this.colBiome[c] !== "prairie") continue;
      const roll = this.rng();
      if (roll < SCATTER.trap) this.tryTrap(c, null);
      else if (roll < SCATTER.trap + SCATTER.bush) this.tryBush(c);
    }
    this.scatterFrom = Math.max(this.scatterFrom, until);
  }

  // A scattered trap only goes where it can always be jumped over: 5 tiles of flat ground on
  // each side, nothing overhead in the way of a jump, no spikes, pits
  // edges, saw slots, portals or other traps close by. The deadly large ones also stay out of
  // reach of other dangers, so you never have to dodge two things at once to get past one.
  trapFits(c, size) {
    return this.spotFits(c, 5, size === 2, "prairie", TRAP.sizes[size] + TILE, () => this.traps.push({ x: c * TILE + TILE / 2 + 0.5, size }), () => this.traps.pop());
  }

  // Desert sinkholes get the same rules. A large one caves in to a gap SINK.gap tiles either side,
  // so it needs that much more flat ground around it.
  sinkFits(c, size) {
    const half = size === 2 ? SINK.gap + 5 : 5;
    return this.spotFits(c, half, size === 2, "desert", SINK.catch[size], () => this.sinkholes.push({ x: c * TILE + TILE / 2 + 0.5, size, state: "idle" }), () => this.sinkholes.pop());
  }

  // Shared by traps and sinkholes: `half` tiles of flat ground on each side, nothing overhead,
  // nothing else in the way; `deadly` ones also out of every other danger's reach. `reach` is
  // how far out it can get you (for keeping clear of bushes); add/remove try it out for a moment.
  spotFits(c, half, deadly, biome, reach, add, remove) {
    const g = this.groundTop(c * TILE);
    if (g === null) return false;
    const row = g / TILE;
    for (let k = -half; k <= half; k++) {
      const col = this.cols[c + k], gk = this.groundTop((c + k) * TILE);
      if (!col || gk === null || this.isQuick(c + k) || this.isIce(c + k) || this.colBiome[c + k] !== biome) return false;
      if (gk !== g) return false; // flat all round: no hopping up a step straight onto it
      for (let r = row - 6; r < gk / TILE; r++) if (this.tile(c + k, r) !== T_EMPTY) return false; // spikes, shooters, ledges
    }
    const x = c * TILE + TILE / 2 + 0.5, near = (px, tiles) => Math.abs(px - x) < tiles * TILE;
    if (this.traps.some((t) => near(t.x, half + 3))) return false;
    if (this.sinkholes.some((s) => near(s.x, half + 3 + (s.size === 2 ? SINK.gap : 0)))) return false;
    if (this.ponds.some((p) => p.x1 > x - (half + 3) * TILE && p.x0 < x + (half + 3) * TILE)) return false;
    // never hidden by some other bush by accident
    if (this.bushes.some((bu) => bu !== this.trapBush && x > bu.x0 - reach - TILE && x < bu.x0 + bu.w + reach + TILE)) return false;
    if (this.saws.some((s) => s.kind !== "pit" && x > Math.min(s.x0, s.x1) - s.r - TILE && x < Math.max(s.x0, s.x1) + s.r + TILE)) return false;
    if (this.portals.some((p) => x > p.x - 8 * TILE && x < p.toX + 4 * TILE)) return false;
    if (this.platforms.some((p) => x + 5 * TILE > p.x && x - 5 * TILE < p.x + p.w && p.y > g - 7 * TILE)) return false;
    if (this.orbs.some((o) => near(o.x, 3))) return false;
    // not in the open stretch a tumbleweed or snowball rolls along (stuck there, you couldn't dodge it)
    if ([...this.tumbleSpots, ...this.snowballSpots].some((r) => x > r.x - 26 * TILE && x < r.x + 7 * TILE)) return false;
    if (deadly) for (let k = -half; k <= half; k += 2) if (this.threatened(x - HITBOX_W / 2 + k * TILE / 2, g - HITBOX_H)) return false;
    // Between two dangers there must still be somewhere safe to stand and wait for your moment
    const edge = (dir) => {
      for (let k = 1; k <= 20; k++) {
        const ex = x - HITBOX_W / 2 + dir * k * TILE / 2, eg = this.groundTop(ex + HITBOX_W / 2);
        if (eg !== null && this.threatened(ex, eg - HITBOX_H, true)) return ex;
      }
      return null;
    };
    const left = edge(-1), right = edge(1);
    if (left !== null && right !== null) {
      add();
      let run = 0; // safe spots in a row: a 2-pixel gap is too tight to stop in, so ask for a few
      for (let sx = left + 1; sx + HITBOX_W < right && run < 4; sx += 2) {
        const sg = this.groundTop(sx);
        const safe = sg !== null && sg === this.groundTop(sx + HITBOX_W - 1) && !this.isQuick(Math.floor(sx / TILE)) && !this.threatened(sx, sg - HITBOX_H);
        run = safe ? run + 1 : 0;
      }
      remove();
      if (run < 4) return false;
    }
    return true;
  }

  // A palm tree at column c: on flat, firm jungle ground with open sky above (for its crown, and for
  // a coconut to fall through). A coconut that falls only goes where being stunned can't leave you
  // in another danger's reach.
  tryPalm(c) {
    const g = this.groundTop(c * TILE);
    if (g === null) return false;
    const id = this.nextId; // (its kind comes from its id, so the course is the same whatever kinds there are)
    const kind = Math.floor(hash(id, 7) * PALMS.length), lean = PALMS[kind].lean;
    for (let k = Math.min(-1, Math.floor(lean / TILE) - 1); k <= Math.max(1, Math.ceil(lean / TILE) + 1); k++) {
      if (!this.cols[c + k] || this.groundTop((c + k) * TILE) !== g || this.colBiome[c + k] !== "jungle") return false;
      for (let r = 0; r < g / TILE; r++) if (this.tile(c + k, r) !== T_EMPTY) return false; // spikes, ledges, shooters
    }
    const x = c * TILE + TILE / 2;
    if (this.rivers.some((r) => x > r.x0 - 2 * TILE && x < r.x1 + 2 * TILE)) return false;
    if (this.platforms.some((p) => x + 3 * TILE > p.x && x - 3 * TILE < p.x + p.w)) return false;
    if (this.portals.some((p) => x > p.x - 4 * TILE && x < p.toX + 4 * TILE)) return false;
    const h = this.pickFrom([48, 54, 60]);
    const cx = x + lean, cy = g - Math.round(h * PALMS[kind].tall) + 9;
    const nuts = [[-3, 1], [2, 2], [-1, 4], [3, 0]].slice(0, this.rand(2, 4));
    let drop = null;
    if (this.rng() < COCONUT.dropChance) {
      drop = nuts.pop();
      const lx = cx + drop[0];
      let risky = false;
      for (let k = -16; k <= 16; k += 4) if (this.threatened(lx - HITBOX_W / 2 + k, g - HITBOX_H)) risky = true;
      // bonked in the middle of a jump, you drop straight down: so no spikes, pits or rivers anywhere near
      for (let k = -8; k <= 8; k++) {
        const gk = this.groundTop((c + k) * TILE);
        if (gk === null || this.tile(c + k, gk / TILE - 1) === T_SPIKE) risky = true;
      }
      if (this.rivers.some((r) => x > r.x0 - 9 * TILE && x < r.x1 + 9 * TILE)) risky = true;
      if (risky) { nuts.push(drop); drop = null; }
    }
    this.palms.push({ id: this.nextId++, x, gy: g, h, kind, cx, cy, nuts, drop });
    this.lastPalm = c;
    return true;
  }

  // Thin ice from column c, `tiles` long: flat snow all round, like the traps, so you can always
  // walk across, jump over it, or climb out and carry on
  tryPond(c) {
    const tiles = this.rand(THIN_ICE.widths[0], THIN_ICE.widths[1]);
    const mid = c + Math.floor(tiles / 2), half = Math.ceil(tiles / 2) + 5;
    if (!this.spotFits(mid, half, false, "snow", 0, () => this.ponds.push({ x0: c * TILE, x1: (c + tiles) * TILE, state: "ice" }), () => this.ponds.pop())) return false;
    this.addPond(c, tiles);
    return true;
  }

  addPond(c, tiles) {
    // (a thin ice section adds it just before building the ground under it: that ground will be at groundRow)
    const gy = this.groundTop(c * TILE) ?? this.groundRow * TILE;
    this.ponds.push({ id: this.nextId++, x0: c * TILE, x1: (c + tiles) * TILE, gy, state: "ice", frozen: [], cracked: false, cracks: [] });
  }

  // The thin ice gives way: from now on it's open icy water (for everyone)
  breakPond(p, x) {
    p.state = "water";
    p.brokeAt = this.time;
    p.breakX = clamp(x ?? (p.x0 + p.x1) / 2, p.x0 + 1, p.x1 - 2); // where it gave way (the cracks race out from here)
    Sound.play("iceBreak");
  }

  // Someone walks on thin ice: fresh cracks spread out from under their feet (and stay)
  crackPond(p, x) {
    p.cracked = true;
    if (p.cracks.some((c) => Math.abs(c.x - x) < 11)) return;
    p.cracks.push({ x, t: this.time, seed: p.id * 31 + Math.round(x) }); // (not this.rng(): that's for building the course)
  }

  // The pond (if any) under the middle of someone standing at x
  pondAt(x) {
    return this.ponds.find((p) => x >= p.x0 && x < p.x1) || null;
  }

  // ---- The enchanted forest's gift: magic bridges ----

  // A glowing bridge from x0 to x1 with its top at y (it's a platform anyone can stand on), or the one
  // that's already there. It goes first among the platforms, so you'd stand on it rather than on a river
  // log at the same height (that would carry you off and sink under you).
  addBridge(x0, x1, y) {
    const have = this.platforms.find((p) => p.kind === "bridge" && p.x < x1 && p.x + p.w > x0);
    if (have) {
      have.idle = 0;
      return have;
    }
    const bridge = { id: this.nextId++, kind: "bridge", x: x0, y, w: x1 - x0, dx: 0, t: 0, idle: 0 };
    this.platforms.unshift(bridge);
    return bridge;
  }

  // The hole column c is in (a run of columns with no ground: a pit, a river, a caved-in sinkhole),
  // as [first column, column after the last], or null if there's ground there
  holeAt(c) {
    if (c < 0 || c >= this.cols.length || this.groundTop(c * TILE) !== null) return null;
    let c0 = c, c1 = c + 1;
    const max = MAGIC_FEET.maxTiles;
    while (c0 > 0 && this.groundTop((c0 - 1) * TILE) === null && c1 - c0 < max) c0--;
    while (c1 < this.cols.length && this.groundTop(c1 * TILE) === null && c1 - c0 < max) c1++;
    return [c0, c1];
  }

  // The run of quicksand column c is part of, as [first column, column after the last]
  quickRun(c) {
    let c0 = c, c1 = c + 1;
    while (this.isQuick(c0 - 1)) c0--;
    while (this.isQuick(c1)) c1++;
    return [c0, c1];
  }

  trySink(c) {
    let size = this.bigSize(c);
    if (size === 2 && !this.sinkFits(c, 2)) size = this.rand(0, 1); // too risky here for a deadly one
    if (!this.sinkFits(c, size)) return false;
    this.addSinkhole(c, size);
    return true;
  }

  addSinkhole(c, size) {
    // (a sinkhole section adds it just before building the ground under it: that ground will be at groundRow)
    const gy = this.groundTop(c * TILE) ?? this.groundRow * TILE;
    this.sinkholes.push({ id: this.nextId++, x: c * TILE + TILE / 2 + 0.5, col: c, size, gy, state: "idle", openedAt: 0 });
  }

  // A large sinkhole caves in: the ground falls away, leaving a gap for everyone
  collapseSinkhole(s) {
    s.state = "open";
    s.openedAt = this.time;
    for (let k = -SINK.gap; k <= SINK.gap; k++) {
      this.cols[s.col + k] = new Array(ROWS).fill(T_EMPTY);
      this.quick[s.col + k] = false;
    }
  }

  // Stuck in a small or medium sinkhole: the sand keeps pouring in, but stops for a moment every so often
  sinkCalm(s) {
    const t = (this.time - s.openedAt) % SINK.period;
    return t > SINK.period - SINK.calm;
  }

  tryTrap(c, bush) {
    this.trapBush = bush; // (a trap may sit in its own bush)
    let size = this.bigSize(Math.min(c, this.col));
    if (size === 2 && !this.trapFits(c, 2)) size = this.rand(0, 1); // too risky here for a deadly one
    if (!this.trapFits(c, size)) return false;
    this.traps.push({ id: this.nextId++, x: c * TILE + TILE / 2 + 0.5, size, bush });
    return true;
  }

  // A scattered bush: flat ground under all of it (and a tile either side), nothing in the way
  // above, and it never covers spikes, saw slots, pits or other traps, so it can't hide a danger.
  tryBush(c) {
    const [w, h] = this.pickFrom(BUSH.sizes);
    const x0 = c * TILE + 2, c1 = Math.ceil((x0 + w) / TILE);
    const g = this.groundTop(c * TILE);
    if (g === null) return false;
    for (let k = c - 1; k <= c1; k++) {
      if (!this.cols[k] || this.groundTop(k * TILE) !== g || this.isQuick(k) || this.isIce(k) || this.colBiome[k] !== "prairie") return false;
      for (let r = g / TILE - Math.ceil(h / TILE) - 1; r < g / TILE; r++) if (this.tile(k, r) !== T_EMPTY) return false;
    }
    const left = x0 - TILE, right = x0 + w + TILE;
    if (this.bushes.some((bu) => bu.x0 < right + TILE && bu.x0 + bu.w > left - TILE)) return false;
    if (this.traps.some((t) => t.x > left - 2 * TILE && t.x < right + 2 * TILE)) return false;
    if (this.saws.some((s) => s.kind !== "pit" && Math.max(s.x0, s.x1) + s.r > left && Math.min(s.x0, s.x1) - s.r < right)) return false;
    if (this.portals.some((p) => right > p.x - 4 * TILE && left < p.toX + 4 * TILE)) return false;
    if (this.platforms.some((p) => right > p.x && left < p.x + p.w && p.y > g - h - TILE)) return false;
    if (this.orbs.some((o) => o.x > left - TILE && o.x < right + TILE)) return false;
    const bush = { x0, w, h, gy: g, seed: this.rng() * 100, berries: this.rng() < 0.35, torn: false };
    bush.tops = bushTops(w, h, bush.seed);
    this.bushes.push(bush);
    if (this.rng() < TRAP.inBush) this.tryTrap(Math.floor((x0 + w / 2) / TILE), bush);
    return true;
  }

  // A river from x0 to x1 (pixels), its water just below banks at gy, with its logs
  addRiver(x0, x1, gy, d) {
    let speed = RIVER.speed[0] + this.rng() * (RIVER.speed[1] - RIVER.speed[0]) * (0.5 + d * 0.5);
    // Logs and gaps that always leave a way across, with time to spare. On a wide river, the next log
    // is up and steady a good second before the one you're on reaches the near bank. On a narrow one a
    // single log does: for at least 2.5 s it's close enough to both banks to hop on and off (RIVER.hop tiles).
    const W = (x1 - x0) / TILE;
    const oneLog = (len) => { // seconds a single log is up, steady, and an easy hop from both banks
      const from = Math.max(0, W - RIVER.hop - len), to = Math.min(RIVER.hop, W - len); // where its left end can be (tiles from the near bank)
      if (to < from) return 0;
      return ((to - from) * TILE) / speed + (from === 0 ? RIVER.sink / 2 : 0) - (to === W - len ? RIVER.rise * 0.6 : 0);
    };
    const works = (len, gap) => W - len >= len + gap + (speed * (RIVER.rise + 1.2)) / TILE || oneLog(len) >= 2.5;
    let len = this.rand(RIVER.logTiles[0], RIVER.logTiles[1]), gap = this.rand(RIVER.gap[0], RIVER.gap[1]);
    while (!works(len, gap)) {
      const options = [];
      for (let l = RIVER.logTiles[0]; l <= RIVER.logTiles[1]; l++) for (let g = RIVER.gap[0]; g <= RIVER.gap[1]; g++) if (works(l, g)) options.push([l, g]);
      if (options.length) [len, gap] = this.pickFrom(options);
      else speed *= 0.85; // nothing fits at this speed: a slower current
    }
    len *= TILE;
    const spacing = len + gap * TILE;
    const visible = x1 - x0 - len + speed * RIVER.sink; // how far a log drifts from bobbing up to gone
    const n = Math.ceil(visible / spacing);
    const r = { id: this.nextId++, x0, x1, gy, wy: gy + RIVER.surface, speed, spacing, loop: n * spacing, phase: this.rng() * n * spacing };
    this.rivers.push(r);
    for (let k = 0; k < n; k++) {
      const log = { id: this.nextId++, kind: "log", river: r, k, x: x1 - len, y: gy, w: len, dx: 0, sinkY: 0, hidden: false };
      this.moveLog(log, 0);
      this.platforms.push(log);
    }
  }

  // A calm stretch, then a sign, and from there on a different biome
  newBiome() {
    this.iceBias = false;
    this.flat(4);
    this.biome = this.pickFrom(this.biomeList.filter((b) => b !== this.biome));
    this.signs.push({ x: this.col * TILE + 2, biome: this.biome });
    this.flat(8);
    const length = this.rand(BIOME_LENGTH[0], BIOME_LENGTH[1]);
    this.biomeEnd = this.col + length;
    this.biomeStart = this.col;
    this.pondTarget = this.rand(THIN_ICE.perBiome[0], THIN_ICE.perBiome[1]);
    this.addBiomeEvents(length);
  }

  // Leave, the forest's walking tree (LEAVE): it stands asleep at x, like any other tree, until someone is past it, then
  // follows them through its forest, which ends at x1 (it never leaves it)
  addLeave(x, x1) {
    this.leaveTrees.push({ id: this.nextId++, x, x1, gy: null, awake: false, state: "idle", t: 0, next: 0, leafAt: -Infinity, walk: 0, pause: 0, front: new Set(), roots: [], spikes: [], lows: [], grab: null, seed: this.rng() * 100 });
  }

  // Where leaf k of Leave's canopy sits (72 of them, in the background trees' canopy shape): it grows there, and
  // flies from there
  leaveLeaf(L, k) {
    const a = hash(k, 7) * Math.PI * 2, r = hash(k, 3) * 19;
    return { x: L.x + 2 + Math.cos(a) * r * 1.5, y: L.gy - 68 + Math.sin(a) * r * 0.75 };
  }

  // Each biome's special danger. Snow: two bears, at random spots in the biome (at least 70 m apart).
  addBiomeEvents(length) {
    // somewhere in it, a giant sleep mushroom (not in the forest itself), until the race has its one
    if (this.realmEnd === undefined && !SECRET_BIOMES.includes(this.biome) && this.sleepShroomsOn && !this.sleepPlaced) this.sleepAt = this.col + this.rand(30, Math.max(31, length - 60));
    // ...and the arcane ruins' portal (one per race too)
    if (this.realmEnd === undefined && !SECRET_BIOMES.includes(this.biome) && this.ruinsOn && !this.ruinsPlaced) this.ruinsAt = this.col + this.rand(30, Math.max(31, length - 60));
    // ...and the military camp's helicopter (one per race too)
    if (this.realmEnd === undefined && !SECRET_BIOMES.includes(this.biome) && this.campOn && !this.heliPlaced) this.heliAt = this.col + this.rand(30, Math.max(31, length - 60));
    // Leave, the forest's walking tree: near the start of 1 in 3 forest stretches on the main course (from 400 m)
    if (this.easy) return; // (Easy: no Leave, missiles, jaguars or bears)
    if (this.biome === "forest" && this.realmEnd === undefined && !this.leg && this.rng() < LEAVE.chance) {
      const sign = this.signs[this.signs.length - 1], end = this.col + length;
      const from = Math.max(sign && sign.x >= (this.col - 9) * TILE ? Math.floor(sign.x / TILE) + LEAVE.startIn : this.col, this.baseAt);
      if (from < end - 60) this.addLeave(from * TILE + TILE / 2, end * TILE);
    }
    if (this.biome === "prairie") {
      // Missiles: usually 2 (MISSILE.perBiome), spread out across the biome
      const n = Number(this.pickWeighted(MISSILE.perBiome));
      const part = length / n;
      for (let i = 0; i < n; i++) this.missileSpots.push({ col: this.col + Math.round(part * (i + 0.25 + this.rng() * 0.5)), used: false });
      return;
    }
    if (this.biome === "jungle") {
      const n = this.rand(1, 2), part = (length - 80) / n;
      for (let i = 0; i < n; i++) this.jaguarSpots.push({ col: this.col + 30 + Math.round(part * (i + 0.2 + this.rng() * 0.6)), used: false });
      return;
    }
    if (this.biome !== "snow") return;
    const last = Math.max(110, length - 140); // the chases should be over before the snow ends
    const first = this.rand(40, Math.max(40, last - 70));
    const second = this.rand(first + 70, Math.max(first + 70, last));
    for (const at of [first, second]) {
      this.bearSpots.push({ col: this.col + at, kind: this.pickFrom(["polar", "brown", "black"]), used: false });
    }
  }
}

const SECTIONS = {
  flat() {
    this.flat(this.rand(3, 6));
  },

  // The ground steps up or down.
  step() {
    const change = this.pickFrom([-2, -1, 1, 2]);
    this.groundRow = clamp(this.groundRow - change, MIN_GROUND_ROW, MAX_GROUND_ROW);
    this.flat(this.rand(2, 5));
  },

  spikes(d) {
    this.flat(2);
    if (this.biome === "ruins") { // a row of 1-10 fire turrets, with room to land after it
      this.flat(1);
      this.spikes(Number(this.pickWeighted({ 1: 2, 2: 3, 3: 3, 4: 3, 5: 2, 6: 2, 7: 1, 8: 1, 9: 1, 10: 1 })));
      this.flat(this.rand(5, 7), false);
      return;
    }
    if (this.biome === "jungle") {
      // Either a wide thorn bush (with a run-up to jump it), or one or two very tall bamboo stakes
      if (this.rng() < 0.5) {
        this.flat(2);
        this.spikes(this.rand(JUNGLE.thornWidths[0], JUNGLE.thornWidths[1] - (d < 0.3 ? 1 : 0)));
      } else {
        const tall = this.pickFrom(JUNGLE.bambooHeights);
        const pair = this.rng() < 0.4; // a shorter one next to it
        this.spikes(pair ? 2 : 1, pair ? this.shuffleTwo(tall, this.pickFrom(JUNGLE.bambooHeights.slice(0, 2))) : [tall]);
      }
      this.flat(this.rand(8, 9), false); // room to land
      return;
    }
    const clusters = this.rand(1, 2);
    for (let i = 0; i < clusters; i++) {
      // Ice spikes come in longer rows: anywhere from 1 to 5 tiles, so you never know what's next
      // Cactuses are much taller, so they only come one or two at a time
      const n = this.biome === "snow" ? this.pickWeighted({ 1: 1, 2: 2, 3: 4, 4: 4, 5: 2 + d * 2 }) | 0
        : this.biome === "desert" ? this.pickWeighted({ 1: 3, 2: 2 }) | 0
        : this.rand(1, 2 + Math.round(d * 2));
      this.spikes(n);
      this.flat(this.biome === "desert" ? this.rand(8, 10) : this.rand(7 - Math.round(d * 2), 8), false); // room to land a full jump (less later on), never icy
    }
  },

  // A pit. The far side may be one tile higher or lower.
  gap(d) {
    this.flat(2);
    this.empty(this.rand(2, 3 + Math.round(d * 2)));
    if (this.rng() < 0.4) {
      this.groundRow = clamp(this.groundRow + this.pickFrom([-1, 1]), MIN_GROUND_ROW, MAX_GROUND_ROW);
    }
    this.flat(3, false); // a landing you can stop on
  },

  // A wide pit with floating platforms to hop across.
  floating(d) {
    this.flat(2);
    const count = this.rand(2, 3);
    for (let i = 0; i < count; i++) {
      this.empty(this.rand(2, 3 + Math.round(d)));
      const w = this.rand(2, 4);
      this.addPlatform("static", this.col, this.groundRow - this.rand(0, 2), w);
      this.empty(w);
    }
    this.empty(this.rand(2, 3));
    this.flat(3, false); // a landing you can stop on
  },

  // A wide pit with a platform sliding back and forth across it.
  moving(d) {
    this.flat(2);
    const gap = this.rand(7, 10);
    const start = this.col;
    const w = 3;
    this.empty(gap);
    this.addPlatform("move", start, this.groundRow, w, {
      x0: start * TILE,
      x1: (start + gap - w) * TILE,
      period: this.biome === "ruins" ? ELEC.movePeriod : 3.2 - d, // (the ruins': quick, so a ride across is short)
      phase: this.rng(),
    });
    this.flat(3, false); // a landing you can stop on
  },

  // Platforms that crumble a moment after you land on them.
  falling() {
    this.flat(2);
    const count = this.rand(3, 4);
    for (let i = 0; i < count; i++) {
      this.empty(2);
      this.addPlatform("fall", this.col, this.groundRow - this.rand(0, 1), 4, this.biome === "forest" ? { snap: true } : {}); // (the forest's rotten branches snap instead of falling)
      this.empty(4);
    }
    this.empty(2);
    this.flat(3, false); // a landing you can stop on
  },

  // Two routes: the low road is a long spiky stretch. A portal on a high
  // ledge at the start skips straight to the end of it.
  portal(d) {
    this.iceBias = false; // its low road needs tight hops: never on ice
    this.flat(3);
    const start = this.col;
    const ledgeRow = this.groundRow - 4;
    this.addPlatform("static", start, ledgeRow, 3);
    const entrance = { x: (start + 1) * TILE, y: ledgeRow * TILE - 16, w: 8, h: 16 };

    this.flat(4);
    for (let i = 0; i < 3; i++) {
      if (this.biome === "desert") { // one tall cactus at a time, with room to land
        this.spikes(1);
        this.flat(this.rand(6, 7));
      } else {
        this.spikes(this.rand(2, 3));
        this.flat(this.rand(4, 5)); // tight: you need short hops here
      }
      if (i === 1) {
        this.empty(this.rand(3, 3 + Math.round(d)));
        this.flat(2);
      }
    }
    this.flat(5);

    const exit = { x: (this.col - 3) * TILE, y: this.groundRow * TILE - 16 };
    entrance.toX = exit.x;
    entrance.toY = exit.y;
    this.portals.push(entrance);
    this.exits.push(exit);
  },

  // One or two spiked maces swinging on chains from bolts in the sky. The ball
  // sweeps through at running height, so time your run (or jump over it).
  // A block that fires spikes in 4 diagonal directions. It can sit on the
  // ground, float at head height (jump over it) or hang higher up (run under it).
  shooter(d) {
    if (this.biome === "forest") return this.floatingShooters(d, 1);
    const height = this.pickFrom([1, 1, 2, 3, 4, 5, 6]); // tiles above the ground
    // Its downward spikes land further out the higher it is: leave room to wait on either side
    this.flat(Math.max(4, height + 4));
    const row = this.groundRow - height;
    const col = this.col;
    this.column(this.groundRow)[row] = T_SHOOTER;
    this.shooters.push({
      col,
      row,
      x: col * TILE + TILE / 2,
      y: row * TILE + TILE / 2,
      period: (2.1 + this.rng() * 0.7 - d * 0.4) * this.pace, // each shooter fires at its own pace
      phase: this.rng(),
      eye: this.biome === "ruins", // (in the ruins: a laser eye-stone)
    });
    this.flat(Math.max(6, height + 5));
  },

  // The way into the arcane ruins: a portal of stacked rocks, switched off, its button in the ground under it
  // The ruins' laser sword: an arch over flat ground, room for its blade's sweep and the arch's pillars
  laserSword() {
    const side = Math.ceil((this.swordReach() + 14) / TILE);
    this.flat(side + 2, false);
    const x = this.col * TILE + TILE / 2, L = LASER_SWORD;
    this.flat(side + 3, false);
    this.laserSwords.push({ id: this.nextId++, x, gy: this.groundRow * TILE, period: L.period[0] + this.rng() * (L.period[1] - L.period[0]), phase: this.rng() });
  },

  // The ruins' laser gate: two emitters on flat ground, the laser between them
  laserGate() {
    const G = LASER_GATE, w = this.rand(G.width[0], G.width[1]);
    this.flat(3, false);
    const x0 = this.col * TILE + 4;
    this.flat(w + 1, false);
    this.laserGates.push({ id: this.nextId++, x0, x1: x0 + w * TILE + TILE, gy: this.groundRow * TILE, rhythm: G.rhythm[0] + this.rng() * (G.rhythm[1] - G.rhythm[0]), phase: this.rng(), sway: G.sway[0] + this.rng() * (G.sway[1] - G.sway[0]), swayPhase: this.rng(), vertical: this.rng() < G.vertical });
    this.flat(3, false);
  },

  // The ruins' rune tile: one ground tile with a crack of blue light in it, room either side (you can be thrown 7 tiles)
  runeTile() {
    this.flat(7, false);
    const kinds = Object.keys(RUNE_TILE.kinds);
    this.runeTiles.push({ id: this.nextId++, x: this.col * TILE, gy: this.groundRow * TILE, kind: kinds[Math.floor(this.rng() * kinds.length)], state: "idle", t: 0 });
    this.flat(8, false);
  },

  // The ruins' lightning mortar (placed by addSection, one at a time): on flat ground, with room round it
  mortar() {
    this.flat(6, false);
    const [x0, x1] = this.realmEnd !== undefined || !this.mortarStretch ? [-Infinity, Infinity] : [this.mortarStretch[0], Math.max(this.mortarStretch[1], (this.col + 30) * TILE)]; // (in the ruins: the whole way)
    this.mortars.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, phase: this.rng(), x0, x1 });
    this.flat(7, false);
  },

  // The ruins' storm engine: on flat ground (its balls drift about, so it needs room round it)
  storm() {
    this.flat(7, false);
    this.storms.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, period: STORM.period[0] + this.rng() * (STORM.period[1] - STORM.period[0]), phase: this.rng() });
    this.flat(8, false);
  },

  // The ruins' biome portals: a forced one (a clean gateway on the path: running through it takes you in; the ruins
  // behind it is calm, as no one runs there) or an optional one (a small ring floating a jump up: jump in and make it
  // through its stretch for more time on your clock)
  biomeGate(forced) {
    let L = this.rand(RUINS.legLength[0], RUINS.legLength[1]);
    const biome = this.legBiomes ? (forced ? this.legBiomes[0] : this.legBiomes[1]) : this.pickFrom(BIOMES); // (the main course's: any biome)
    if (!forced && this.realmEnd !== undefined) { // (it, its stretch and the calm where you come out have to fit before the exit: a shorter stretch if need be, or none)
      L = Math.min(L, Math.floor(this.realmEnd / TILE) - 8 - (this.col + 8) - 20);
      if (L < 8) return this.flat(4, false);
    }
    this.flat(4, false);
    const g = { id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, biome, forced, L, leg: null };
    this.biomeGates.push(g);
    if (forced) { // (no one runs the ruins behind it: calm, and you come back out somewhere along here)
      this.flat(L + 16, false);
      if (this.realmEnd !== undefined) this.optionalAt = this.col + this.rand(RUINS.optionalAfter[0], RUINS.optionalAfter[1]);
      return;
    }
    // (an optional one: the ruins carry on as usual for anyone who runs past it, with a calm patch where its stretch lets you out)
    this.flat(4, false);
    g.landCol = Math.floor(g.x / TILE) + 3 + L;
    this.landingFor = g;
  },

  ruinsGate() {
    this.flat(16, false);
    this.ruinsGates.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, state: "off", presses: 0, openedAt: null, realm: null, burstAt: -9, brokenAt: -9 });
    this.flat(20, false);
  },

  // The ruins': a gear laser on a carved post, with flat ground where its beams land on either side
  gearLaser() {
    const G = GEAR_LASER, h = this.rand(G.heights[0], G.heights[1]), reach = h + 3;
    if (this.groundRow < h + 2) this.groundRow = Math.min(MAX_GROUND_ROW, h + 2); // (a tall one: the ground steps down so its gear stays on screen)
    this.flat(reach, false);
    const gy = this.groundRow * TILE;
    this.gearLasers.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy, cy: gy - h * TILE, fast: this.rng() < G.fastChance, phase: this.rng() });
    this.flat(reach + 1, false);
  },

  // The way into the enchanted forest: a giant sleep mushroom, with flat ground all round it
  sleepShroom() {
    this.flat(14, false);
    this.sleepShrooms.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, seed: this.rng(), forest: null });
    this.flat(16, false);
  },

  // The forest's: a big mushroom dropping spores (red: faster, blue: jump higher, green: poison, pink: float)
  sporeShroom() {
    this.flat(3);
    this.sporeShrooms.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, kind: this.pickFrom(SPORES.kinds), seed: this.rng(), lean: this.rng() < 0.5 ? -1 : 1 });
    this.flat(4);
  },

  // The forest's: a wide gap with 2-4 bouncy mushrooms growing up out of it on long twisting stems. Each is
  // placed so an ordinary bounce off the one before (or a jump off the bank) always reaches it, even at the
  // worst point of its sway, with room to spare
  bouncy() {
    this.iceBias = false;
    this.flat(4, false);
    const B = BOUNCY, gy = this.groundRow * TILE, x0 = this.col * TILE;
    // how far a runner carries going up at v and coming down dy higher than they started (pixels)
    const reach = (v, dy) => PHYSICS.runSpeed * (v + Math.sqrt(Math.max(0, v * v - 2 * PHYSICS.gravity * dy))) / PHYSICS.gravity;
    const n = this.rand(B.count[0], B.count[1]);
    let x = x0, prev = { h: 0, amp: 0, rotten: false };
    for (let i = 0; i < n; i++) {
      let dist = i === 0 ? this.rand(B.edge[0], B.edge[1]) : this.rand(B.spacing[0], B.spacing[1]);
      let h = this.rand(B.heights[0], B.heights[1]);
      // (never right after a rotten one, or another swaying one: you wait on the one before, bouncing on the spot)
      const sway = i > 0 && !prev.rotten && !prev.amp && this.rng() < B.swayChance;
      const amp = sway ? this.rand(B.swayAmp[0], B.swayAmp[1]) : 0;
      const v = i === 0 ? PHYSICS.jumpSpeed : B.bounce, room = 10;
      // a swaying one (or the one after it) only has to come in reach as it swings your way, for a good part of its swing
      const give = (amp + prev.amp) * B.swayReach;
      while (h > B.heights[0] && dist - give > reach(v, h - prev.h) - room) h -= 2;
      dist = Math.min(dist, Math.floor(reach(v, h - prev.h) - room + give));
      dist = Math.max(dist, B.capW + 2 + amp + prev.amp); // (and never so close that two caps bump into each other mid-swing)
      x += dist;
      const m = { id: this.nextId++, x0: x, y: gy - h, amp, period: this.rand(B.swayPeriod[0] * 10, B.swayPeriod[1] * 10) / 10, phase: this.rng(), rotten: this.rng() < B.rotChance, seed: this.rng() * 100, bouncedAt: -9 };
      this.bouncies.push(m);
      prev = { h, amp, rotten: m.rotten };
    }
    this.empty(Math.ceil((x + this.rand(B.edge[0], B.edge[1]) - x0) / TILE));
    this.flat(4, false); // a landing you can stop on
  },

  // The forest's: an alive tree, on open, flat ground (room to stop short of its root, and to run past)
  aliveTree() {
    this.iceBias = false;
    this.flat(FOREST.treeRoom[0], false); // (room to stop short of its root once the ground cracks: you notice it 5 tiles out)
    this.trees.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, seed: this.rng() * 100, state: "idle", t: 0, cool: 0, used: false });
    this.flat(FOREST.treeRoom[1], false);
  },

  // The forest's: a Mushroom Lobber on open, flat ground (it lobs little mushrooms at whoever comes near)
  lobber() {
    this.iceBias = false;
    this.flat(FOREST.lobberRoom[0], false); // (it's harmless to touch: its lobs are what you dodge, from anywhere near)
    this.lobbers.push({ id: this.nextId++, x: this.col * TILE + TILE / 2, gy: this.groundRow * TILE, dir: -1, t: 0, squash: 9, seed: this.rng() });
    this.flat(FOREST.lobberRoom[1], false);
  },

  // The forest's: a stack of floating shooters, each drifting its own way
  shooterStack(d) {
    this.floatingShooters(d, this.rand(FOREST.stack[0], FOREST.stack[1]));
  },

  // A spinning saw blade. Sizes and speeds are random (a little faster later on), and
  // like the maces there may be two in a row later. The speed ranges were measured to
  // always leave a way through (see the README).
  saw(d) {
    this.flat(3, false);
    const count = d > 0.4 && this.rng() < 0.5 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const r = this.pickFrom(SAW.sizes);
      const gy = this.groundRow * TILE;
      const kind = this.pickWeighted({ slot: 3, rail: 2, pit: 2 });
      const saw = { kind, r, gy, phase: this.rng(), spinDir: this.rng() < 0.5 ? -1 : 1 };
      if (this.biome === "forest") saw.breaks = this.rng() < FOREST.sawBreaks; // (it'll break loose and roll at you)
      if (kind === "slot") {
        // slides left and right in a slot cut into the ground: only its top half shows
        const len = this.rand(3, 8) * TILE; // how far it slides
        const x0 = this.col * TILE + r;
        this.flat(Math.ceil((len + 2 * r) / TILE) + 1, false);
        Object.assign(saw, { x0, x1: x0 + len, y0: gy + 1, y1: gy + 1, period: (1.6 + this.rng() * 1.2 + len / 80 - d * 0.2) * this.pace });
      } else if (kind === "rail") {
        // goes up and down a rail: from sunk in the ground (jump it) up high into the air (run under it).
        // On the way it sweeps right through where a jump takes you, so jumping isn't always safe.
        const x = this.col * TILE + TILE * 2;
        this.flat(4, false);
        const top = this.rand(Math.min(44, r + 30), 44); // how high its center rises above the ground
        Object.assign(saw, { x0: x, x1: x, y0: gy + 1, y1: gy - top, period: (1.5 + this.rng() * 1.1 - d * 0.2) * this.pace });
      } else {
        // rises up out of a pit and sinks back down: jump across while it's down
        const x = this.col * TILE + TILE * 2;
        this.empty(4);
        Object.assign(saw, { x0: x, x1: x, y0: VIEW_H + r + 2, y1: gy - 40, period: (2.2 + this.rng() * 1.0 - d * 0.2) * this.pace });
      }
      this.saws.push(saw);
      this.flat(i + 1 < count ? 12 : 3, false); // room to stop safely between two saws
    }
  },

  // Bear traps lying in the grass: one, or later two in a row. Small and medium ones hold you
  // for a moment; large ones (only after 400 m) kill.
  // (5+ tiles of flat ground on each side of every trap, so it can always be jumped over)
  trap(d) {
    this.flat(6, false);
    const count = d > 0.4 && this.rng() < 0.4 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      this.addTrap(this.col, null);
      this.flat(i + 1 < count ? 9 : 6, false);
    }
  },

  // A few bushes to hide in. Each one might have a trap hidden inside (TRAP.inBush).
  bush() {
    this.flat(3, false);
    for (let i = this.rand(1, 3); i > 0; i--) {
      const [w, h] = this.pickFrom(BUSH.sizes);
      const bush = { x0: this.col * TILE + 2, w, h, gy: this.groundRow * TILE, seed: this.rng() * 100, berries: this.rng() < 0.35, torn: false };
      bush.tops = bushTops(w, h, bush.seed);
      bush.wantsTrap = this.rng() < TRAP.inBush; // put in later (scatter), once there's room around it to check
      this.bushes.push(bush);
      this.flat(Math.ceil((w + 4) / TILE) + this.rand(1, 4), false);
    }
  },

  mace(d) {
    this.flat(6);
    const count = d > 0.4 && this.rng() < 0.5 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      // These ranges were measured to always leave a gap to run through:
      // longer chains and faster swings quickly become impossible.
      const length = this.rand(38, 55);
      this.maces.push({
        x: this.col * TILE + TILE / 2,
        y: this.groundRow * TILE - 9 - length,       // ball passes at body height
        length,
        amplitude: (55 + this.rng() * 20) * Math.PI / 180,
        period: (1.9 + this.rng() * 1.3 - d * 0.1) * this.pace, // each mace swings at its own speed
        phase: this.rng(),
        spin: (this.rng() < 0.5 ? -1 : 1) * (3 + this.rng() * 4),
        breaks: this.biome === "forest" && this.rng() < FOREST.maceBreaks, // (its vine will snap and fling it at you)
      });
      this.flat(i + 1 < count ? 18 : 12); // room to stop safely between two maces (even if the next section starts with one)
    }
  },

  // ---- Snow only ----

  // A slippery stretch of ice. Later on there may be spikes in the middle of it.
  ice(d) {
    this.flat(2);
    this.flat(this.rand(9, 15), true);
    if (d > 0.3 && this.rng() < 0.6) {
      for (let i = this.rand(1, 3); i > 0; i--) this.column(this.groundRow, true)[this.groundRow - 1] = T_SPIKE;
      this.flat(this.rand(9, 13), true); // room to land and slide
    }
    this.flat(2);
  },

  // A snowy rock ledge overhead with icicles under it. Get close and they shake, then drop.
  icicles() {
    this.flat(4);
    const ledgeRow = this.groundRow - 5; // its underside is 4 tiles up: you can walk under the icicles
    const width = this.rand(4, 7);
    for (let i = 0; i < width; i++) {
      this.column(this.groundRow, this.iceBias)[ledgeRow] = T_GROUND;
      if (i % 2 === 1 || (i === 0 && this.rng() < 0.5)) {
        this.icicles.push({ id: this.nextId++, x: (this.col - 1) * TILE + 1, y: (ledgeRow + 1) * TILE, len: this.rand(10, 13) });
      }
    }
    this.flat(5);
  },

  // A long open stretch. When you get close, a snowball comes rolling at you from the far end, growing as it rolls.
  snowball() {
    this.flat(this.rand(16, 22));
    this.snowballSpots.push({ id: this.nextId++, x: (this.col - 2) * TILE });
    this.flat(2);
  },

  // ---- Desert only ----

  // A sinkhole or two: little holes in the sand that open up when you step too close
  // (with flat ground all round, so you can always jump over them or out of them)
  sinkhole(d) {
    this.flat(SINK.gap + 6, false);
    const count = d > 0.4 && this.rng() < 0.4 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const size = this.bigSize(this.col);
      this.pending.push({ kind: "sink", c: this.col, size });
      this.flat(i + 1 < count ? 2 * SINK.gap + 9 : SINK.gap + 6, false);
    }
  },

  // Jungle: a giant flytrap in the open, with room in front to bait it and room behind to land
  flytrap() {
    this.iceBias = false;
    this.flat(11, false);
    this.pending.push({ kind: "flytrap", c: this.col });
    this.flat(11, false);
  },

  // Jungle: an ancient turret buried in open ground, with room to dodge its arrows where they fly:
  // in front of one that rises up ahead of you, after one that rises up behind you
  turret() {
    this.iceBias = false;
    const dir = this.rng() < 0.5 ? -1 : 1;
    this.flat(dir < 0 ? 26 : 3, false);
    this.addTurret(this.col, dir);
    this.flat(dir < 0 ? 3 : 30, false);
  },

  // Jungle: a river too wide to jump. Hop across on the drifting logs, or the current carries you back.
  river(d) {
    this.iceBias = false;
    this.flat(5);
    const [a, b] = RIVER.widths[this.pickFrom(["small", "medium", "big"])];
    const x0 = this.col * TILE, gy = this.groundRow * TILE;
    this.empty(this.rand(a, b));
    const x1 = this.col * TILE;
    this.flat(5);
    this.addRiver(x0, x1, gy, d);
  },

  // A patch of thin ice over a pond, with flat snow all round
  thinIce() {
    this.iceBias = false;
    this.flat(6, false);
    const tiles = this.rand(THIN_ICE.widths[0], THIN_ICE.widths[1]);
    this.pending.push({ kind: "pond", c: this.col, tiles });
    this.flat(tiles + 6, false);
  },

  // A pit of quicksand: step in and you sink. Spam jump to pull yourself out (or jump over it).
  quicksand(d) {
    this.flat(3);
    const width = this.rand(3, 5 + Math.round(d));
    for (let i = 0; i < width; i++) { this.column(this.groundRow); this.quick[this.col - 1] = true; }
    this.flat(4);
  },

  // A long open stretch. When you get close, a tumbleweed comes bouncing at you.
  tumbleweed() {
    this.flat(this.rand(16, 22));
    this.tumbleSpots.push({ id: this.nextId++, x: (this.col - 2) * TILE });
    this.flat(2);
  },

  // A floating orb that swaps the two players' positions. You have to jump
  // to reach it, so the player in front can choose to run underneath.
  orb() {
    this.flat(4);
    // Some orbs are freeze orbs in disguise: only the arrows in the middle are flipped
    const roll = this.rng();
    // On your own, swap / freeze / lightning / hand orbs would do nothing (or nothing good): only dashes
    const soloTotal = WIND.chance + DASH.chance + DRONE.chance; // (on your own, the drone saves you from pits)
    let kind = this.solo ? (roll < WIND.chance / soloTotal ? "wind" : roll < (WIND.chance + DASH.chance) / soloTotal ? "dash" : "drone")
      : roll < WIND.chance ? "wind"
      : roll < WIND.chance + DASH.chance ? "dash"
      : roll < WIND.chance + DASH.chance + ZAP.chance ? "zap"
      : roll < WIND.chance + DASH.chance + ZAP.chance + HAND.chance ? "hand"
      : roll < WIND.chance + DASH.chance + ZAP.chance + HAND.chance + DRONE.chance ? "drone"
      : this.rng() < FREEZE_CHANCE ? "freeze" : "swap";
    // each biome's own orbs: monsoon or monkey (jungle), snowstorm or snowball (snow), sandstorm or firehawk (desert)
    if (this.biome === "jungle") {
      const r = this.rng();
      if (r < MONSOON.chance) kind = "monsoon";
      else if (r < MONSOON.chance + MONKEY.chance) kind = "monkey";
    }
    if (this.biome === "snow") {
      const r = this.rng();
      if (r < SNOWSTORM.chance) kind = "snowstorm";
      else if (r < SNOWSTORM.chance + SNOWBALL.chance) kind = "snowball";
    }
    if (this.biome === "desert") {
      const r = this.rng();
      if (r < SANDSTORM.chance) kind = "sandstorm";
      else if (r < SANDSTORM.chance + FIREHAWK.chance) kind = "firehawk";
    }
    if (this.biome === "ruins") { // the ruins' own: the laser gun and the blackout (the only ones in a ruins trip)
      const r = this.rng();
      if (this.realmEnd !== undefined) kind = r < BLACKOUT.tripChance ? "blackout" : "laser";
      else if (r < LASER_GUN.chance) kind = "laser";
      else if (r < LASER_GUN.chance + BLACKOUT.chance) kind = "blackout";
    }
    if (this.biome === "forest") { // the forest's own: the mushroom orb and the reverse orb (the only ones in the dream forest)
      const r = this.rng();
      if (this.realmEnd !== undefined) kind = r < REVERSE.dreamChance ? "reverse" : "mushroom";
      else if (r < MUSHROOM_ORB.chance) kind = "mushroom";
      else if (r < MUSHROOM_ORB.chance + REVERSE.chance) kind = "reverse";
    }
    this.orbs.push({ x: this.col * TILE, y: this.groundRow * TILE - 32, w: 8, h: 8, used: false, kind });
    this.lastOrbCol = this.col;
    this.flat(6);
  },
};
