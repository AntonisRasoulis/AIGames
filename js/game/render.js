// Drawing. The game is drawn small (pixel-art size) onto a hidden canvas,
// then enlarged onto the real canvas so the pixels stay sharp. Text is drawn
// after enlarging so it stays crisp too.

const Renderer = (() => {
  const GRID_W = VIEW_W * 2 + DIVIDER, GRID_H = VIEW_H * 2 + DIVIDER;
  const STACK_H = VIEW_H * 4 + DIVIDER * 3; // (v8.33, owner: 3 and 4 players stacked one above the other "like books": the tallest picture)
  const PIXEL_FONT = '"Press Start 2P", monospace';
  const cams = [0, 0, 0, 0];
  let sprites, buffer, b, poisonCopy;

  function init() {
    sprites = buildSprites();
    buffer = makeCanvas(GRID_W, STACK_H);
    b = buffer.getContext("2d");
    b.imageSmoothingEnabled = false; // keep rotated sprites (the hand) pixel-sharp
    poisonCopy = makeCanvas(VIEW_W, VIEW_H);
  }

  function resetCameras(x) {
    cams.fill(x - VIEW_W * 0.35);
  }

  // (a swap orb: the two runners' cameras swap too)
  function swapCameras(i = 0, j = 1) {
    [cams[i], cams[j]] = [cams[j], cams[i]];
  }

  // Where each runner's view goes (game pixels) and how big the whole picture is: 1 player, one view; 2, one above the
  // other; 3, Red and Blue on top and Green alone in the bottom middle (v7.64); 4, a 2 x 2 grid (Red, Blue on top; Green,
  // Yellow below). Every view is the same full size, so with 3 or
  // 4 everyone sees just as far ahead (the picture is wider, and shrunk to fit)
  function layout(n) {
    const X = VIEW_W + DIVIDER, Y = VIEW_H + DIVIDER;
    if (n <= 1) return { w: VIEW_W, h: VIEW_H, views: [{ x: 0, y: 0 }] };
    if (n === 2) return { w: VIEW_W, h: GRID_H, views: [{ x: 0, y: 0 }, { x: 0, y: Y }] };
    // 3 and 4 (v8.33): stacked one above the other, like books on a shelf, each full size (Red, Blue, Green, Yellow)
    return { w: VIEW_W, h: VIEW_H * n + DIVIDER * (n - 1), views: Array.from({ length: n }, (_, i) => ({ x: 0, y: i * Y })) };
  }

  function render(ctx, world, dt) {
    const L = layout(world.players.length);
    b.fillStyle = "#1b1b2f"; // (the gaps between the views)
    b.fillRect(0, 0, L.w, L.h);
    for (let i = 0; i < world.players.length; i++) {
      const r = L.views[i];
      const p = world.players[i];
      const target = p.x - VIEW_W * 0.35;
      cams[i] += (target - cams[i]) * Math.min(1, dt * 6);
      let camX = Math.round(Math.max(-8, cams[i]));
      // the ground shaking where a saw slams down (only if it's on this screen)
      if (world.quakes.some((q) => (q.level || world.level) === (p.realm || world.level) && Math.abs(q.x - (camX + VIEW_W / 2)) < VIEW_W * 0.6)) camX += (Math.random() < 0.5 ? -1 : 1) * (2 + Math.floor(Math.random() * 2));
      for (const bm of world.nukeBooms) { // a nuke going off: the whole screen shaking hard, two screens round it
        const d = Math.abs(bm.x - (camX + VIEW_W / 2));
        if (bm.level === (p.realm || world.level) && d < VIEW_W * NUKE.reach && bm.t < NUKE.shake) camX += Math.round((Math.random() - 0.5) * 2 * NUKE.shakeAmp * (1 - bm.t / NUKE.shake) * (1 - d / (VIEW_W * NUKE.reach) * 0.5));
      }
      if (p.realm && p.realm.biome === "ruins") { // the ruins shaking as they come down
        const left = Game.ruinsLeft(p.realm, p);
        if (left <= RUINS.collapse[2] || (left <= RUINS.collapse[1] && Math.random() < 0.08)) camX += Math.random() < 0.5 ? -1 : 1;
      }

      b.save();
      b.translate(r.x, r.y);
      b.beginPath();
      b.rect(0, 0, VIEW_W, VIEW_H);
      b.clip();
      // Each player sees their own course: the main one, or the enchanted forest they're in
      const course = p.realm || world.level;
      const mine = (list) => list.filter((e) => (e.level || world.level) === course);
      const view = Object.assign(Object.create(world), { level: course, sawBits: mine(world.sawBits), wisps: mine(world.wisps), quakes: mine(world.quakes), builtPortals: mine(world.builtPortals), stormBalls: mine(world.stormBalls), blasts: mine(world.blasts), mortarBombs: mine(world.mortarBombs), booms: mine(world.booms), mushroomThrows: world.mushroomThrows.filter((m) => (m.p.realm || world.level) === course), laserShots: mine(world.laserShots), nukes: mine(world.nukes), nukeBooms: mine(world.nukeBooms), towerShots: mine(world.towerShots), grenades: mine(world.grenades), gasClouds: mine(world.gasClouds), trucks: mine(world.trucks), airstrikes: mine(world.airstrikes) });
      if (p.realm) Object.assign(view, { inForest: true, monsoon: null, bullets: [], thrownGuns: [], missiles: [], bears: [], jaguars: [], decoys: [], arrows: [], vultures: [], sticks: [], burns: [] });
      for (const k of ["drones", "bolts", "hands", "roots", "monkeys", "warps", "grapples", "vines", "thrownSnowballs", "hawks"]) view[k] = mine(world[k] || []); // (powers: on whichever course they were used)
      drawView(view, p, world.players.filter((q) => q !== p && q.realm === p.realm && !q.dream), camX); // (everyone else on this course shows as a ghost)
      drawDream(p, camX, world.time);
      drawNukeFlash(view, p, camX, r); // (a nuke going off on this screen: a white flash; radiated and dizzy: fog)
      if (Game.blackoutDark(course, world.time)) drawBlackout(r.x, r.y, camX, world, course); // (the ruins' power cut: pitch black)
      const dark = Math.max(Game.tripDark(p), Game.flightDark(p)); // (the aurora taking you across, or flying into or out of the camp: the screen fading out and back)
      if (dark > 0) { b.fillStyle = `rgba(6, 14, 18, ${dark})`; b.fillRect(0, 0, VIEW_W, VIEW_H); }
      if (p.warpFlash > 0) { b.fillStyle = `rgba(234, 255, 248, ${p.warpFlash * 2.4})`; b.fillRect(0, 0, VIEW_W, VIEW_H); } // (through a biome portal: a flash of light)
      b.restore();
      if (p.poison > 0) drawPoison(r.x, r.y, p.poison, world.time, p.poisonMax, p.poisonLethal);
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(buffer, 0, 0, L.w, L.h, 0, 0, L.w * SCALE, L.h * SCALE);
    drawText(ctx, world, L);
  }

  // ---- The forest's reverse orb: three purple sparkle trails swirling round you, and a hypnosis spiral spinning over your
  // head (chosen S2: just the spiral line, no disc) while your controls are turned round ----
  function drawReversed(p, camX, time) {
    const cx = p.x + HITBOX_W / 2 - camX, cy = p.y + HITBOX_H / 2;
    for (let i = 0; i < 3; i++) {
      const a0 = time * 4 + i * 2.09;
      for (let k = 0; k < 8; k++) { const a = a0 - k * 0.22; P(k === 0 ? "#ffffff" : k < 3 ? "#e0a0ff" : "#9a4ae0", cx + Math.cos(a) * 9, cy + Math.sin(a) * 7, 1, 1, 1 - k / 9); }
    }
    if (p.reversed < 1.5 && Math.floor(time * 10) % 2) return; // (blinking fast as it wears off)
    const sx = Math.round(cx), sy = Math.round(p.y) - 9, R = 5.6;
    for (const shadow of [true, false]) for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
      const d = Math.hypot(dx, dy), a = Math.atan2(dy, dx) + time * 5;
      if (d > R) continue;
      const band = ((a / (Math.PI * 2) + d * 0.32) % 1 + 1) % 1; // (one line coiling in, turning)
      if (band >= 0.34) continue;
      if (shadow) P("#1a0a2a", sx + dx, sy + dy + 1, 1, 1, 0.7);
      else P(d < 2.5 ? "#ffffff" : "#e0a0ff", sx + dx, sy + dy);
    }
  }

  // ---- The ruins' blackout: pitch black, but for a circle of light round each runner on this course (bigger round
  // whoever grabbed it), and the lasers and the ruins' teal and blue lights, which light up a little patch round them.
  // Worked out on the finished picture: a pixel lights up if it's teal or blue and bright, then the light spreads a few
  // pixels (in 2 x 2 cells, three blurs) ----
  // (it's done on a canvas of its own: reading the picture back off the main one would make every later frame draw slower)
  let blackoutCells = null, blackoutCanvas = null, bk = null;
  function drawBlackout(x0, y0, camX, world, course) {
    const W = VIEW_W, H = VIEW_H, CW = W >> 1, CH = H >> 1;
    if (!blackoutCanvas) { blackoutCanvas = makeCanvas(W, H); bk = blackoutCanvas.getContext("2d", { willReadFrequently: true }); }
    bk.clearRect(0, 0, W, H);
    bk.drawImage(buffer, x0, y0, W, H, 0, 0, W, H);
    const img = bk.getImageData(0, 0, W, H), px = img.data;
    if (!blackoutCells) blackoutCells = [new Float32Array(CW * CH), new Float32Array(CW * CH)];
    const [a1, a2] = blackoutCells;
    a1.fill(0);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { // the glowing teal and blue
      const k = (y * W + x) * 4, r = px[k], g = px[k + 1], bl = px[k + 2];
      if ((g > 150 && bl > 120 && r < 160) || (bl > 190 && r < 140 && g > 100)) a1[(y >> 1) * CW + (x >> 1)] += 0.25;
    }
    for (let pass = 0; pass < 3; pass++) { // its light spreading out a little (a box blur, across then down, never dimmer than it was)
      for (let y = 0; y < CH; y++) { const r = y * CW; for (let x = 0; x < CW; x++) a2[r + x] = (a1[r + x] + (x > 0 ? a1[r + x - 1] : 0) + (x < CW - 1 ? a1[r + x + 1] : 0)) / 3; }
      for (let y = 0; y < CH; y++) { const r = y * CW; for (let x = 0; x < CW; x++) { const v = (a2[r + x] + (y > 0 ? a2[r - CW + x] : 0) + (y < CH - 1 ? a2[r + CW + x] : 0)) / 3 * 1.4; if (v > a1[r + x]) a1[r + x] = v; } }
    }
    const bo = world.blackout, lights = world.players.filter((p) => !p.caught && (p.realm || Game.world.level) === course && !p.dead)
      .map((p) => ({ x: p.x + HITBOX_W / 2 - camX, y: p.y + HITBOX_H / 2, R: bo && p === bo.owner ? BLACKOUT.ownLight : BLACKOUT.light }));
    for (let y = 0; y < H; y++) {
      const row = (y >> 1) * CW;
      for (let x = 0; x < W; x++) {
        let L = a1[row + (x >> 1)] * BLACKOUT.glow;
        if (L >= 1) continue;
        for (const l of lights) { const dx = x - l.x, dy = y - l.y, d2 = dx * dx + dy * dy; if (d2 < l.R * l.R) { L = 1; break; } if (d2 < (l.R + 2) * (l.R + 2) && L < 0.45) L = 0.45; }
        if (L >= 1) continue;
        const k = (y * W + x) * 4, M = 1 - L;
        px[k] = px[k] * L + 3 * M; px[k + 1] = px[k + 1] * L + 4 * M; px[k + 2] = px[k + 2] * L + 6 * M;
      }
    }
    bk.putImageData(img, 0, 0);
    b.drawImage(blackoutCanvas, 0, 0); // (this view is where it was drawn from: b is still moved to it)
  }

  // ---- One player's half of the screen ----

  function drawView(world, player, others, camX) {
    const d = player.dream;
    fireflyPull = d && d.kind === "fireflies" && !d.moved ? { x: player.x + HITBOX_W / 2 - camX, y: player.y + HITBOX_H / 2, u: Math.min(1, d.t / SLEEP_SHROOM.fireflies) } : null;
    // Each biome's scenery, faded together near a border
    const mix = biomeMix(world.level, camX);
    const snow = mix.snow || 0;
    const shown = Object.entries(mix).filter(([, amount]) => amount > 0).sort((a, c) => c[1] - a[1]);
    shown.forEach(([biome, amount], i) => {
      b.globalAlpha = i === 0 ? 1 : amount;
      if (biome === "snow") drawSnowBackground(camX);
      else if (biome === "desert") drawDesertBackground(camX, world.time);
      else if (biome === "jungle") drawJungleBackground(camX);
      else if (biome === "forest") drawForestBackground(camX, world.time);
      else if (biome === "ruins") drawRuinsBackground(camX, world.time, Game.ruinsLeft(world.level, player));
      else if (biome === "camp") { drawCampBackground(camX); drawCampChaos(world.level, camX, world.time); drawBgSniper(player); }
      else drawBackground(camX);
    });
    b.globalAlpha = 1;
    drawTowers(world.level, camX, world.time, false); // (the camp's towers behind the fence)
    for (const m of world.missiles) if (m.state === "approach") drawMissile(m, world, camX); // still far away, behind the course
    drawBackBushes(world.level, camX);
    for (const d of world.decoys) drawEyes(d.kind, d.ex, d.ey, camX, decoyOpacity(d), d.t > d.blink && d.t < d.blink + 0.12 ? "shut" : "open");
    for (const j of world.jaguars) drawJaguarBack(j, world.level, camX, world.time); // eyes in a bush, leaping out
    drawTurrets(world.level, camX, world.time); // (before the ground, so it hides the part still underground)
    drawAliveTrees(world.level, camX, world.time); // (behind the ground, like the trees in the background)
    drawLeave(world.level, camX, world.time);      // (...and Leave, the walking tree: its roots go down into the ground)
    drawTiles(world.level, camX, world.time);
    drawFireRows(world.level, camX, world.time);
    drawRuneTiles(world.level, camX, world.time);
    drawGearLasers(world.level, camX, world.time, false);
    drawStormEngines(world.level, camX, world.time);
    drawMortars(world.level, camX, world.time);
    drawLaserGates(world.level, camX, world.time, false);
    drawLaserSwords(world.level, camX, world.time, false);
    drawTurretDust(world.level, camX, world.time);
    drawSawTracks(world.level, camX);
    drawPalms(world.level, player, camX);
    drawSigns(world.level, camX);
    drawIcicles(world.level, player, camX, world.time);
    drawSnowballs(player, camX);
    drawTumbleweeds(player, camX);
    for (const bear of world.bears) drawBear(bear, camX, world.time);
    for (const j of world.jaguars) drawJaguar(j, camX, world.time);
    for (const v of world.vultures) drawVultureShadow(v, world.level, camX);
    drawBouncies(world.level, player, camX, world.time);
    drawPlatforms(world.level, player, camX, world.time);
    drawPortals(world.level, camX, world.time);
    drawRuinsGates(world.level, camX, world.time);
    drawBiomeGates(world.level, camX, world.time);
    for (const bp of world.builtPortals) drawBuiltPortal(bp, camX, world.time);
    drawOrbs(world.level, camX, world.time, player);
    drawTraps(world.level, player, others[0] || null, camX);
    drawSinkholes(world.level, camX, world.time);
    drawPonds(world.level, world.players, camX, world.time);
    drawRivers(world.level, camX, world.time);
    drawFlytraps(world.level, camX, world.time);
    drawSporeShrooms(world.level, camX, world.time);
    drawLobbers(world.level, camX, world.time);
    drawSleepShrooms(world.level, camX, world.time);
    drawGroundFires(world.level, camX, world.time);
    drawBushes(world.level, camX, true); // bushes torn open by a trap: behind the runners

    if (world.heli && world.heli.level === world.level) drawHeli(world.heli, camX, world.time); // (the military camp's helicopter, its rope behind whoever's on it)
    drawCampHelis(world, camX, world.time); // (its wreck; the helicopter at the camp's end; and bringing people back)
    drawCrates(world.level, player, camX); // (the camp's crates: the shared ones as this runner sees them)
    drawMines(world.level, player, camX, world.time); // (the camp's landmines, as this runner sees them)
    drawTripwires(world.level, player, camX, world.time);
    drawCovers(world.level, camX);
    drawTowers(world.level, camX, world.time, true); // (the camp's towers on the course: you run between their legs)
    drawTrucks(world, camX, world.time);
    drawTowerShots(world, camX, world.time, player); // (bullets, grenades, gas canisters, searchlight beams)
    drawNukeButton(world.level, player, camX, world.time); // (the camp's red button)
    drawCraters(world.level, camX, world.time); // (where a nuke landed: a small glowing crater, fallout drifting down)
    drawFlood(world, camX, world.time);
    for (const w of world.warps) drawWarp(w, camX, world.time); // (behind the runner going in or coming out)

    // (someone hiding in a bush can't be seen, on either screen)
    const hiddenTrip = (p) => (p.trip && p.trip.stage === "build") || (p.jet && p.jet.phase === "fly") || p.cockpit || p.inCabin; // (inside a portal that's still building itself, in a jet, or inside a helicopter)
    for (const other of others) if (!other.dead && !other.caught && !other.hiddenIn && !other.eatenBy && !hiddenTrip(other)) {
      drawAuroraLights(other, camX, world.time, true, true); // (its lights behind them)
      b.globalAlpha = 0.35; // the other runners show as ghosts
      drawRunner(other, camX);
      drawHeldGun(other, camX, 0.35);
      b.globalAlpha = 1;
    }
    if (!player.dead && !player.caught && !player.hiddenIn && !player.eatenBy && !hiddenTrip(player) && !(player.blink > 0 && Math.floor(player.blink * 12) % 2)) {
      drawDashEffects(player, camX, world.time);
      drawAuroraLights(player, camX, world.time, false, true); // (the aurora's lights passing behind you)
      drawRunner(player, camX);
      drawHeldGun(player, camX, 1);
      if (player.frozen > 0) drawIce(player, camX);
      if (player.honey > 0) drawHoney(player, camX, world.time);
    }
    for (const p of [player, ...others]) {
      if (!p || p.trapped <= 0 || p.dead) continue; // the jaws in front of someone's legs
      const t = world.level.traps.find((tt) => tt.id === p.trapId);
      const jolt = p.trapShake > 0 ? (p.lastWiggle > 0 ? 1 : -1) : 0; // it jerks the way you wiggle
      if (t) drawTrap(t.x - camX + jolt, world.level.groundTop(t.x) ?? p.y + HITBOX_H, t.size, "shut");
      if (!p.hiddenIn) drawWiggleHint(p, camX, world.time);
    }
    drawBushes(world.level, camX, false); // whole bushes: in front, so they hide whoever is inside
    drawFloodFront(world, camX, world.time); // (anyone in the flood is up to their neck in it)
    for (const p of [player, ...others]) if (p && p.inSink && !p.dead) drawSinkPile(p.inSink, camX); // sand round their legs
    drawIceBlocks(world.level, camX); // anyone frozen in a pond, in their block of ice
    drawQuicksand(world.level, camX, world.time); // on top, so anyone stuck in it looks half sunk
    drawRiverFronts(world.level, camX, world.time); // ...and anyone in a river is up to their neck
    for (const p of [player, ...others]) if (p && !p.hiddenIn) drawBridgeMagic(p, camX, world.time, p !== player); // held up over a hole by magic
    for (const r of world.roots) drawRoots(r, camX, world.time); // (in front of whoever they've got hold of)
    drawTreeStrikes(world.level, camX, world.time);
    drawLeaveFront(world.level, camX, world.time); // (its roots' spikes, its flying leaves and seeds, whoever it's grabbed)
    if (world.level === Game.world.level) drawJets(Game.world, camX, world.time); // (coming back from the camp: the jet, its bombs, the parachute)
    drawGas(world, camX, world.time); // (the camp's tear gas, over the runners)
    drawAirstrikes(world, camX, world.time); // (a tripwire's flare, the jet and its missiles)
    drawBullets(world, camX, world.time); // (the camp's guns: bullets and thrown guns, on the main course)
    drawNukes(world, camX, world.time); // (the camp's red button: nukes falling onto their red target, mushroom clouds)
    drawStones(world.level, camX);
    drawGearLasers(world.level, camX, world.time, true);
    drawStormBalls(world, camX, world.time);
    drawMortarBombs(world, camX, world.time);
    drawMushroomThrows(world, camX);
    drawLaserShots(world, camX, world.time);
    drawLaserGates(world.level, camX, world.time, true);
    drawLaserSwords(world.level, camX, world.time, true);
    for (const p of [player, ...others]) if (p) { drawAuroraLights(p, camX, world.time, p !== player); drawTripRibbons(p, camX, world.time); }
    drawCoconuts(world.level, player, camX, world.time); // falling (in front of the runners)
    for (const p of [player, ...others]) if (p && p.dizzy > 0 && !p.dead) drawDizzy(p, camX, world.time, p !== player);
    for (const p of [player, ...others]) if (p && p.reversed > 0 && !p.dead && !p.hiddenIn) drawReversed(p, camX, world.time);
    for (const p of [player, ...others]) if (p && p.asleep > 0 && !p.dead && !p.hiddenIn) drawSleep(p, camX, world.time, p !== player);
    for (const p of [player, ...others]) if (p && !p.dead && !p.caught && !p.hiddenIn) drawSnowIce(p, camX, world.time, p !== player);
    drawSpores(world.level, camX, world.time); // (in front of the runners, so you see them land on you)
    drawLobShots(world.level, camX);
    drawSleepClouds(world.level, camX, world.time);
    for (const p of [player, ...others]) if (p && !p.dead && !p.caught && !p.hiddenIn) drawSporeAura(p, camX, world.time, p !== player);
    for (const sb of world.thrownSnowballs) b.drawImage(sprites.thrownSnowball, Math.round(sb.x - camX) - 2, Math.round(sb.y) - 2);
    for (const mk of world.monkeys) drawMonkey(mk, camX, world.time);
    for (const g of world.grapples) drawGrapple(g, camX, world.time);
    for (const v of world.vines) drawVine(v, camX);
    if (!player.dead && player.y + HITBOX_H < 0) drawAboveMarker(player, camX); // flung up off the top of the screen
    for (const a of world.arrows) drawArrow(a, camX);
    drawSaws(world.level, camX, world.time);
    for (const bit of world.sawBits) { b.fillStyle = bit.c; b.fillRect(Math.round(bit.x - camX), Math.round(bit.y), bit.big ? 2 : 1, bit.big ? 2 : 1); }
    drawWisps(world, camX);
    drawMaces(world.level, camX, world.time);
    drawShooters(world.level, camX, world.time);
    if (player.power && !player.dead && !player.hiddenIn) drawCrackle(player, camX, world.time);
    for (const h of world.hands) drawHand(h, world, camX);
    for (const m of world.missiles) if (m.state !== "approach") drawMissile(m, world, camX);
    for (const bolt of world.bolts) drawBolt(bolt, world.level, camX, world.time);
    drawBoltWarnings(world, player, camX);
    for (const v of world.vultures) drawVulture(v, camX, world.time);
    for (const st of world.sticks) drawStick(st, camX, world.time);
    for (const h of world.hawks) drawHawk(h, camX, world.time);
    for (const bu of world.burns) drawBurn(bu, camX);
    for (const d of world.drones) drawDrone(d, camX, world.time);
    drawParticles(player, camX);
    if (snow > 0) drawSnowfall(camX, world.time, snow);
    drawFire(world.fire, player, camX, world.time);
    if (world.rootWall) drawRootWall(world.rootWall, world.level, camX, world.time); // alone: the roots holding the fire back
    const storm = world.inForest ? 0 : Game.sandstormStrength(); // (the forest has its own weather)
    if (storm > 0) drawSandstorm(storm, world.time);
    const blizzard = world.inForest ? 0 : Game.snowstormStrength();
    if (blizzard > 0) drawBlizzard(blizzard, world.time);
    const monsoon = world.inForest ? 0 : Game.monsoonStrength();
    if (monsoon > 0) drawRain(monsoon, world.time);
    if (player.blind > 0 && !player.dead) drawMonkeyHands(player.blind);
  }

  // ---- Snow biome ----

  // How much of this view is in each biome (0 to 1), looking a little either side
  // of the middle of the screen, so the scenery fades smoothly at a border.
  function biomeMix(level, camX) {
    const mid = Math.floor((camX + VIEW_W / 2) / TILE);
    const mix = {};
    for (let k = -5; k <= 5; k++) {
      const biome = level.biomeAt(mid + k * 5);
      mix[biome] = (mix[biome] || 0) + 1 / 11;
    }
    return mix;
  }

  // ---- Jungle biome ----

  function drawJungleBackground(camX) {
    b.fillStyle = "#d9f0b8";
    b.fillRect(0, 0, VIEW_W, VIEW_H);
    b.fillStyle = "#b8e09a";
    b.fillRect(0, 0, VIEW_W, 60);
    b.fillStyle = "#9fd08a";
    b.fillRect(0, 0, VIEW_W, 22);
    const layer = (img, speed) => {
      const off = ((camX * speed) % img.width + img.width) % img.width;
      for (let x = -Math.round(off); x < VIEW_W; x += img.width) b.drawImage(img, x, 0);
    };
    layer(sprites.jungle.far, 0.15);
    // Sunlight slanting down through the canopy
    const fade = b.globalAlpha;
    b.globalAlpha = fade * 0.18;
    b.fillStyle = "#fff8c0";
    for (const x0 of [60, 150, 290]) {
      const x = ((x0 - camX * 0.25) % 480 + 480) % 480 - 40;
      for (let y = 20; y < 96; y += 2) b.fillRect(Math.round(x + (y - 20) * 0.5), y, 10, 2);
    }
    b.globalAlpha = fade;
    layer(sprites.jungle.mid, 0.4);
    layer(sprites.jungle.near, 0.6);
  }

  // ---- Enchanted forest ----

  const GLOW_OF = { "#ff6ad5": "pink", "#6af0ff": "cyan", "#b8ff6a": "lime" };

  // Is x (pixels) in the enchanted forest? There, the usual obstacles get the forest's look.
  const forestAt = (level, x) => level.biomeAt(Math.floor(x / TILE)) === "forest";

  // Colors for a mace's ball and a saw blade: steel, or the forest's (a thorny seed pod, a glowing thorn wheel)
  const MACE_LOOK = {
    steel: { edge: "#3a3d44", spike: "#5c616b", tip: "#b8bdc6", lit: "#cfd4dc", shade: "#6b707a", body: "#9aa0aa", studs: "#e8ebef" },
    forest: { edge: "#2a0e38", spike: "#c070f0", tip: "#ff7ae0", lit: "#a65ad0", shade: "#4a1c62", body: "#6a2e8a", studs: "#ff9af0" },
  };
  const SAW_LOOK = {
    steel: { edge: "#2b2d33", tooth: "#ffffff", toothDark: "#dfe3e9", bolt: "#cfd4dc", groove: "#6f7580", lit: "#b4bac3", body: "#8d939d", holes: "#3f434b", spark: "#ffd25a", spark2: "#ff8a2a" },
    forest: { edge: "#2a0e38", tooth: "#ffd0f4", toothDark: "#ff7ae0", bolt: "#ffe0f8", groove: "#c070f0", lit: "#8a3ab0", body: "#6a2e8a", holes: "#3a1448", spark: "#ff9af0", spark2: "#c070f0" },
  };

  // The forest's platforms: a mossy log, a floating glowing mushroom cap (the moving one),
  // and a rotten branch (the one that crumbles)
  function drawForestPlatform(kind, x, y, w, time, crack = 0) {
    const fill = (c, xx, yy, ww, hh) => { b.fillStyle = c; b.fillRect(xx, yy, ww, hh); };
    if (kind === "static") {
      fill("#4a2468", x, y + 1, w, 4);
      fill("#2c1640", x, y + 4, w, 1);
      for (let k = 2; k < w - 1; k += 5) fill("#36194e", x + k, y + 2 + (k % 2), 2, 1); // bark grooves
      fill("#a24cf0", x, y, w, 2); // purple moss on top...
      for (let k = 0; k < w; k++) {
        if (hash(k, 61) < 0.35) fill("#7a2ec0", x + k, y + 2, 1, 1); // ...hanging over the edge
        if (hash(k, 62) < 0.3) fill("#e2a6ff", x + k, y, 1, 1);
      }
      fill("#8a5ab0", x, y + 2, 1, 2); // the cut ends
      fill("#8a5ab0", x + w - 1, y + 2, 1, 2);
    } else if (kind === "move") {
      drawGlowAt("pink", 2, x + w / 2, y + 5, 0.5 + 0.2 * Math.sin(time * 2));
      fill("#ff6ad5", x, y, w, 3);
      fill("#ffb0e8", x + 1, y, w - 2, 1);
      fill("#c04aa0", x, y + 3, w, 1);
      for (let k = 1; k < w; k += 2) fill("#8a2a80", x + k, y + 4, 1, 1); // the gills underneath
      for (let k = 3; k < w - 2; k += 6) fill("#ffffff", x + k, y + 1, 2, 1); // spots
    } else {
      fill("#7a6a88", x, y, w, 5);
      fill("#a898b8", x, y, w, 1);
      fill("#4a3a58", x, y + 4, w, 1);
      for (let k = 0; k < w; k += 8) { fill("#2e2238", x + k + 3, y + 1, 1, 2); fill("#2e2238", x + k + 4, y + 3, 1, 1); } // cracks
      // stood on: a split spreading out from the middle, wider and wider until it snaps
      if (crack > 0) {
        const mid = x + Math.floor(w / 2), reach = Math.round(crack * (w / 2 - 2));
        for (let k = -reach; k <= reach; k++) fill("#1a1222", mid + k, y + 2 + (Math.abs(k) % 3 === 1 ? 1 : 0), 1, 1);
        fill("#1a1222", mid, y, 1, 5);
      }
      for (let k = 5; k < w - 1; k += 11) fill("#b8ff6a", x + k, y - 1, 2, 1); // a little glowing fungus
    }
  }

  // A glow from sprites.glows (size 0, 1 or 2), centered on (x, y)
  function drawGlowAt(kind, size, x, y, alpha) {
    const img = sprites.glows[kind][size];
    const fade = b.globalAlpha;
    b.globalAlpha = fade * alpha;
    b.drawImage(img, Math.round(x - (img.width - 1) / 2), Math.round(y - (img.height - 1) / 2));
    b.globalAlpha = fade;
  }

  function drawForestBackground(camX, time) {
    const L = sprites.forest;
    b.drawImage(L.sky, 0, 0);
    const layer = (img, speed) => {
      const off = ((camX * speed) % img.width + img.width) % img.width;
      for (let x = -Math.round(off); x < VIEW_W; x += img.width) b.drawImage(img, x, 0);
    };
    layer(L.far, 0.15);
    layer(L.mid, 0.4);
    // the mushrooms' glow pulses slowly (each in its own time)
    const off = ((camX * 0.6) % L.near.width + L.near.width) % L.near.width;
    for (let x0 = -Math.round(off); x0 < VIEW_W; x0 += L.near.width) {
      for (const m of L.shrooms) {
        const sx = x0 + m.x;
        if (sx < -12 || sx > VIEW_W + 12) continue;
        drawGlowAt(GLOW_OF[m.cap], 2, sx, m.y + 2, 0.55 + 0.35 * Math.sin(time * 1.6 + m.x));
      }
      b.drawImage(L.near, x0, 0);
    }
    // fireflies drifting about, blinking on and off (the ones flying off to join a swarm are drawn with it)
    for (let k = 0; k < BACK_FIREFLIES; k++) {
      if (fireflyPull && fireflyPullOf(k) > 0) continue;
      const { x, y, on } = backFirefly(k, camX, time);
      if (on < -0.3) continue;
      drawFirefly(x, y, 0.4 + 0.6 * Math.max(0, on));
    }
  }

  // ---- The military camp ----

  function drawCampBackground(camX) {
    const L = sprites.camp;
    b.drawImage(L.sky, 0, 0);
    const layer = (img, speed) => {
      const off = ((camX * speed) % img.width + img.width) % img.width;
      for (let x = -Math.round(off); x < VIEW_W; x += img.width) b.drawImage(img, x, 0);
    };
    layer(L.far, 0.15);
    layer(L.mid, 0.3);
    layer(L.near, 0.55);
  }

  // ---- The camp at war (v8.26): a busy layer just behind the course, everything worked out from the clock and where you
  // are, drawn on its own canvas, then washed with the sky's colour so it stays in the background
  const chaosCanvas = makeCanvas(VIEW_W, VIEW_H), chaosCtx = chaosCanvas.getContext("2d");
  function campStart(level, col) { // where this stretch of camp begins (cached), so it can start calm and get busier
    const c = level.chaosStart;
    if (c && col >= c.from && col <= c.to + 40) { c.to = Math.max(c.to, col); return c.from; }
    let k = col; while (k > 0 && level.biomeAt(k - 1) === "camp" && col - k < 3000) k--;
    level.chaosStart = { from: k, to: col };
    return k;
  }
  function drawCampChaos(level, camX, time) {
    const K = CAMP_CHAOS, main = b;
    b = chaosCtx; b.clearRect(0, 0, VIEW_W, VIEW_H);
    const start = campStart(level, Math.floor((camX + VIEW_W / 2) / TILE)) * TILE;
    const busy = K.calm + (1 - K.calm) * Math.max(0, Math.min(1, (camX + VIEW_W / 2 - start) / K.ramp));
    const on = (...k) => hash(...k) < busy; // (is this one out yet? more of everything the busier it gets)
    const lx0 = camX * K.depth, gy = K.ground;
    const sx = (lx) => Math.round(lx - lx0);
    // the sky: searchlights sweeping, smoke plumes, tracers, helicopters, jets, parachutes
    for (let i = 0; i < 2; i++) if (on(i, 501)) {
      const bx = ((i * 230 - camX * 0.25) % 520 + 520) % 520 - 60, a = -Math.PI / 2 + Math.sin(time * (0.4 + i * 0.15) + i * 2) * 0.6;
      b.fillStyle = "rgba(255,252,225,0.12)"; b.beginPath(); b.moveTo(bx - 1, gy - 4); b.lineTo(bx + Math.cos(a - 0.06) * 160, gy - 4 + Math.sin(a - 0.06) * 160); b.lineTo(bx + Math.cos(a + 0.06) * 160, gy - 4 + Math.sin(a + 0.06) * 160); b.lineTo(bx + 1, gy - 4); b.fill();
    }
    for (let i = 0; i < 3; i++) if (on(i, 502)) { // big smoke plumes from fires somewhere in the base, leaning in the wind
      const bx = ((i * 170 + 60 - camX * 0.35) % 560 + 560) % 560 - 80;
      for (let j = 0; j < 14; j++) { const u = ((time * 0.12 + j / 14) % 1), r = 3 + u * 12; drawPuffAt(bx + u * 40 + Math.sin(time + j) * 2, gy - 6 - u * 80, r, j % 2 ? "#4a4a48" : "#5a5a56", 0.55 * (1 - u)); }
      drawGlowAt("fire", 2, bx, gy - 6, 0.4 + 0.2 * Math.sin(time * 9 + i));
    }
    for (let i = 0; i < 4; i++) if (on(i, 503)) { // tracers arcing up into the sky
      const cyc = 1.3 + i * 0.3, u = ((time + i * 0.37) / cyc) % 1, ox = ((i * 97 + Math.floor((time + i * 0.37) / cyc) * 61) % 400), dir = i % 2 ? 1 : -1;
      for (let d = 0; d < 5; d++) { const v = u - d * 0.04; if (v < 0) continue; P(d ? "#ffb040" : "#fff0a0", ox + dir * v * 120, gy - 8 - v * 90 + v * v * 30, 1, 1, 1 - d * 0.2); }
    }
    for (let i = 0; i < 2; i++) if (on(i, 504)) { // helicopters crossing
      const x = ((time * (28 + i * 12) + i * 300 - camX * 0.2) % 640 + 640) % 640 - 120, y = 16 + i * 14 + Math.sin(time * 1.5 + i) * 2, d = i ? -1 : 1, X = d > 0 ? x : VIEW_W - x;
      P("#3a3e36", X - 7, y, 14, 4); P("#3a3e36", X + 6 * d, y + 1, 7 * d, 1); P("#3a3e36", X - 2, y + 4, 1, 2); P("#3a3e36", X + 2, y + 4, 1, 2); P("#3a3e36", X - 4, y + 6, 9, 1);
      const sp = Math.floor(time * 30) % 2; P("#2a2e28", X - 10 + sp * 2, y - 2, 20 - sp * 4, 1); P("#5a6a7a", X - 4 * d - 2, y + 1, 3, 2);
    }
    if (on(9, 505)) { // a pair of jets streaking over, contrails behind
      const x = ((time * 170 - camX * 0.2) % 1400 + 1400) % 1400 - 300;
      for (const [dx, dy] of [[0, 0], [-14, 6]]) { const X = x + dx, y = 12 + dy; P("#5a6068", X - 6, y, 12, 2); P("#5a6068", X - 2, y - 2, 4, 2); P("#5a6068", X - 6, y - 2, 2, 2); for (let k = 1; k < 30; k++) P("#e8ece6", X - 6 - k * 3, y + 1, 3, 1, 0.5 - k * 0.016); }
    }
    for (let i = 0; i < 3; i++) if (on(i, 506)) { // parachutes drifting down behind the base
      const cyc = 11 + i * 2, u = ((time + i * 4) / cyc) % 1, x = ((i * 140 + 40 + Math.sin(time * 0.7 + i) * 8 - camX * 0.3) % 460 + 460) % 460 - 30, y = -14 + u * 100;
      for (let k = -6; k <= 6; k++) P(k % 3 ? "#d8d8c8" : "#8a9a6a", x + k, y - Math.round(Math.sqrt(36 - k * k) * 0.6), 1, 2, Math.min(1, (1 - u) * 6));
      P("#5a5a50", x - 5, y, 1, 1); P("#5a5a50", x + 5, y, 1, 1); P("#46522a", x - 1, y + 4, 3, 4, Math.min(1, (1 - u) * 6));
    }
    // explosions on the horizon: a flash, a fireball, smoke rising and spreading
    const every = K.boomEvery / busy;
    for (let n = Math.floor(time / every) - 6; n <= Math.floor(time / every); n++) {
      const age = time - n * every; if (age < 0 || age > 4) continue;
      const x = hash(n, 507) * (VIEW_W + 100) - 50, y = gy - 12 - hash(n, 508) * 10;
      if (age < 0.12) drawGlowAt("white", 3, x, y, 0.5 * (1 - age / 0.12));
      if (age < 0.6) { const r = 3 + age * 14; drawPuffAt(x, y - r * 0.4, r * 0.7, age < 0.25 ? "#ffd070" : "#e86a2a", 0.8 - age); }
      for (let j = 0; j < 5; j++) { const v = Math.min(1, age / 4), r = 3 + v * 9 + j; drawPuffAt(x + Math.sin(j + n) * 4 * v, y - v * 40 - j * 4, r, "#6a6a64", 0.45 * (1 - v)); }
    }
    // its own ground, so nothing back there floats (you see it through the course's gaps): packed dirt down to the bottom of
    // the screen, a grassy edge, tyre ruts and stones, all scrolling with the layer
    P("#6e6244", 0, gy - 3, VIEW_W, VIEW_H - gy + 3); P("#5e6a3e", 0, gy - 4, VIEW_W, 2); P("#7a8650", 0, gy - 4, VIEW_W, 1);
    for (let lx = Math.floor(lx0 / 6) * 6; lx < lx0 + VIEW_W + 6; lx += 6) {
      const x = sx(lx), h1 = hash(lx, 541), h2 = hash(lx, 542);
      if (h1 < 0.45) P("#7a8650", x + Math.floor(h2 * 5), gy - 5, 1, 1); // (tufts of grass on the edge)
      P(h1 < 0.5 ? "#5a5038" : "#82765a", x + Math.floor(h2 * 6), gy + 2 + Math.floor(h1 * (VIEW_H - gy - 4)), 2, 1); // (stones and lighter dirt)
    }
    for (const [ry, c] of [[gy + 5, "#5a5038"], [gy + 9, "#5e543a"]]) for (let lx = Math.floor(lx0 / 14) * 14; lx < lx0 + VIEW_W + 14; lx += 14) P(c, sx(lx) + Math.floor(hash(lx, ry) * 3), ry, 9, 1); // (tyre ruts)
    // the buildings, vehicles and soldiers on it, slot by slot
    const s0 = Math.floor((lx0 - 160) / K.slot), s1 = Math.floor((lx0 + VIEW_W + 160) / K.slot);
    for (let s = s0; s <= s1; s++) drawChaosSlot(s, sx(s * K.slot), gy, time, on);
    for (let s = s0 - 2; s <= s1 + 2; s++) if (on(s, 520)) drawChaosVehicle(s, lx0, gy, time);
    for (let s = s0 - 1; s <= s1 + 1; s++) for (let i = 0; i < 4; i++) if (on(s, i, 530)) drawChaosSoldier(s, i, lx0, gy, time);
    // washed with the sky's colour, so it stays back
    b.globalCompositeOperation = "source-atop"; b.fillStyle = `rgba(186,192,180,${K.haze})`; b.fillRect(0, 0, VIEW_W, VIEW_H); b.globalCompositeOperation = "source-over";
    b = main;
    b.drawImage(chaosCanvas, 0, 0);
  }
  // One stretch of the base: a building (barracks, garage, hangar, a radar hut, the mess tent) or a yard (sandbag wall and a
  // trench), with flags, siren lights, a radar dish turning, doors opening and shutting as soldiers come and go
  function drawChaosSlot(s, x, gy, time, on) {
    if (chaosWatchtower(s)) { // a sniper's tall wooden watchtower (v8.38): legs, braces, a ladder, a hut with a dark window, a tin roof
      const tx = x + 20, h = BG_SNIPER.height, top = gy - h, w = "#7a6040", d = "#3a2e1e";
      P("#4a4232", tx - 4, gy - 1, 32, 2);
      P(d, tx, top + 10, 2, h - 10); P(d, tx + 22, top + 10, 2, h - 10);
      for (let y = top + 14; y < gy - 4; y += 11) for (let i = 0; i < 22; i++) { P(w, tx + 1 + i, y + Math.round(i * 9 / 22)); P(w, tx + 1 + i, y + 9 - Math.round(i * 9 / 22)); }
      for (let y = top + 12; y < gy; y += 4) P(w, tx + 17, y, 4, 1);
      P(d, tx - 2, top + 1, 28, 10); P(w, tx - 1, top + 2, 26, 8); P("#1a1410", tx + 4, top + 3, 16, 4); P(d, tx - 2, top + 8, 28, 1);
      P("#2a2c22", tx - 5, top - 2, 34, 3); P("#5e6450", tx - 4, top - 3, 32, 1);
      return;
    }
    const k = hash(s, 510), bx = x + 12 + Math.round(hash(s, 511) * 30);
    const wall = "#7a7a68", dark = "#3a3a30", roof = "#55604a";
    const foot = (w) => { P("#4a4232", bx - 3, gy - 1, w + 6, 2); P("#5a5038", bx - 5, gy + 1, w + 10, 1); }; // (its shadow on the ground)
    foot(k < 0.24 ? 60 : k < 0.4 ? 44 : k < 0.52 ? 74 : k < 0.62 ? 30 : k < 0.72 ? 60 : k < 0.86 ? 52 : 84);
    const door = (dx, w, h, period) => { const u = ((time + hash(s, 512) * period) / period) % 1, open = u < 0.35 ? Math.min(1, u * 8) : Math.max(0, 1 - (u - 0.35) * 8); P(dark, dx, gy - h, w, h); P("#6a5a3a", dx + Math.round(w * open), gy - h, w - Math.round(w * open), h); };
    if (k < 0.24) { // barracks: long, windows, a door, a siren light on the roof
      P(dark, bx - 1, gy - 27, 62, 27); P(wall, bx, gy - 26, 60, 26); P(roof, bx - 3, gy - 30, 66, 4); P("#46503c", bx - 2, gy - 31, 64, 1);
      for (let i = 0; i < 5; i++) if (i !== 2) { P("#2a3038", bx + 4 + i * 12, gy - 20, 6, 5); P("#8aa0a8", bx + 5 + i * 12, gy - 20, 2, 2, Math.floor(time * 2 + i) % 5 ? 0.3 : 0.9); }
      door(bx + 26, 8, 14, 3 + hash(s, 513) * 2);
      if (on(s, 514)) { const f = Math.floor(time * 6) % 2; P(f ? "#ff3a2a" : "#7a2a22", bx + 50, gy - 34, 3, 3); if (f) drawGlowAt("red", 1, bx + 51, gy - 33, 0.7); }
    } else if (k < 0.4) { // a garage, its roller door going up and down, a jeep's nose inside
      P(dark, bx - 1, gy - 29, 46, 29); P("#6e6e5e", bx, gy - 28, 44, 28); P(roof, bx - 2, gy - 31, 48, 3);
      const u = (time / (5 + hash(s, 515) * 3) + hash(s, 516)) % 1, up = u < 0.5 ? Math.min(1, u * 5) : Math.max(0, 1 - (u - 0.5) * 5);
      P("#1a1a16", bx + 6, gy - 20, 32, 20); P("#4a5030", bx + 10, gy - 9, 18, 6); P("#e8e0a0", bx + 10, gy - 8, 2, 2, up);
      const shut = Math.round(20 * (1 - up)); for (let i = 0; i < shut; i += 2) P("#8a8a78", bx + 6, gy - 20 + i, 32, 1); P("#5a5a4c", bx + 6, gy - 20 + shut, 32, 1);
    } else if (k < 0.52) { // a hangar: a big curved roof, a plane's tail poking out
      for (let i = 0; i < 74; i++) { const h = Math.round(Math.sqrt(1 - ((i - 37) / 37) ** 2) * 34); P(dark, bx + i, gy - h - 1, 1, h + 1); P(i % 6 ? "#7a7c70" : "#6a6c60", bx + i, gy - h, 1, h); }
      P("#2a2a26", bx + 20, gy - 22, 34, 22); P("#6a7078", bx + 30, gy - 12, 18, 4); P("#6a7078", bx + 44, gy - 20, 4, 9);
    } else if (k < 0.62) { // the radar hut: a dish on the roof, turning
      P(dark, bx - 1, gy - 21, 32, 21); P(wall, bx, gy - 20, 30, 20); door(bx + 11, 7, 12, 4);
      P(dark, bx + 14, gy - 27, 2, 7); const w = Math.round(Math.abs(Math.cos(time * 1.6 + s)) * 9) + 1; P("#9a9e98", bx + 15 - w, gy - 32, w * 2, 4); P(dark, bx + 15 - w, gy - 28, w * 2, 1);
    } else if (k < 0.72) { // the mess tent: big, its flap open, soldiers in and out
      for (let j = 0; j < 22; j++) { const half = Math.round((j + 1) / 22 * 30); P(j % 4 ? "#7e8a52" : "#6e7a46", bx + 30 - half, gy - 22 + j, half * 2, 1); }
      door(bx + 25, 10, 12, 3.5);
    } else if (k < 0.86) { // the command headquarters (v8.28): two storeys, lit windows with people hurrying past them, a
      // sandbagged double door swinging open and shut, a radio mast with a blinking light, a small dish on the roof
      P(dark, bx - 1, gy - 41, 54, 41); P("#8a8672", bx, gy - 40, 52, 40); P("#6e6a58", bx, gy - 21, 52, 2); // (walls, the floor line between storeys)
      P(roof, bx - 3, gy - 44, 58, 4); P("#46503c", bx - 2, gy - 45, 56, 1);
      for (const [wy, n] of [[gy - 36, 5], [gy - 16, 4]]) for (let i = 0; i < n; i++) {
        const wx = n === 5 ? bx + 4 + i * 10 : bx + 3 + i * 14 + (i > 1 ? 10 : 0);
        P("#2a3038", wx, wy, 6, 6); P("#d8c890", wx + 1, wy + 1, 4, 4, 0.55 + 0.25 * Math.sin(time * 3 + i + wy)); // (lamplight)
        const pass = ((time * 0.8 + hash(s, i, wy) * 5) % 2.5); if (pass < 0.9) P("#3a3a30", wx + Math.floor(pass / 0.9 * 6) - 1, wy + 2, 2, 4); // (someone hurrying past inside)
      }
      const u = ((time + hash(s, 518) * 3) / 2.6) % 1, open = u < 0.4 ? Math.min(1, u * 8) : Math.max(0, 1 - (u - 0.4) * 8); // (the double door)
      P(dark, bx + 20, gy - 14, 12, 14); P("#5a4a30", bx + 20, gy - 14, Math.round(6 * (1 - open)), 14); P("#5a4a30", bx + 32 - Math.round(6 * (1 - open)), gy - 14, Math.round(6 * (1 - open)), 14);
      P("#c8a030", bx + 21, gy - 18, 10, 3); P("#3a3020", bx + 23, gy - 17, 6, 1); // (the sign over it)
      for (const sx0 of [bx + 6, bx + 35]) for (let r = 0; r < 2; r++) for (let i = 0; i < 2 - r; i++) { P("#7a6e50", sx0 + i * 6 + r * 3, gy - 4 - r * 4, 6, 4); P("#a89a72", sx0 + 1 + i * 6 + r * 3, gy - 4 - r * 4, 4, 2); }
      P(dark, bx + 44, gy - 66, 1, 22); for (let i = 0; i < 3; i++) { P(dark, bx + 41 + i, gy - 50 + i * 6, 7 - i * 2, 1); } // (the radio mast)
      const blink = Math.floor(time * 2) % 2; P(blink ? "#ff3a2a" : "#6a2a22", bx + 44, gy - 67, 1, 1); if (blink) drawGlowAt("red", 0, bx + 44.5, gy - 66.5, 0.8);
      const w = Math.round(Math.abs(Math.cos(time * 0.9 + s)) * 4) + 1; P(dark, bx + 10, gy - 48, 1, 4); P("#a8aca4", bx + 10 - w, gy - 51, w * 2 + 1, 3); // (the dish, turning)
    } else { // a yard: a sandbag wall and a trench, the odd crate stack
      for (let r = 0; r < 2; r++) for (let i = 0; i < 6 - r; i++) { P("#7a6e50", bx + i * 7 + r * 3, gy - 6 - r * 4, 7, 4); P("#a89a72", bx + 1 + i * 7 + r * 3, gy - 6 - r * 4, 5, 2); }
      P("#2a2418", bx + 48, gy - 2, 22, 2);
      P(dark, bx + 74, gy - 10, 10, 10); P("#8a7a4a", bx + 75, gy - 9, 8, 8);
    }
    if (on(s, 517)) { const fx = bx + (k < 0.24 ? 70 : -8); P(dark, fx, gy - 44, 1, 44); for (let i = 0; i < 12; i++) P(i < 6 ? "#a8a890" : "#5a6a3a", fx + 1 + i, gy - 44 + Math.round(Math.sin(time * 6 - i * 0.6) * 1.5), 1, 5); } // a flag, flapping
  }
  // Vehicles driving through: a jeep, a truck, a tank (turret turning), a forklift with a crate. Each drives back and forth
  // along its own stretch, fading in and out at the ends
  function drawChaosVehicle(s, lx0, gy, time) {
    const kind = Math.floor(hash(s, 521) * 4), span = 220 + hash(s, 522) * 200, v = [55, 40, 18, 25][kind], per = span / v;
    const u = ((time + hash(s, 523) * per * 2) / per) % 2, fwd = u < 1, p = fwd ? u : 2 - u, d = fwd ? 1 : -1;
    const x = Math.round(s * CAMP_CHAOS.slot - 60 + p * span - lx0), fade = Math.min(1, Math.min(p, 1 - p) * 8);
    if (x < -70 || x > VIEW_W + 70) return;
    const a = fade, X = (dx, w = 1) => (d > 0 ? x + dx : x - dx - w + 1);
    P("#4a4232", X(kind === 1 ? -30 : kind === 2 ? -15 : -1, kind === 1 ? 46 : kind === 2 ? 36 : 24), gy - 1, kind === 1 ? 46 : kind === 2 ? 36 : 24, 2, a * 0.8); // (its shadow)
    const wheel = (dx) => { P("#1a1a18", X(dx, 5), gy - 5, 5, 5, a); P("#5a5a56", X(dx + 1 + (Math.floor(time * 8) % 2), 2), gy - 3, 2, 1, a); };
    if (kind === 0) { P("#4e5a30", X(0, 22), gy - 10, 22, 6, a); P("#4e5a30", X(6, 8), gy - 14, 8, 4, a); P("#2a3038", X(10, 4), gy - 13, 4, 2, a); wheel(2); wheel(15); P("#3a3a30", X(3, 1), gy - 16, 1, 6, a); }
    else if (kind === 1) { P("#56603a", X(0, 14), gy - 16, 14, 11, a); P("#2a3038", X(9, 4), gy - 14, 4, 4, a); P("#6a704a", X(-30, 30), gy - 20, 30, 15, a); wheel(2); wheel(-12); wheel(-26); }
    else if (kind === 2) { // the tank: treads, a hull, a turret turning its gun
      P("#2a2c24", X(-14, 34), gy - 6, 34, 6, a); for (let i = 0; i < 34; i += 4) P("#4a4a40", X(-14 + i + (Math.floor(time * 6) % 4), 2), gy - 4, 2, 2, a);
      P("#4e5a32", X(-12, 30), gy - 11, 30, 5, a); P("#5a6a3a", X(-4, 14), gy - 16, 14, 5, a);
      const g = Math.round(Math.sin(time * 0.8 + s) * 2); P("#3a4428", X(10, 14), gy - 15 + g * 0.5, 14, 2, a);
    } else { P("#c8a030", X(0, 12), gy - 12, 12, 8, a); P("#3a3a30", X(12, 1), gy - 20, 1, 16, a); P("#3a3a30", X(13, 5), gy - 5, 5, 1, a); P("#8a7a4a", X(13, 7), gy - 12, 7, 7, a); wheel(1); wheel(8); P("#2a3038", X(3, 5), gy - 18, 5, 6, a); }
  }
  // Soldiers: running back and forth, carrying crates, standing to salute, ducking in and out of doors, diving into trenches
  function drawChaosSoldier(s, i, lx0, gy, time) {
    const kind = Math.floor(hash(s, i, 531) * 5), base = s * CAMP_CHAOS.slot + hash(s, i, 532) * CAMP_CHAOS.slot, set = sprites.soldiers.plain;
    const draw = (x, pose, face, extra) => {
      if (x < -12 || x > VIEW_W + 12) return;
      P("#4a4232", x, gy - 1, 8, 2, extra ? 0.4 : 0.8); // (a shadow at their feet)
      const fr = pose === "run" ? (Math.floor(time * 10 + i) % 2 ? set.run1 : set.run2) : pose === "dive" ? set.jump : set.idle;
      b.save(); if (face < 0) { b.translate(x * 2 + 8, 0); b.scale(-1, 1); } b.drawImage(fr, x, gy - 12 - (extra || 0)); b.restore();
    };
    if (kind <= 1) { // running back and forth (some with a crate over their head)
      const span = 60 + hash(s, i, 533) * 120, sp = 45 + hash(s, i, 534) * 35, per = span / sp, u = ((time + hash(s, i, 535) * 9) / per) % 2, f = u < 1 ? 1 : -1, p = u < 1 ? u : 2 - u;
      const x = Math.round(base + p * span - lx0); draw(x, "run", f);
      if (kind === 1 && x > -12 && x < VIEW_W + 12) { P("#3a3018", x, gy - 17, 8, 5); P("#8a7a4a", x + 1, gy - 16, 6, 3); }
    } else if (kind === 2) { // standing to attention, saluting
      const x = Math.round(base - lx0), f = hash(s, i, 536) < 0.5 ? 1 : -1; draw(x, "stand", f);
      if (Math.floor(time / 2 + i) % 3) P("#f4c08c", f > 0 ? x + 6 : x + 1, gy - 10, 1, 1);
    } else if (kind === 3) { // out of a door, off at a run, and later back in
      const per = 4 + hash(s, i, 537) * 2, u = ((time + hash(s, i, 538) * per) / per) % 1;
      if (u > 0.8) return;
      const p = u < 0.4 ? u / 0.4 : (0.8 - u) / 0.4, x = Math.round(base + p * 70 - lx0); draw(x, "run", u < 0.4 ? 1 : -1);
    } else { // a run and a dive (into a trench), gone a moment, then up and running again
      const per = 3 + hash(s, i, 539), u = ((time + hash(s, i, 540) * per) / per) % 1;
      if (u > 0.75) return;
      const x = Math.round(base + Math.min(u, 0.55) * 90 - lx0), hop = u > 0.5 ? Math.sin((u - 0.5) / 0.25 * Math.PI) * 6 : 0;
      draw(x, u > 0.5 ? "dive" : "run", 1, hop);
    }
  }

  // The twin-rotor helicopter (design T2: desert camo, a refuelling probe), tipped into its motion and turning smoothly (seen
  // narrower and darker mid-turn), two three-bladed rotors spinning in their discs (each blade growing and shrinking as it
  // turns, faint trails where it sweeps), a rope swinging from the hook under its ramp to a loop; then the prairie's missile
  // homing in on it, its explosion, and the wreck falling, burning
  function drawHeli(h, camX, time) {
    const X = h.x - camX;
    if (X < -90 || X > VIEW_W + 90) return;
    // the rope (behind it all): from the hook to the loop, bowing a little as it swings
    if (h.hook && h.state !== "hit") {
      const r = h.rope, hx = h.hook.x - camX, hy = h.hook.y, ex = h.loop.x - camX, ey = h.loop.y, bow = -r.w * 2;
      for (let i = 0; i <= r.L; i++) { const u = i / r.L; P(i % 4 ? "#d8c89a" : "#8a7a5a", hx + (ex - hx) * u + Math.sin(u * Math.PI) * bow, hy + (ey - hy) * u); }
      P("#d8c89a", ex - 2, ey, 5, 1); P("#d8c89a", ex - 2, ey + 4, 5, 1); P("#d8c89a", ex - 2, ey, 1, 5); P("#d8c89a", ex + 2, ey, 1, 5);
    }
    drawHeliBody(X, h.y, h.pitch, h.yaw, time, 26, false);
    if (h.missile) { // the prairie's missile, homing in, a smoke trail behind it
      const m = h.missile;
      for (const p of m.trail) { const age = time - p.t, fade = Math.max(0, 1 - age * 3); if (fade > 0) { b.fillStyle = `rgba(150, 150, 160, ${0.6 * fade})`; b.fillRect(Math.round(p.x - camX), Math.round(p.y), 2, 2); } }
      b.save(); b.translate(Math.round(m.x - camX), Math.round(m.y)); b.rotate(m.angle || 0); b.drawImage(sprites.missile, -Math.floor(sprites.missile.width / 2), -Math.floor(sprites.missile.height / 2)); b.restore();
    }
    if (h.boom && h.boom.t < 1.2) drawExplosion(h.boom.x - camX, h.boom.y, h.boom.t);
    if (h.state === "hit") { // burning as it falls
      drawGlowAt("fire", 3, X, h.y, 0.8);
      for (let i = 0; i < 6; i++) P(i % 2 ? "#ffb040" : "#e84a2a", X - 8 + hash(i, Math.floor(time * 20)) * 16, h.y - 6 + hash(Math.floor(time * 20), i) * 10, 2, 2);
      for (let i = 0; i < 8; i++) P("#4a4a48", X - i * 3, h.y - 12 - i * 3 + Math.sin(time * 9 + i), 3, 3, 0.5);
    }
  }

  // The helicopter itself (design T2), its middle at (X, Y) on screen: tipped by pitch, turned by yaw (1 facing left, -1
  // right; narrower and darker mid-turn), its two rotors spinning (spin: how fast; slow when it's idling on the ground),
  // its doors in the middle slid open (door: 0 shut .. 1 wide open)
  function drawHeliBody(X, Y, pitch, yaw, time, spin, door = 0) {
    const sx = Math.sign(yaw || 1) * Math.max(0.12, Math.abs(yaw)), turn = 1 - Math.abs(yaw);
    b.save();
    b.translate(Math.round(X), Math.round(Y));
    b.rotate(pitch);
    b.scale(sx, 1);
    b.drawImage(sprites.heli[Math.floor(time * 1.6) % 2], -36, -18);
    drawHeliDoors(door);
    if (turn > 0.05) { b.globalAlpha = turn * 0.4; b.drawImage(sprites.heliShade, -36, -18); b.globalAlpha = 1; }
    // the masts, and the rotors on top of them
    b.fillStyle = "#161a0c"; b.fillRect(-26, -13, 1, 4); b.fillRect(20, -18, 1, 4);
    const turned = time * spin;
    for (const [hx, hy, dir] of [[-25, -14, 1], [21, -19, -1]]) {
      b.globalAlpha = 0.18 * Math.min(1, spin / 20); b.fillStyle = "#2a2e1e"; b.beginPath(); b.ellipse(hx, hy, 25, 1.6, 0, 0, Math.PI * 2); b.fill();
      for (let k = 0; k < 3; k++) for (let tr = spin > 12 ? 3 : 0; tr >= 0; tr--) {
        const a = dir * turned + k * Math.PI * 2 / 3 - tr * 0.16 * dir, x = Math.cos(a) * 25, y = Math.sin(a) * 1.4;
        b.globalAlpha = tr ? 0.16 : 1; b.strokeStyle = tr ? "#3a3e2a" : "#1e2216"; b.lineWidth = 1.4;
        b.beginPath(); b.moveTo(hx, hy); b.lineTo(hx + x, hy + y); b.stroke();
        if (!tr) { b.fillStyle = "#c8c070"; b.fillRect(hx + x * 0.96 - 0.5, hy + y - 0.5, 1.2, 1.2); }
      }
      b.globalAlpha = 1; b.fillStyle = "#161a0c"; b.fillRect(hx - 1.5, hy - 1, 3, 2.5);
    }
    b.restore();
  }

  // The helicopter's two doors in its middle (in its own drawing's coordinates, already turned and tipped): shut, they meet in
  // the middle; opening, the left one slides left and the right one right along the rail above, over its sides
  function drawHeliDoors(k, a = 1) {
    const o = Math.round(6 * Math.max(0, Math.min(1, k)));
    for (const [x0, dir] of [[25 - o, -1], [31 + o, 1]]) {
      const x = x0 - 36, y = 14 - 18;
      P("#b09a64", x, y, 6, 7, a); P("#c8b47c", x, y, 6, 1, a); P("#8a764a", x, y + 7, 6, 1, a); P("#9a8656", x, y + 5, 6, 1, a); // (the stripe along its side, carried on)
      P("#5a4a2a", dir < 0 ? x : x + 5, y, 1, 8, a); // (its outer edge)
      P("#161a0c", x + 2, y + 1, 2, 2, a); P("#6fb4cc", x + 2, y + 2, 2, 1, a); P("#d8f2f8", x + 2, y + 2, 1, 1, a); // (its little window)
      P("#7a7a6a", dir < 0 ? x + 4 : x + 1, y + 4, 1, 1, a); // (its handle)
      P("#161a0c", x, y - 1, 6, 1, a); // (hung on the rail)
    }
    if (o === 0) P("#3a3020", 30 - 36, 14 - 18, 1, 8, a); // (the line where they meet)
  }

  // The camp's helicopter after the missile: its wreck where it crashed, nose in the dirt, its rotor blades bent, burning a
  // while, then smoking (it stays for good)
  function drawWreck(w, camX, time) {
    const X = w.x - camX;
    if (X < -80 || X > VIEW_W + 80) return;
    if (w.t < 1.2) drawExplosion(X, w.gy - 8, w.t);
    b.save();
    b.translate(Math.round(X), Math.round(w.gy - 9));
    b.rotate(0.32 * w.dir);
    b.scale(w.dir, 1);
    b.drawImage(sprites.heliShade, -36, -18);
    b.globalAlpha = 0.55; b.drawImage(sprites.heli[0], -36, -18); drawHeliDoors(0, 0.55); b.globalAlpha = 1; // (burnt dark)
    b.strokeStyle = "#1e2216"; b.lineWidth = 1.4; // (its rotor blades, bent and still)
    for (const [hx, hy, a] of [[-25, -14, 0.5], [-25, -14, 2.6], [21, -19, -0.3], [21, -19, 2.2]]) { b.beginPath(); b.moveTo(hx, hy); b.lineTo(hx + Math.cos(a) * 14, hy + Math.sin(a) * 6 - 2); b.lineTo(hx + Math.cos(a) * 20, hy + Math.sin(a) * 8 + 3); b.stroke(); }
    b.restore();
    const fire = Math.max(0, 1 - w.t / 6);
    if (fire > 0) { drawGlowAt("fire", 3, X, w.gy - 10, 0.7 * fire); for (let i = 0; i < 6; i++) P(i % 2 ? "#ffb040" : "#e84a2a", X - 12 + hash(i, Math.floor(time * 15)) * 24, w.gy - 18 + hash(Math.floor(time * 15), i) * 10, 2, 2, fire); }
    for (let i = 0; i < 10; i++) { const u = (time * 0.4 + i / 10) % 1; P(i % 2 ? "#5a5a58" : "#3a3a38", X - 4 + Math.sin(u * 6 + i) * 3 + u * 10, w.gy - 16 - u * 60, 3 + Math.round(u * 3), 3 + Math.round(u * 3), 0.45 * (1 - u)); } // (smoke, rising)
  }

  // The camp's ways out: the jet parked at its end (for the first one there), the helicopter standing past it (its doors
  // sliding open, rotors idling, then lifting off, or landing again), and on the main course flying in from the left with
  // them sitting in its doorway
  function drawCampHelis(world, camX, time) {
    const ph = world.level.parkedHeli;
    if (ph && ph.y > -40) drawHeliBody(ph.x - camX, ph.y, ph.pitch || 0, 1, time, ph.spin || 9, ph.door);
    if (world.level.parkedJet) drawParkedJet(world.level.parkedJet, camX, time);
    if (world.level !== Game.world.level) return;
    for (const w of world.wrecks) if (w.level === world.level) drawWreck(w, camX, time);
    for (const dh of world.dropHelis) {
      drawHeliBody(dh.x - camX, dh.y, dh.pitch, -1, time, dh.state === "hit" ? 6 : dh.spin || 26, dh.door);
      if (dh.state === "hit") { drawGlowAt("fire", 3, dh.x - camX, dh.y, 0.8); for (let i = 0; i < 6; i++) P(i % 2 ? "#ffb040" : "#e84a2a", dh.x - camX - 8 + hash(i, Math.floor(time * 20)) * 16, dh.y - 6 + hash(Math.floor(time * 20), i) * 10, 2, 2); }
      if (dh.missile) { // (the prairie's missile: the red button was pressed)
        const m = dh.missile;
        for (const q of m.trail) { const fade = Math.max(0, 1 - (time - q.t) * 3); if (fade > 0) { b.fillStyle = `rgba(150, 150, 160, ${0.6 * fade})`; b.fillRect(Math.round(q.x - camX), Math.round(q.y), 2, 2); } }
        b.save(); b.translate(Math.round(m.x - camX), Math.round(m.y)); b.rotate(m.angle || 0); b.drawImage(sprites.missile, -Math.floor(sprites.missile.width / 2), -Math.floor(sprites.missile.height / 2)); b.restore();
      }
      if (dh.boom && dh.boom.t < 1.2) drawExplosion(dh.boom.x - camX, dh.boom.y, dh.boom.t);
    }
  }

  // The jet at the camp's end: canopy open, a yellow ladder hooked on, an arrow bobbing over the cockpit; then shut with
  // its pilot inside, rolling (its engine lit), lifting its nose and climbing away, its ladder toppled over behind it
  function drawParkedJet(j, camX, time) {
    const X = j.x - camX, J = sprites.jet;
    const ladder = () => {
      const lx = j.ladderX - camX, fall = j.fallT === undefined ? 0 : Math.min(1, j.fallT) ** 2;
      if (lx < -20 || lx > VIEW_W + 20) return;
      b.save(); b.translate(Math.round(lx + 4), j.gy); b.rotate(fall * Math.PI / 2); b.drawImage(J.ladder, -4, -14); b.restore();
    };
    if (j.state === "gone" || X < -70 || X > VIEW_W + 70) { ladder(); return; }
    b.save();
    b.translate(Math.round(X + 23), Math.round(j.gy - j.lift)); // (it turns about its main wheels)
    b.rotate(j.pitch);
    if (j.state === "roll" || j.state === "climb") { // its engine lit
      drawGlowAt("fire", 1, -23, -10, 0.8);
      P("#ffd040", -26, -11, 3, 4); P("#ff7a1a", -29, -10, 3, 2); P("#fff0b0", -24, -10, 2, 2);
    }
    b.drawImage(j.lift > 10 ? J.fly : J.parked[j.k > 0.66 ? 2 : j.k > 0.2 ? 1 : 0], -23, -24);
    if (j.palette && j.state !== "wait") P(j.palette.c, 33 - 23, 8 - 24, 2, 2); // (whoever's flying it, in the cockpit)
    b.restore();
    ladder();
    if (j.state === "wait") { // a bobbing arrow: jump in here
      const ax = Math.round(X + 34), ay = Math.round(j.gy - 34 + Math.abs(Math.sin(time * 5)) * -4);
      [[-4, 9], [-3, 7], [-2, 5], [-1, 3], [0, 1]].forEach(([dx, w], i) => P("#24282e", ax + dx, ay + i - 1, w, 2)); P("#24282e", ax - 2, ay - 5, 5, 5); // (its dark outline)
      [[-3, 7], [-2, 5], [-1, 3], [0, 1]].forEach(([dx, w], i) => P("#d8b040", ax + dx, ay + i, w, 1)); P("#d8b040", ax - 1, ay - 4, 3, 4);
    }
  }

  // Coming back from the camp: the jet (the one from the camp's end, its wheels up, you in its cockpit) streaking in over the course, its bombs
  // falling, and then you, floating down under an olive parachute
  function drawJets(world, camX, time) {
    for (const bm of world.jetBombs) { // where each will land: a red mark on the ground, blinking faster as it comes
      if (bm.ty == null) continue;
      const x = Math.round(bm.tx - camX), y = bm.ty;
      if (x < -6 || x > VIEW_W + 6 || Math.floor(time * 16) % 2) continue;
      P("#2a0a08", x - 4, y - 2, 9, 3); P("#ff3a2a", x - 3, y - 1, 7, 1); P("#ff3a2a", x, y - 3, 1, 3, 0.9);
    }
    for (const bm of world.jetBombs) { const x = Math.round(bm.x - camX); if (x < -6 || x > VIEW_W + 6) continue; P("#2a2e1e", x - 1, Math.round(bm.y) - 1, 3, 2); P("#5a6a3a", x - 2, Math.round(bm.y) - 1, 1, 2); }
    for (const p of world.players) {
      const jt = p.jet;
      if (!jt || p.realm) continue;
      if (jt.phase === "fly") {
        const x = Math.round(jt.x - camX), y = JET.height;
        if (x < -40 || x > VIEW_W + 40) continue;
        for (let i = 1; i < 12; i++) P("#e8e0d0", x - 36 - i * 4, y + 3 + Math.sin(time * 20 + i) * 0.5, 4, 1, 0.5 - i * 0.04); // (its trail)
        drawGlowAt("fire", 1, x - 34, y + 3, 0.7);
        b.drawImage(sprites.jet.fly, x - 34, y - 11);
        P(p.palette.c, x - 1, y - 3, 2, 2); // (you, in the cockpit)
        P("#ffd040", x - 37, y + 2, 3, 3, 0.9); P("#fff0b0", x - 35, y + 3, 1, 1);
      } else { // the parachute: a dome of olive panels on lines down to you
        const x = Math.round(p.x - camX), y = Math.round(p.y);
        for (let i = -7; i <= 7; i++) { const top = y - 16 + Math.round((i * i) / 9); P(Math.abs(i) % 4 < 2 ? "#6e7a42" : "#e8e0c0", x + 3 + i, top, 1, 18 - 16 + 2); P("#3a4422", x + 3 + i, top - 1); }
        for (const d of [-6, 6]) for (let k = 0; k < 12; k++) P("#d8c89a", x + 3 + Math.round(d * (1 - k / 12)), y - 13 + k, 1, 1, 0.8);
      }
    }
  }

  // ---- The camp's towers (v8.19; looks chosen after mockups: T1 wooden watchtower, T3 steel lattice, T4 concrete; cover C1
  // tarp, C2 concrete roof, C3 crates; the truck V2, canvas-covered). Behind the fence they're drawn muted, smaller
  // A soldier: a runner in army clothes (helmet, olive shirt, khaki trousers), facing the way he looks, his rifle at his chest
  // (raised just before a burst), or an arm back to throw
  function drawSoldier(x, gy, pose, face, dim, mask) {
    const set = sprites.soldiers[(dim ? "dim" : "plain") + (mask ? "Mask" : "")];
    const frame = pose === "run" ? (Math.floor(Game.world.time * 10) % 2 ? set.run1 : set.run2) : pose === "throw" ? set.jump : set.idle;
    const top = gy - 12;
    b.save();
    if (face < 0) { b.translate(x * 2 + 8, 0); b.scale(-1, 1); }
    b.drawImage(frame, x, top);
    b.restore();
    const X = (dx, w = 1) => (face > 0 ? x + dx : x + 7 - dx - (w - 1));
    const gun = dim ? "#3a3a30" : "#22221c", wood = dim ? "#6a5a44" : "#5a4020";
    if (pose === "rifle" || pose === "aim" || pose === "run") { P(gun, X(3, 8), top + 6, 8, 1); P(wood, X(2, 2), top + 7, 2, 1); P(gun, X(10), top + 5); }
    if (pose === "raise") { P(gun, X(3, 4), top + 6, 4, 1); P(gun, X(7, 4), top + 5, 4, 1); P(wood, X(2, 2), top + 7, 2, 1); }
    if (pose === "throw") P(mask ? "#6a6e70" : "#3a4a2a", X(6, 2), top + 3, 2, 2); // (the grenade or canister in his raised hand)
  }
  function drawGlint(x, y, r) { // the sniper's scope catching the light: a little 4-point star
    P("#fff8d0", x, y);
    for (let i = 1; i <= r; i++) { const c = i === 1 ? "#fff8d0" : i < r ? "#ffe88a" : "#d8b04a"; P(c, x - i, y); P(c, x + i, y); P(c, x, y - i); P(c, x, y + i); }
    if (r > 2) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P("#ffe88a", x + dx, y + dy);
    if (r > 0) drawGlowAt("firefly", 0, x + 0.5, y + 0.5, 0.25 + r * 0.12);
  }
  function drawTowers(level, camX, time, front) {
    for (const tw of level.towers || []) {
      if (tw.front !== front) continue;
      const x = Math.round(tw.x - camX), gy = tw.gy, h = tw.h, top = gy - h, dim = !front;
      if (x < -40 || x > VIEW_W + 40) continue;
      if (tw.kind === "wood") { // legs, cross braces, a ladder; he stands on the floor behind the rail, under a tin roof
        const w = dim ? "#6e6248" : "#8a6a42", d = dim ? "#4a4434" : "#4a3a24";
        for (const lx of [x, x + 22]) P(d, lx, top + 8, 2, h - 8);
        for (let y = top + 14; y < gy - 4; y += 12) for (let i = 0; i < 22; i++) { P(w, x + 1 + i, y + Math.round(i * 10 / 22)); P(w, x + 1 + i, y + 10 - Math.round(i * 10 / 22)); }
        for (let y = top + 10; y < gy; y += 4) P(w, x + 17, y, 4, 1); P(d, x + 16, top + 8, 1, h - 8); P(d, x + 21, top + 8, 1, h - 8);
        P(d, x - 1, top - 13, 1, 19); P(d, x + 25, top - 13, 1, 19); // (corner posts up to the roof)
        drawTowerMan(tw, x, dim, time);
        P(d, x - 3, top + 6, 30, 3); P(w, x - 2, top + 7, 28, 1); // (the floor)
        P(d, x - 2, top + 1, 28, 1); P(w, x - 2, top + 2, 28, 2); P(d, x - 2, top + 4, 28, 2); for (let i = 0; i < 28; i += 5) P(d, x - 2 + i, top + 1, 1, 5); // (the rail, planks)
        P("#2a2c22", x - 6, top - 15, 36, 2); P(dim ? "#6a705e" : "#7a8268", x - 5, top - 16, 34, 1); P(dim ? "#5a604e" : "#626a52", x - 6, top - 13, 36, 1);
      } else if (tw.kind === "steel") { // a lattice mast, a little cabin on top: he's inside, seen through its window
        const s = dim ? "#6a7074" : "#4a5258", l = dim ? "#8a9094" : "#8a9298", inside = dim ? "#3a4044" : "#1e2428";
        for (let y = top + 10; y < gy; y++) { const k = (y - top) / h, sp = Math.round(4 + k * 6); P(s, x + 10 - sp, y); P(s, x + 12 + sp, y); }
        for (let y = top + 12; y < gy - 6; y += 10) { const k = (y - top) / h, sp = Math.round(4 + k * 6), n = 2 * sp + 2; for (let i = 0; i <= n; i++) { P(l, x + 10 - sp + i, y + Math.round(i * 9 / n)); P(l, x + 10 - sp + i, y + 9 - Math.round(i * 9 / n)); } }
        P(inside, x + 2, top - 6, 20, 15);
        drawTowerMan(tw, x, dim, time);
        P(s, x, top - 8, 24, 2); P(s, x, top - 6, 3, 16); P(s, x + 21, top - 6, 3, 16); P(s, x, top + 5, 24, 5); // (roof, sides, the wall under the window)
        P(l, x + 1, top - 7, 22, 1); P(l, x + 1, top + 5, 22, 1); for (let i = 3; i < 22; i += 6) P(s, x + i, top + 7, 1, 2);
        P(s, x - 2, top + 10, 28, 2); P(s, x + 11, top - 12, 1, 4); if (tw.threat !== "light") P(Math.floor(time * 1.5) % 2 ? "#ff4a3a" : "#7a2a22", x + 11, top - 13);
      } else { // concrete: a thick block on a pillar, a wide firing slit he looks out of
        const c = dim ? "#8a8a84" : "#8e8e86", d = dim ? "#6a6a66" : "#5e5e58", inside = dim ? "#3a3c3c" : "#1a1c1c";
        P(d, x + 7, top + 14, 12, h - 14); P(c, x + 8, top + 14, 10, h - 14); for (let y = top + 20; y < gy; y += 6) P(d, x + 8, y, 10, 1);
        P(inside, x + 2, top - 2, 22, 11);
        drawTowerMan(tw, x, dim, time);
        P(d, x - 1, top - 6, 28, 4); P(c, x, top - 5, 26, 2); // (the roof slab)
        P(d, x - 1, top - 2, 3, 16); P(c, x, top - 2, 2, 15); P(d, x + 24, top - 2, 3, 16); P(c, x + 24, top - 2, 2, 15); // (the side walls)
        P(d, x - 1, top + 8, 28, 6); P(c, x, top + 9, 26, 4); P(d, x + 1, top + 8, 24, 1); // (the wall under the slit)
        for (let i = 0; i < 4; i++) P(d, x + 3 + i * 6, top + 11, 1, 2);
      }
      if (tw.threat === "light") { // the searchlight on its roof, turned to where it's looking
        const ly = towerLamp(tw), on = tw.locked ? 1 : 0.7;
        P("#2a2a2a", x + 8, ly, 9, 5); P("#4a4a4a", x + 9, ly + 1, 7, 3); P("#3a3a3a", x + 11, ly + 5, 3, 3);
        const lx = x + (tw.face > 0 ? 16 : 7);
        P("#fffae0", lx, ly + 1, 2, 3); drawGlowAt("white", 1, lx + 1, ly + 2.5, on * 0.7);
      }
    }
  }
  // Who's up in a tower (drawn before its front walls, so he's inside it): a soldier (rifle up just before a burst, a muzzle
  // flash as he fires), the grenade or gas thrower (arm back), the sniper (in the back just his scope's glint; in front you see
  // him too), the searchlight (nobody to see)
  function drawTowerMan(tw, x, dim, time) {
    const face = tw.face || -1, sx = x + 8, feet = towerFeet(tw), chest = feet - 6;
    if (tw.threat === "light") return;
    if (tw.threat === "sniper") {
      const r = tw.state === "hold" ? (Math.floor(time * 16) % 2 ? 6 : 5) : tw.state === "glint" ? 1 + Math.round(tw.aim * 4) : Math.floor(time * 0.7 + tw.id) % 3 === 0 ? 1 : 0;
      tw.glintAt = { x: sx + 4 + face * 7, y: feet - 9, r }; // (drawn after the walls, over everything)
      return;
    }
    const pose = tw.threat === "soldier" ? (tw.state === "idle" ? "rifle" : "raise") : tw.state === "wind" || tw.thrown > 0 ? "throw" : "stand";
    drawSoldier(sx, feet, pose, face, dim, tw.threat === "gas");
  }
  // On top of the towers' walls: muzzle flashes and the sniper's glint
  function drawTowerFlashes(level, camX, time) {
    for (const tw of level.towers || []) {
      const x = Math.round(tw.x - camX); if (x < -40 || x > VIEW_W + 40) continue;
      const face = tw.face || -1, mx = x + 12 + face * 8, my = towerFeet(tw) - 6;
      if (tw.flash > 0) { // a muzzle flash: a white-hot star with a yellow glow
        P("#fff8d0", mx - 1, my - 1, 3, 3); P("#ffd040", mx + face * 2, my, 2, 1); P("#ffd040", mx, my - 2, 1, 1); P("#ffd040", mx, my + 2, 1, 1);
        drawGlowAt("fire", 1, mx + 0.5, my + 0.5, 0.8);
      }
      if (tw.threat === "soldier" && tw.state === "raise" && Math.floor(time * 12) % 2) P("#ff5a3a", mx, my - 1); // (a glint on the raised barrel: a burst is coming)
      if (tw.threat === "sniper" && tw.glintAt && tw.glintAt.r > 0) drawGlint(tw.glintAt.x, tw.glintAt.y, tw.glintAt.r);
    }
  }
  function drawCovers(level, camX) {
    for (const cv of level.covers || []) {
      const x = Math.round(cv.x - camX), gy = cv.gy;
      if (x < -40 || x > VIEW_W + 10) continue;
      if (cv.kind === "tarp") { // (a light canvas with a dark edge: it has to stand out against the green hills)
        P("#2a2a1a", x + 1, gy - 18, 2, 18); P("#2a2a1a", x + 25, gy - 12, 2, 12);
        for (let i = 0; i < 30; i++) { const y = gy - 20 + Math.round(i * 7 / 30); P("#2a2a1a", x + i - 1, y, 1, 4); P(i % 5 ? "#b8a874" : "#9a8a5a", x + i - 1, y + 1, 1, 2); }
        P("#2a2a1a", x - 2, gy - 20, 1, 3); P("#2a2a1a", x + 29, gy - 13, 1, 3); }
      else if (cv.kind === "roof") { P("#4a4a44", x - 1, gy - 17, 32, 6); P("#8e8e86", x, gy - 16, 30, 2); P("#6a6a64", x, gy - 14, 30, 2); P("#4a4a44", x + 2, gy - 11, 3, 11); P("#4a4a44", x + 25, gy - 11, 3, 11); }
      else for (const [cx, cy] of [[0, -10], [13, -10], [6, -20]]) { P("#3a3018", cx + x, gy + cy, 12, 10); P("#8a7a4a", x + cx + 1, gy + cy + 1, 10, 8); P("#3a3018", x + cx + 5, gy + cy + 1, 1, 8); }
    }
  }
  const coverTop = (cv) => cv.gy - (cv.kind === "tarp" ? 19 : cv.kind === "roof" ? 17 : 20);
  function drawTowerShots(world, camX, time, viewer) {
    const level = world.level;
    drawTowerFlashes(level, camX, time);
    for (const tw of level.towers || []) { // the searchlights' beams: a soft cone to a bright pool of light on the ground (or on the cover's roof)
      if (tw.threat !== "light" || tw.spotX === undefined) continue;
      const lx = tw.x + 12 + (tw.face > 0 ? 5 : -4) - camX, ly = towerLamp(tw) + 2.5, sx = tw.spotX - camX;
      if (Math.max(lx, sx) < -30 || Math.min(lx, sx) > VIEW_W + 30) continue;
      const cv = level.covers.find((c) => tw.spotX >= c.x - 4 && tw.spotX <= c.x + c.w + 4);
      let gy = cv ? coverTop(cv) : (level.groundTop(tw.spotX) ?? tw.gy);
      if (tw.locked && !tw.locked.onGround) gy = Math.min(gy, Math.round(tw.locked.y + HITBOX_H)); // (on you in the air: the light follows you up)
      const pulse = tw.locked ? 0.5 + 0.5 * Math.sin(time * 18) : 0, col = tw.locked ? "255,225,190" : "255,250,215";
      for (const [wd, a] of [[16, 0.1], [11, 0.12], [6, 0.14]]) { // (layers: soft at the edge, brighter in the middle)
        b.fillStyle = `rgba(${col},${a + pulse * 0.05})`; b.beginPath(); b.moveTo(lx, ly - 1); b.lineTo(lx, ly + 2); b.lineTo(sx + wd, gy); b.lineTo(sx - wd, gy); b.closePath(); b.fill();
      }
      for (const [rx, ry, a] of [[17, 3.5, 0.18], [11, 2.5, 0.25], [5, 1.5, 0.35]]) { b.fillStyle = `rgba(255,255,235,${a + pulse * 0.1})`; b.beginPath(); b.ellipse(sx, gy, rx, ry, 0, 0, 7); b.fill(); }
      if (tw.locked) { P("#ff4a3a", sx - 2, gy - 1, 5, 1); drawGlowAt("red", 1, sx, gy - 1, 0.5 + pulse * 0.4); }
    }
    for (const s of world.towerShots || []) { // tracers: a bright head, a glowing trail
      if (s.only && s.only !== viewer) continue; // (the scenery sniper's shots: only for the one he's after)
      const x = s.x - camX; if (x < -10 || x > VIEW_W + 10) continue;
      const len = Math.hypot(s.vx, s.vy), ux = s.vx / len, uy = s.vy / len, n = s.sniper ? 18 : 7;
      for (let i = n - 1; i >= 0; i--) P(i === 0 ? "#ffffff" : i < 3 ? (s.sniper ? "#ffffff" : "#fff2a0") : s.sniper ? "#ffe8c0" : "#ff9a3a", x - ux * i, s.y - uy * i, 1, 1, 1 - i / n);
      drawGlowAt(s.sniper ? "white" : "fire", 0, x, s.y, s.sniper ? 0.7 : 0.5);
    }
    for (const g of world.grenades || []) {
      const x = Math.round(g.x - camX), y = Math.round(g.y); if (x < -30 || x > VIEW_W + 30) continue;
      if (g.gas) { // a canister, tumbling, puffing a trail of gas
        const k = Math.floor(g.t * 12) % 2;
        P("#1e2226", x - 2, y - 3 + k, 4, 5 - k); P("#6a7078", x - 1, y - 3 + k, 2, 4 - k); P("#e0e0d0", x - 2, y - 1, 4, 1);
        for (let i = 1; i < 5; i++) P("#d8dcc0", x - Math.sign(g.vx || -1) * i * 3, y - 3 - i, 2, 2, 0.5 - i * 0.1);
        continue;
      }
      const left = TOWERS.grenade.fuse - g.t, on = Math.floor(time * (left < 0.7 ? 16 : 6)) % 2;
      P("#1a1c12", x - 2, y - 3, 5, 4); P("#4a5a2a", x - 1, y - 3, 3, 3); P("#6a7a3a", x - 1, y - 3, 1, 1); P("#8a8a7a", x, y - 4, 2, 1);
      if (on) { P("#ff3a2a", x + 1, y - 5); drawGlowAt("red", 0, x + 1.5, y - 4.5, 0.8); }
      if (!g.rolling) P("#ffb040", x + 2, y - 5, 1, 1, 0.8); // (the fuse fizzing as it flies)
    }
  }
  function drawTrucks(world, camX, time) {
    for (const k of world.trucks || []) {
      const x = Math.round(k.x - camX), gy = k.gy; if (x < -80 || x > VIEW_W + 80) continue;
      const bob = k.state === "in" || k.state === "off" ? Math.round(Math.sin(time * 30)) * 0.5 : 0, y = Math.round(gy + bob);
      P("#1a1c12", x, y - 22, 18, 16); P("#6a6a3a", x + 1, y - 21, 16, 14); P("#8ab4c4", x + 2, y - 19, 8, 5); P("#c8e0e8", x + 3, y - 19, 2, 2); P("#1a1c12", x - 2, y - 10, 4, 4);
      P("#1a1c12", x + 18, y - 30, 42, 24); P("#7a7a4a", x + 19, y - 29, 40, 22); for (let i = 1; i < 4; i++) P("#6a6a3a", x + 19 + i * 10, y - 29, 1, 22); P("#2a2a1a", x + 54, y - 26, 5, 18);
      P("#e8e8d8", x + 34, y - 21, 8, 5); P("#7a7a4a", x + 35, y - 20, 6, 3); P("#e8e8d8", x + 37, y - 20, 2, 3); // (a white star on its side)
      const spin = Math.floor(k.x / 3) % 2;
      for (const wx of [x + 6, x + 36, x + 50]) { P("#1a1a1a", wx, gy - 7, 8, 7); P("#5a5a5a", wx + 2, gy - 5, 4, 3); P("#3a3a3a", wx + 3 + spin, gy - 4, 1, 1); }
      P("#fff2b0", x - 1, y - 15, 2, 2); if (k.state === "in" || k.state === "off") drawGlowAt("white", 1, x - 1, y - 14, 0.5);
      if (k.state === "in" || k.state === "off") for (let i = 0; i < 3; i++) P("#b8a880", x + 62 + i * 4 + (Math.floor(time * 20) % 3), gy - 2 - i, 3, 2, 0.4 - i * 0.1); // (dust behind it)
      for (const m of k.men) if (!m.gone) {
        const mx = Math.round(m.x - camX);
        drawSoldier(mx, gy, m.run ? "run" : m.aiming > 0 ? "raise" : "rifle", m.face, false, false);
        if (m.flash > 0) { const fx = mx + 4 + m.face * 8; P("#fff8d0", fx - 1, gy - 7, 3, 3); drawGlowAt("fire", 1, fx, gy - 6, 0.8); }
      }
    }
  }
  function drawGas(world, camX, time) { // soft rolling puffs, pale yellow-green, thick in the middle and wispy at the edges
    for (const c of world.gasClouds || []) {
      const x = c.x - camX; if (x < -50 || x > VIEW_W + 50) continue;
      const grow = Math.min(1, c.t / 0.5), fade = Math.min(1, (TOWERS.gas.life - c.t) / 0.6), W = TOWERS.gas.width / 2 * grow;
      for (let i = 0; i < 18; i++) {
        const a = hash(i, c.seed) * Math.PI * 2, r = 0.25 + hash(c.seed, i) * 0.75, roll = time * (0.6 + hash(i, 7)) + i;
        const px = x + Math.cos(a + roll * 0.3) * W * r, py = c.gy - 6 - (0.5 + 0.5 * Math.sin(a)) * 14 * grow * (1 - r * 0.3) - Math.sin(roll) * 1.5;
        const size = Math.round((9 - r * 4) * (0.6 + 0.4 * grow));
        drawPuff(px, py, size, ["#d8dcb0", "#c4cc94", "#e4e6c8", "#b4bc84"][i % 4], 0.5 * fade * (1.1 - r * 0.5));
      }
    }
  }
  function drawPuff(x, y, r, c, a) { // a round-ish blob of pixels
    for (let dy = -r; dy <= r; dy++) { const w = Math.round(Math.sqrt(r * r - dy * dy)); P(c, x - w, y + dy * 0.6, w * 2, 1, a); }
  }

  // The sniper in the scenery's watchtower (v8.38): only his scope's glint in its hut, growing, then flashing
  function drawBgSniper(p) {
    const s = p.bgSniper;
    if (!s || !s.spot) return;
    const r = s.state === "hold" ? (Math.floor(Game.world.time * 16) % 2 ? 6 : 5) : s.state === "glint" ? 1 + Math.round(s.aim * 4) : Math.floor(Game.world.time * 0.7) % 3 === 0 ? 1 : 0;
    if (r > 0) drawGlint(Math.round(s.spot.sx), s.spot.y, r);
  }

  // The camp's tripwires: two short stakes and a thin wire between them, low, a glint running along it now and then; snapped
  // (for whoever tripped it): its two ends hanging off the stakes
  function drawTripwires(level, viewer, camX, time) {
    const W = TRIPWIRE;
    for (const w of level.wires || []) {
      const x = Math.round(w.x - camX), gy = w.gy, y = gy - W.height;
      if (x < -20 || x > VIEW_W + 4) continue;
      for (const sx of [x, x + W.width]) { P("#2a2418", sx - 1, y - 2, 2, W.height + 2); P("#6a5a3a", sx - 1, y - 2, 1, 1); }
      if (viewer.wireCut.has(w.id)) { P("#9a9e98", x + 1, y, 3, 1); P("#9a9e98", x + 4, y + 1, 1, 2); P("#9a9e98", x + W.width - 3, y, 3, 1); P("#9a9e98", x + W.width - 4, y + 1, 1, 2); continue; }
      P("#b8bcb4", x, y, W.width, 1);
      const g = (time * 1.3 + w.id * 0.37) % 2.2; if (g < 0.5) P("#ffffff", x + Math.round(g / 0.5 * W.width), y, 2, 1); // (a glint running along it)
    }
  }
  // The flare shooting up (red, a smoke trail), then the jet streaking over, missiles dropping, each with its blinking red mark
  function drawAirstrikes(world, camX, time) {
    const W = TRIPWIRE;
    for (const a of world.airstrikes || []) {
      const u = Math.min(1, a.t / 0.8), fx = a.x - camX + u * 30, fy = a.gy - 6 - (1 - (1 - u) * (1 - u)) * (a.gy - 20);
      if (a.t < 3) {
        for (let k = 1; k < 12; k++) { const v = Math.max(0, u - k * 0.03); P("#c8c4bc", a.x - camX + v * 30, a.gy - 6 - (1 - (1 - v) * (1 - v)) * (a.gy - 20) + 2, 2, 2, 0.5 - k * 0.04); }
        const lit = a.t < 2.6 ? 1 : (3 - a.t) / 0.4;
        P("#ffd0c0", fx - 1, fy - 1, 3, 3, lit); P("#ff3a2a", fx, fy, 1, 1, lit); drawGlowAt("red", 2, fx, fy, 0.8 * lit);
      }
      for (const m of a.missiles) {
        const mx = m.x - camX;
        if (m.state === "fall" && m.gy !== null) {
          const k = m.t / W.fall, my = W.y + 6 + (m.gy - W.y - 6) * k * k;
          if (Math.floor(time * 10) % 2) { P("#ff2a2a", mx - 3, m.gy - 1, 7, 1); P("#ff2a2a", mx, m.gy - 3, 1, 3); }
          P("#2a2c30", mx - 1, my - 5, 3, 6); P("#e8c030", mx - 1, my - 2, 3, 1); P("#ff9a3a", mx, my - 8, 1, 3, 0.8);
        }
      }
      if (a.plane) { const px = a.plane.x - camX; if (px > -80 && px < VIEW_W + 80) { b.drawImage(sprites.jet.fly, Math.round(px - 34), W.y - 11); for (let k = 1; k < 24; k++) P("#e8ece6", px - 34 - k * 4, W.y + 1, 4, 1, 0.5 - k * 0.02); } }
    }
  }

  // The camp's landmines: a small olive disc half-sunk in the dirt, a red light blinking on top (armed: lit, flashing fast);
  // blown: a little scorched dent. Each runner sees their own
  function drawMines(level, viewer, camX, time) {
    for (const m of level.mines || []) {
      const x = Math.round(m.x - camX), gy = m.gy;
      if (x < -10 || x > VIEW_W + 10) continue;
      const st = viewer.mineState.get(m.id);
      if (st && st.state === "blown") { P("#2a2014", x - 4, gy, 9, 1); P("#1a140c", x - 2, gy + 1, 5, 1); continue; }
      P("#1a1c12", x - 4, gy - 3, 9, 3); P("#4a5030", x - 3, gy - 3, 7, 2); P("#6a7044", x - 2, gy - 3, 5, 1); P("#6a5a3a", x - 5, gy - 1, 11, 1); // (the disc, dirt heaped round it)
      const armed = st && st.state === "armed", on = armed ? Math.floor(time * 16) % 2 : Math.floor(time * 2) % 2;
      P(on ? "#ff3a2a" : "#5a1a1a", x, gy - 4, 1, 1);
      if (on) drawGlowAt("red", 0, x + 0.5, gy - 4, armed ? 0.9 : 0.5);
    }
  }

  // The camp's red button (design R2): a grey control desk on sandbags, two dials, a row of lamps, the button on a striped
  // stand under a glass cover. Pressed: the glass smashed (shards left round its edge), the button down, the lamps flashing.
  // A key hint over it when you're close enough to press it
  function drawNukeButton(level, viewer, camX, time) {
    const nb = level.nukeButton;
    if (!nb) return;
    const x = Math.round(nb.x - camX), gy = nb.gy, on = nb.state === "pressed";
    if (x < -30 || x > VIEW_W + 30) return;
    for (let i = 0; i < 3; i++) { P("#8a7a5a", x - 4 + i * 9, gy - 4, 9, 4); P("#a8986e", x - 4 + i * 9, gy - 4, 9, 1); P("#5a4e36", x - 4 + i * 9 + 8, gy - 4, 1, 4); }
    P("#1a1e12", x, gy - 13, 20, 9); P("#7a7e72", x + 1, gy - 12, 18, 8); P("#9a9e90", x + 1, gy - 12, 18, 1);
    for (let i = 0; i < 18; i++) P((i + 1) % 4 < 2 ? "#e8c030" : "#1a1a10", x + 1 + i, gy - 6, 1, 1);
    P("#1a1e12", x + 6, gy - 16, 8, 3); for (let i = 0; i < 8; i++) P(i % 4 < 2 ? "#e8c030" : "#1a1a10", x + 6 + i, gy - 16, 1, 1);
    const sunk = on && nb.t >= NUKE.slam; // (pressed: the button's pushed right down into its collar)
    P("#1a1a10", x + 6, gy - 17, 8, 2); // (its collar)
    if (sunk) { P("#2a0606", x + 7, gy - 18, 6, 2); P("#ff6a4a", x + 8, gy - 18, 4, 1); }
    else { P("#2a0606", x + 7, gy - 20, 6, 4); P("#d02a1a", x + 8, gy - 20, 4, 3); P("#ffc0b0", x + 8, gy - 20); }
    for (const dx of [2, 16]) { P("#1a1e12", x + dx - 1, gy - 11, 3, 3); P("#e8e8d8", x + dx, gy - 10); P("#1a1e12", x + dx, gy - 11 + (on ? 2 : 0)); }
    for (let i = 0; i < 4; i++) P(on ? (Math.floor(time * 6 + i) % 2 ? "#ff3a2a" : "#ffd040") : "#2a3a2a", x + 6 + i * 2, gy - 9);
    if (!on) { // the glass cover, catching the light
      P("#c8e8ff", x + 6, gy - 21, 8, 1, 0.6); P("#c8e8ff", x + 6, gy - 20, 1, 3, 0.4); P("#c8e8ff", x + 13, gy - 20, 1, 3, 0.4); P("#ffffff", x + 8, gy - 21, 2, 1, 0.7);
      const near = viewer.realm === level && !viewer.dead && Math.abs(viewer.x + HITBOX_W / 2 - (nb.x + 10)) <= NUKE.near;
      if (near) { const k = ["S", "DOWN", "G", "K"][Game.world.players.indexOf(viewer)] || "S", w = k.length * 4 + 4, bob = Math.round(Math.sin(time * 6)); P("#1a1a10", x + 10 - w / 2, gy - 31 + bob, w, 7); P("#ff3a2a", x + 11 - w / 2, gy - 30 + bob, w - 2, 5); drawTinyText(k, x + 12 - w / 2, gy - 29 + bob); }
    } else if (nb.t < NUKE.slam) { // the glass cracking under the fist, a moment before it bursts
      P("#c8e8ff", x + 6, gy - 21, 8, 1, 0.7); P("#ffffff", x + 9, gy - 21, 1, 1); P("#ffffff", x + 8, gy - 22, 1, 1); P("#ffffff", x + 11, gy - 22, 1, 1); P("#ffffff", x + 7, gy - 20, 1, 2, 0.8); P("#ffffff", x + 12, gy - 20, 1, 2, 0.8);
    } else { // smashed: jagged shards left round the rim, a crack or two
      P("#c8e8ff", x + 6, gy - 20, 1, 2, 0.5); P("#c8e8ff", x + 7, gy - 21, 1, 1, 0.5); P("#c8e8ff", x + 13, gy - 20, 1, 2, 0.5); P("#c8e8ff", x + 12, gy - 21, 1, 1, 0.4);
      P("#e8f4ff", x + 3, gy - 13, 1, 1, 0.7); P("#e8f4ff", x + 17, gy - 13, 1, 1, 0.7); P("#e8f4ff", x - 2, gy - 4, 1, 1, 0.6); P("#e8f4ff", x + 22, gy - 4, 1, 1, 0.6); // (bits of glass on the desk and the sandbags)
      if (Math.floor(time * 3) % 2) drawGlowAt("red", 0, x + 10, gy - 18, 0.6);
    }
    if (on && nb.t < 0.5) { // the fist: slams down onto the glass, stays a moment, lifts away
      const k = nb.t < NUKE.slam ? nb.t / NUKE.slam : nb.t < 0.3 ? 1 : 1 - (nb.t - 0.3) / 0.2, fy = Math.round(gy - 34 + 13 * k * k), fx = x + 7;
      const col = (nb.by && nb.by.palette && nb.by.palette.c) || "#e43b44";
      P(col, fx + 1, fy - 12, 4, 6); P("#2a1d1a", fx, fy - 6, 7, 1); // (a sleeve in the presser's colour)
      P("#2a1d1a", fx - 1, fy - 5, 8, 6); P("#f4c08c", fx, fy - 5, 6, 5); P("#d8a070", fx, fy - 2, 6, 1); P("#d8a070", fx + 2, fy - 5, 1, 3); P("#d8a070", fx + 4, fy - 5, 1, 3); // (the fist, knuckles down)
      if (nb.t >= NUKE.slam && nb.t < NUKE.slam + 0.1) for (const [dx, dy] of [[-4, 0], [11, 0], [-2, -4], [9, -4]]) P("#ffffff", fx + dx, gy - 19 + dy, 2, 1, 0.9); // (impact lines)
    }
    drawNukeLaunch(nb, x, gy, time);
  }

  // The silo beside the red button: a steel hatch flush with the ground. Pressed: its doors slide apart, smoke billows out
  // and the missile roars up out of it on a column of flame, tipping a little as it climbs off the top of the screen; its
  // smoke trail hangs in the sky and spreads out
  function drawNukeLaunch(nb, x, gy, time) {
    const hx = x + NUKE.hatch, t = nb.state === "pressed" ? nb.t : 0;
    const open = Math.max(0, Math.min(1, (t - 0.12) / 0.25)), half = Math.round(9 * (1 - open));
    P("#1a1c1c", hx - 11, gy - 1, 22, 2); P("#0a0a0a", hx - 9, gy, 18, 3); // (the rim and the dark shaft)
    for (const side of [-1, 1]) { // the doors
      const dx = side < 0 ? hx - 9 - (9 - half) : hx + (9 - half);
      P("#5a5e62", dx, gy - 1, half, 2); for (let i = 0; i < half; i++) if ((i + (side < 0 ? 0 : 1)) % 4 < 2) P("#e8c030", dx + i, gy - 1, 1, 1);
    }
    if (!t) return;
    const L0 = 0.35, A = 380, rise = (s) => (s < L0 ? 0 : 0.5 * A * (s - L0) * (s - L0)); // (how far up it is at time s)
    const at = (s) => ({ x: hx + 0.5 + 0.12 * rise(s) * rise(s) / 60, y: gy + 18 - rise(s) });
    for (let s = L0; s < Math.min(t, L0 + 1.4); s += 0.04) { // the smoke: puffs left along the way, swelling and thinning as they hang there
      const p = at(s), age = t - s, r = 2 + age * 5, a = Math.max(0, 0.55 - age * 0.14);
      if (p.y > gy || a <= 0) continue;
      drawPuffAt(p.x + Math.sin(s * 40) * age * 3, p.y + age * 2, Math.min(9, r), age < 0.15 ? "#ffd8a0" : "#d8d8d0", a);
    }
    if (t > 0.15 && t < 3) for (let i = 0; i < 6; i++) { // smoke boiling out of the hatch along the ground
      const age = (t - 0.15) % 1.2, side = i % 2 ? 1 : -1;
      drawPuffAt(hx + side * (6 + age * 20 + i * 3), gy - 3 - age * 4, 3 + age * 4, "#c8c8c0", Math.max(0, 0.5 - age * 0.4) * Math.min(1, 3 - t));
    }
    if (t < L0 || t > L0 + 1.4) return;
    const m = at(t), tilt = Math.min(0.25, rise(t) / 600);
    if (m.y < -40) return;
    b.save(); b.beginPath(); b.rect(-50, -100, VIEW_W + 100, gy + 100); b.clip(); // (it comes up out of the ground)
    b.translate(Math.round(m.x), Math.round(m.y)); b.rotate(tilt);
    const fl = 6 + Math.round(Math.random() * 4); // the flame under its tail
    P("#ff7a1a", -2, 10, 5, fl); P("#ffd040", -1, 10, 3, fl - 3); P("#ffffff", 0, 10, 1, 3);
    const W = [1, 2, 3, 4, 5, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 6, 6]; // (nose up: its width row by row from the nose down)
    W.forEach((w, j) => { const yy = -10 + j, x0 = -Math.floor(w / 2); P("#16181c", x0 - 1, yy, w + 2, 1); P(j >= 11 && j <= 12 ? "#e8c030" : j < 4 ? "#3a3e44" : "#5a626a", x0, yy, w, 1); if (w > 2) P("#9aa2aa", x0 + 1, yy, 1, 1); });
    P("#16181c", -6, 6, 13, 1); P("#16181c", -6, 4, 1, 6); P("#16181c", 6, 4, 1, 6); P("#4a5258", -5, 5, 2, 4); P("#4a5258", 4, 5, 2, 4); // (the fins)
    b.restore();
    if (m.y < gy) drawGlowAt("fire", 2, m.x, Math.min(gy, m.y + 14), 0.8);
  }
  function drawPuffAt(x, y, r, c, a) { r = Math.max(1, Math.round(r)); for (let dy = -r; dy <= r; dy++) { const w = Math.round(Math.sqrt(r * r - dy * dy)); P(c, x - w, y + dy, w * 2, 1, a); } }

  // A few tiny letters (the red button's key hint): 3 x 5 pixel letters, white
  function drawTinyText(s, x, y) {
    const F = { S: ["111", "100", "111", "001", "111"], D: ["110", "101", "101", "101", "110"], O: ["111", "101", "101", "101", "111"], W: ["101", "101", "101", "111", "101"], N: ["101", "111", "111", "111", "101"], G: ["111", "100", "101", "101", "111"], K: ["101", "110", "100", "110", "101"] };
    [...s].forEach((ch, k) => (F[ch] || []).forEach((row, j) => [...row].forEach((v, i) => { if (v === "1") P("#ffffff", x + k * 4 + i, y + j); })));
  }

  // Where a nuke landed: a small crater sunk into the ground, glowing a faint green, and fallout drifting down round it
  function drawCraters(level, camX, time) {
    for (const c of level.craters || []) {
      const x = c.x - camX, gy = c.gy;
      if (x < -NUKE.fallout - 10 || x > VIEW_W + NUKE.fallout + 10) continue;
      drawGlowAt("green", 1, x, gy - 1, 0.35 + 0.1 * Math.sin(time * 2));
      P("#2a1e12", x - 8, gy, 16, 2); P("#1a120a", x - 6, gy + 2, 12, 2); P("#3a2a1a", x - 10, gy - 1, 3, 1); P("#3a2a1a", x + 7, gy - 1, 3, 1);
      for (let k = -8; k <= 8; k += 3) P("#6aff5a", x + k, gy + (k % 2 ? 0 : 1), 1, 1, 0.5 + 0.4 * Math.abs(Math.sin(time * 3 + k)));
      for (let i = 0; i < 18; i++) { // fallout: specks of ash drifting down, round and round
        const u = (time * 0.12 + hash(i, 7)) % 1, fx = x + (hash(i, 3) - 0.5) * 2 * NUKE.fallout + Math.sin(time + i) * 3, fy = gy - 70 + u * 70;
        P(i % 3 ? "#8a9a72" : "#b8ff9a", fx, fy, 1, 1, 0.7 * Math.min(1, (1 - u) * 4));
      }
    }
  }

  // Nukes. The warning: a red target circle round whoever it's for, a siren; in the last moments the warhead plunges in from
  // high above, fast (a sleek white-grey warhead, black nose band, tail fins), a bright streak and heat shimmer behind it.
  // The blast is massive: a blinding flash, a fireball swelling bigger than the screen, a shockwave racing along the ground,
  // the sky burning orange, then a mushroom cloud towering up past the top of the screen, its cap churning, glowing from below
  function drawNukes(world, camX, time) {
    for (const n of world.nukes || []) {
      const x = n.x - camX, gy = n.level.groundTop(n.x) ?? VIEW_H - 8;
      if (x < -40 || x > VIEW_W + 40) continue;
      const blink = Math.floor(time * 8) % 2;
      for (let a = 0; a < 32; a++) { const t = a / 32 * Math.PI * 2; P("#ff2a2a", x + Math.cos(t) * 12, gy - 1 + Math.sin(t) * 3, 1, 1, blink ? 1 : 0.5); }
      P("#ff2a2a", x - 14, gy - 1, 28, 1, 0.35); P("#ff2a2a", x, gy - 8, 1, 10, 0.35);
      const fallT = NUKE.warn - n.t; // (it comes in for the last NUKE.plunge seconds, very fast)
      if (fallT > NUKE.plunge) continue;
      const k = 1 - fallT / NUKE.plunge, y = -60 + (gy + 60) * k * k;
      for (let i = 1; i < 26; i++) P(i < 6 ? "#fff8e0" : "#e8e4d8", x - 0.5 + Math.sin(time * 40 + i) * (i > 8 ? 1 : 0), y - 16 - i * 4, i < 6 ? 2 : 1, 4, Math.max(0, 0.8 - i * 0.03)); // (its streak)
      // the warhead, nose down: a fat dark-grey body, a yellow band, a pointed nose, flared tail fins in a ring
      const W = [5, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 6, 6, 5, 4, 3, 2, 1]; // (its width, row by row from the tail down to the nose)
      W.forEach((w, j) => { const yy = y - 20 + j, x0 = x - Math.floor(w / 2); P("#16181c", x0 - 1, yy, w + 2, 1); P(j >= 7 && j <= 8 ? "#e8c030" : j >= 16 ? "#3a3e44" : "#5a626a", x0, yy, w, 1); if (w > 2) P("#9aa2aa", x0 + 1, yy, 1, 1); });
      P("#16181c", x - 6, y - 23, 13, 1); P("#16181c", x - 6, y - 23, 1, 6); P("#16181c", x + 6, y - 23, 1, 6); P("#4a5258", x - 5, y - 22, 2, 4); P("#4a5258", x + 4, y - 22, 2, 4); // (the fins and their ring)
      drawGlowAt("white", 1, x, y - 8, 0.2);
    }
    for (const bm of world.nukeBooms || []) {
      const x = bm.x - camX, gy = bm.gy, t = bm.t;
      if (x < -VIEW_W * 1.5 || x > VIEW_W * 2.5) continue;
      const end = NUKE.cloud, fade = Math.max(0, Math.min(1, (end - t) / 1.5));
      // the sky burning orange behind it all
      if (t > 0.1) { b.fillStyle = `rgba(255, 120, 40, ${0.35 * Math.min(1, (t - 0.1) * 3) * fade})`; b.fillRect(0, 0, VIEW_W, VIEW_H); }
      // the shockwave: a ring racing out, and a wall of dust rolling along the ground both ways
      if (t < 1.4) {
        const R = 30 + t * 420, a = Math.max(0, 1 - t / 1.4);
        b.strokeStyle = `rgba(255, 255, 240, ${0.7 * a})`; b.lineWidth = 3; b.beginPath(); b.ellipse(x, gy - 4, R, R * 0.55, 0, Math.PI, 2 * Math.PI); b.stroke();
        const reach = Math.min(VIEW_W * 1.5, t * 380);
        for (let dx = -reach; dx <= reach; dx += 3) { const h = 10 * (1 - Math.abs(dx) / (reach + 1)) + 4 * Math.sin(dx * 0.3 + t * 9); if (h > 0) P(Math.abs(dx) % 6 < 3 ? "#b08a60" : "#d8a868", x + dx, gy - h, 3, h, 0.8 * a + 0.2); }
      }
      // the fireball, swelling, then rising into the cap; the stem climbing up to it. Both built of churning billows: white-hot
      // and yellow at the heart, orange, then dark brown smoke at the edges and on top; cooling as it rises
      const grow = 1 - Math.pow(1 - Math.min(1, t / 1.1), 3), rise = Math.min(1, Math.max(0, (t - 0.4) / 2.2));
      const capY = gy - 20 - rise * (VIEW_H + 10), capR = 40 + 75 * grow, fy = rise > 0 ? capY : gy - 10 - capR * 0.5;
      const heat = Math.max(0, 1 - t / 3); // (1 just after: white-hot; 0: cold smoke)
      const shade = (u, v) => { // u: how far out from the heart (0..1), v: how high up in it (-1 top .. 1 bottom)
        const hot = heat * (1 - u) * 1.6 + (v > 0.2 ? 0.35 * heat : 0);
        if (hot > 1.1) return [255, 250, 225]; if (hot > 0.8) return [255, 214, 110]; if (hot > 0.5) return [250, 150, 50]; if (hot > 0.28) return [200, 92, 36];
        return v > 0.3 ? [150, 92, 60] : [104 + v * 20, 78 + v * 10, 62];
      };
      const billow = (bx, by, br, u, v) => { const [cr, cg, cb] = shade(u, v); b.fillStyle = `rgba(${cr | 0}, ${cg | 0}, ${cb | 0}, ${fade})`; b.beginPath(); b.arc(Math.round(bx), Math.round(by), Math.max(1, br), 0, Math.PI * 2); b.fill(); };
      if (rise > 0) { // the stem, churning upward
        const top = fy + capR * 0.3;
        for (let yy = gy - 6, k = 0; yy > top; yy -= 5, k++) { const u = (gy - yy) / (gy - top + 1), w = 9 + (1 - u) * 9; for (const side of [-1, 1]) billow(x + side * w * 0.45 + Math.sin(k * 1.7 + time * 5) * 2, yy, w * 0.55, 0.6 + 0.3 * u, 0.5); }
        const ringY = gy - (gy - top) * 0.45; for (let k = 0; k < 9; k++) billow(x + (k - 4) * 8, ringY + Math.sin(k + time * 3) * 2, 6, 0.9, 0.2); // (the collar of cloud round it)
      }
      const N = 46;
      for (let i = 0; i < N; i++) { // back to front: the outer, darker billows first, the hot heart on top
        const j = N - 1 - i, ang = hash(j, 11) * Math.PI * 2 + time * (0.4 + hash(j, 12) * 0.6) * (j % 2 ? 1 : -1), rr = Math.sqrt(hash(j, 13)) * (j < 8 ? 0.35 : 0.95);
        const bx = x + Math.cos(ang) * capR * rr, by = fy + Math.sin(ang) * capR * rr * 0.62, br = capR * (0.16 + 0.14 * hash(j, 14)) * (1 - rr * 0.35);
        billow(bx, by, br, rr, Math.sin(ang) * rr);
      }
      if (t < 1.5) drawGlowAt("fire", 5, x, fy, 0.9 * (1 - t / 1.5));
    }
  }

  // A nuke going off: a blinding white flash on every screen it's near. Radiated and having a dizzy spell: your vision goes
  // blurry, a doubled image swaying beside it
  const blurCanvas = makeCanvas(VIEW_W, VIEW_H), blurCtx = blurCanvas.getContext("2d");
  function drawNukeFlash(view, p, camX, r) {
    for (const bm of view.nukeBooms || []) {
      const d = Math.abs(bm.x - camX - VIEW_W / 2);
      if (bm.t > NUKE.flash || d > VIEW_W * NUKE.reach) continue;
      const a = bm.t < NUKE.flash * 0.35 ? 1 : 1 - (bm.t - NUKE.flash * 0.35) / (NUKE.flash * 0.65);
      b.fillStyle = `rgba(255, 255, 250, ${a * (1 - d / (VIEW_W * NUKE.reach) * 0.4)})`; b.fillRect(0, 0, VIEW_W, VIEW_H);
    }
    const rad = p.rad, gas = p.gassed > 0 && !p.caught ? Math.min(1, p.gassed / 0.3) * TOWERS.gas.blur / NUKE.blur : 0; // (tear gas blurs your eyes too)
    if ((!rad || p.caught || rad.slow <= 0) && !gas) return;
    const k = Math.max(gas, rad && rad.slow > 0 && !p.caught ? Math.min(1, rad.slow / 0.3, (NUKE.dizzy - rad.slow) / 0.3) : 0), t = Game.world.time;
    blurCtx.clearRect(0, 0, VIEW_W, VIEW_H);
    blurCtx.drawImage(buffer, r.x, r.y, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);
    b.filter = `blur(${(NUKE.blur * k).toFixed(2)}px)`;
    b.drawImage(blurCanvas, 0, 0);
    b.filter = "none";
    b.globalAlpha = 0.4 * k; b.drawImage(blurCanvas, Math.round(Math.sin(t * 4) * NUKE.double * k), Math.round(Math.cos(t * 3) * 1.5 * k)); b.globalAlpha = 1;
  }

  // The camp's crates (design B): a wooden crate every runner opens for themselves (smashed: gone, for whoever smashed it),
  // a steel ammo can with a yellow band for whoever gets there first (smashed: its lid lying open, empty, for everyone);
  // alone, red gas cans
  function drawCrates(level, viewer, camX) {
    if (!level.crates || !level.crates.length) return;
    for (const c of level.crates) {
      const x = Math.round(c.x - camX), y = c.gy - 10;
      if (x < -14 || x > VIEW_W + 2) continue;
      const open = c.kind === "shared" ? viewer.cratesOpened.has(c.id) : c.taken;
      if (c.kind === "shared") {
        if (open) continue; // (smashed to bits: gone, for you)
        P("#3a2a14", x, y, 12, 10); P("#a8823e", x + 1, y + 1, 10, 8); P("#8a6a30", x + 1, y + 3, 10, 1); P("#8a6a30", x + 1, y + 6, 10, 1);
        for (let i = 0; i < 8; i++) P("#8a6a30", x + 2 + i, y + 1 + i);
        for (const [dx, dy] of [[1, 1], [10, 1], [1, 8], [10, 8]]) P("#2a2a2a", x + dx, y + dy);
      } else if (c.kind === "first") {
        if (open) { P("#1e2414", x, y + 5, 12, 5); P("#2a3020", x + 1, y + 6, 10, 3); P("#5a6a3a", x - 1, y + 2, 4, 3); P("#e8c030", x - 1, y + 3, 4, 1); continue; } // (its lid flung open: empty)
        P("#1e2414", x, y + 1, 12, 9); P("#5a6a3a", x + 1, y + 2, 10, 7); P("#6e7e48", x + 1, y + 2, 10, 1); P("#2a2a20", x + 4, y, 4, 2);
        P("#e8c030", x + 1, y + 5, 10, 2); for (const dx of [3, 6, 9]) P("#1a1a10", x + dx, y + 5, 1, 2);
      } else {
        if (open) continue;
        P("#2a1010", x + 1, y, 10, 10); P("#c83a2a", x + 2, y + 1, 8, 8); P("#e05a44", x + 2, y + 1, 8, 1); P("#9a2a1e", x + 3, y + 3, 6, 1); P("#9a2a1e", x + 3, y + 7, 6, 1);
        for (let i = 0; i < 3; i++) { P("#9a2a1e", x + 4 + i, y + 4 + i); P("#9a2a1e", x + 7 - i, y + 4 + i); }
        P("#2a1010", x + 2, y - 1, 3, 2); P("#d8d8c8", x + 8, y - 2, 2, 2);
      }
    }
  }

  // The gun in your hands, at your chest (design G1: the M16 all black; the pistol), and its muzzle flash as it fires
  function drawHeldGun(p, camX, alpha) {
    const gun = p.gun;
    if (!gun || p.dead || p.caught || p.hiddenIn || p.eatenBy || p.cockpit || p.inCabin || (p.jet && p.jet.phase === "fly")) return;
    const f = p.facing < 0 ? -1 : 1, bx = Math.round(p.x - camX) + (f > 0 ? 4 : 1), by = Math.round(p.y) + 5;
    const Q = (col, dx, dy, w = 1, h = 1) => P(col, f > 0 ? bx + dx : bx - dx - w + 1, by + dy, w, h, alpha);
    if (gun.kind === "m16") { Q("#1c1c1a", -3, 0, 3, 2); Q("#2e2e2a", 0, 0, 7, 2); Q("#444440", 0, 0, 7, 1); Q("#2e2e2a", 7, 0, 4, 1); Q("#1c1c1a", 2, 2, 2, 2); Q("#1a1a18", 5, 2, 1, 3); Q("#2e2e2a", 3, -1, 2, 1); }
    else { Q("#2a2a28", 0, 0, 5, 2); Q("#505048", 0, 0, 5, 1); Q("#1a1a18", 0, 2, 2, 2); }
    if (gun.flash > 0) { const mx = gun.kind === "m16" ? 11 : 5; Q("#fff8c0", mx, -0.5, 2, 2); Q("#ffd040", mx + 2, -0.5, 2, 2); Q("#ff9a20", mx + 4, 0, 1, 1); Q("#ffd040", mx + 1, -1.5, 1, 1); Q("#ffd040", mx + 1, 1.5, 1, 1); }
    if (gun.reload > 0 && alpha === 1) { const k = 1 - gun.reload / (gun.kind === "m16" ? CAMP_GUNS.m16.reload : CAMP_GUNS.pistol.reload); P("#1a1a10", Math.round(p.x - camX) - 2, Math.round(p.y) - 5, 10, 3); P("#e8c060", Math.round(p.x - camX) - 1, Math.round(p.y) - 4, Math.round(8 * k), 1); } // (a little reload bar over your head)
  }

  // Bullets (a white tip and a yellow tracer streak behind, tipping down once they drop) and thrown guns, spinning
  function drawBullets(world, camX, time) {
    for (const bl of world.bullets || []) {
      const x = bl.x - camX;
      if (x < -10 || x > VIEW_W + 10) continue;
      const len = Math.hypot(bl.vx, bl.vy), ux = bl.vx / len, uy = bl.vy / len;
      for (let i = 0; i < 6; i++) P(i === 0 ? "#ffffff" : "#ffd040", x - ux * i, bl.y - uy * i, 1, 1, 1 - i / 6);
    }
    for (const t of world.thrownGuns || []) {
      const x = t.x - camX;
      if (x < -16 || x > VIEW_W + 16) continue;
      b.save();
      b.globalAlpha = t.landed ? Math.max(0, 1 - Math.max(0, t.t - 2)) : 1;
      b.translate(Math.round(x), Math.round(t.y));
      b.rotate(t.landed ? 0 : t.rot);
      b.fillStyle = "#2e2e2a";
      if (t.kind === "m16") { b.fillRect(-7, -1, 14, 2); b.fillStyle = "#1c1c1a"; b.fillRect(-2, 1, 2, 2); b.fillRect(1, 1, 1, 3); }
      else { b.fillRect(-3, -1, 5, 2); b.fillStyle = "#1a1a18"; b.fillRect(-3, 1, 2, 2); }
      b.restore();
      b.globalAlpha = 1;
    }
  }

  // ---- The arcane ruins ----

  const RUNE = "#7af0d8";
  const P = (c, x, y, w = 1, h = 1, a = 1) => { b.globalAlpha = a; b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); b.globalAlpha = 1; };
  const ruinsAt = (level, x) => level.biomeAt(Math.floor(x / TILE)) === "ruins";

  // How far gone the ruins are (0 calm .. 3 the last seconds), from the seconds they have left
  function collapseOf(left) { const C = RUINS.collapse; return left > C[0] ? 0 : left > C[1] ? 1 : left > C[2] ? 2 : 3; }

  function drawRuinsBackground(camX, time, left) {
    const L = sprites.ruins, stage = collapseOf(left);
    b.drawImage(L.sky, 0, 0);
    const layer = (img, off, alpha = 1) => { off = (off % img.width + img.width) % img.width; b.globalAlpha = alpha; for (let x = -Math.round(off); x < VIEW_W; x += img.width) b.drawImage(img, x, 0); b.globalAlpha = 1; };
    // the aurora, drifting slowly (flickering as it all comes down)
    layer(L.aurora, camX * 0.05 + time * 3, stage >= 2 ? 0.5 + 0.5 * Math.abs(Math.sin(time * (stage === 3 ? 13 : 6))) : 1);
    // broken chunks of stone floating in the sky, a rune glowing on each
    for (let k = 0; k < 4; k++) {
      const x = ((k * 137 + 40 - camX * 0.2) % (VIEW_W + 60) + VIEW_W + 60) % (VIEW_W + 60) - 30, y = 20 + k * 8 + Math.sin(time * 0.8 + k) * 2;
      drawGlowAt("aurora", 0, x, y + 1, 0.35);
      ["LLLLLLLLL", "dddddddd.", ".dddRddd.", "..ddddd..", "...ddd...", "....d...."].forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== ".") P(ch === "L" ? "#6e7a7e" : ch === "R" ? RUNE : j < 3 ? "#4a5559" : "#363f43", x - 4 + i, y - 2 + j); }));
    }
    layer(L.far, camX * 0.15);
    const off = ((camX * 0.5) % L.mid.width + L.mid.width) % L.mid.width;
    for (let x0 = -Math.round(off); x0 < VIEW_W; x0 += L.mid.width) {
      b.drawImage(L.mid, x0, 0);
      for (const r of L.runes) if (x0 + r.x > -10 && x0 + r.x < VIEW_W + 10) drawGlowAt("aurora", 0, x0 + r.x, r.y, 0.3 + 0.12 * Math.sin(time * 2 + r.y));
    }
    // dust drifting down, more and more as time runs out (and bits of stone dropping, near the end)
    const motes = [6, 12, 20, 32][stage];
    for (let i = 0; i < motes; i++) { const u = (time * 0.2 * (1 + stage * 0.6) + hash(i, 12)) % 1; P("#8a9a96", hash(i, 11) * VIEW_W + Math.sin(u * 6 + i) * 2, 10 + u * (VIEW_H - 30), 1, 1, 0.5 * (1 - u)); }
    for (let i = 0; i < stage * 2; i++) { const u = (time * 0.9 + hash(i, 21)) % 1; P(i % 2 ? "#6a7676" : "#4c5656", hash(i, 22) * VIEW_W, u * VIEW_H, 2, 2, 1 - u); }
  }

  // A ruins ground tile: stone bricks lined up across tiles, a mossy top, a few short cracks and teal sparkles
  function drawRuinsTile(level, c, r, sx, sy) {
    b.drawImage(sprites.ruinsBricks, ((c * 8) % 112 + 112) % 112, (r * 8) % 24, 8, 8, sx, sy, 8, 8);
    const top = level.tile(c, r - 1) === T_EMPTY;
    if (hash(c, r + 5) < 0.2) b.drawImage(sprites.ruinsCracks[Math.floor(hash(c, r + 6) * 6)], sx, sy + (top ? 3 : 0));
    if (!top && hash(c, r + 9) < 0.06) { P(RUNE, sx + 3, sy + 2, 1, 3, 0.85); P(RUNE, sx + 2, sy + 3, 3, 1, 0.85); }
    if (!top) return;
    P("#4f8a3a", sx, sy, 8, 2); P("#3a6230", sx, sy + 2, 8, 1);
    for (let x = 0; x < 8; x++) if (hash(c * 8 + x, r) < 0.3) P("#6aa84a", sx + x, sy - 1);
  }

  // ---- Its rune tiles: a crack of blue light in an ordinary ground tile (small, medium, or very cracked), pulsing faster
  // and sparking once it's set off; the burst (a flash, a ring, a column of light, chips of stone and grass); then the
  // crack stays, dark ----
  const RUNE_CRACKS = { // jagged paths from the grass down into the stone, two rows of bricks deep
    small: [[[4, 2], [4, 4], [3, 6], [4, 8], [4, 10]]],
    medium: [[[3, 2], [4, 4], [3, 6], [4, 8], [5, 11], [5, 14]], [[4, 5], [6, 6], [7, 8]], [[4, 8], [2, 10], [1, 12]]],
    large: [[[4, 0], [4, 3], [3, 5], [4, 8], [3, 11], [4, 15]], [[4, 3], [6, 4], [7, 6]], [[3, 5], [1, 6], [0, 8]], [[4, 8], [6, 10], [7, 13]], [[3, 11], [1, 13]], [[4, 4], [2, 2], [1, 1]]],
  };
  const runeCrackPixels = {};
  for (const kind in RUNE_CRACKS) {
    const out = new Map();
    for (const path of RUNE_CRACKS[kind]) for (let i = 1; i < path.length; i++) {
      const [x0, y0] = path[i - 1], [x1, y1] = path[i], n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
      for (let k = 0; k <= n; k++) { const x = Math.round(x0 + ((x1 - x0) * k) / n), y = Math.round(y0 + ((y1 - y0) * k) / n); out.set(x + "," + y, [x, y]); }
    }
    runeCrackPixels[kind] = [...out.values()];
  }
  function drawRuneTiles(level, camX, time) {
    const CY = "#8fd8ff", W = "#eafff8";
    for (const rt of level.runeTiles) {
      const x = Math.round(rt.x - camX), gy = rt.gy, k = runeCrackPixels[rt.kind], big = rt.kind === "large";
      if (x < -40 || x > VIEW_W + 40) continue;
      if (rt.state === "spent") {
        for (const [cx, cy] of k) if (cy >= 3 || big) P(cy < 3 ? "#3a6230" : "#2a3232", x + cx, gy + cy);
        if (rt.t < RUNE_TILE.boom) { // the burst
          const u = rt.t / RUNE_TILE.boom, cx = x + 4, cy = gy + 1;
          if (u < 0.15) drawGlowAt("white", 3, cx, cy, 1 - u / 0.15);
          drawGlowAt("ice", 2, cx, cy, 1 - u);
          const R = 4 + u * 16;
          for (let a = Math.PI; a < Math.PI * 2; a += 0.08) P(u < 0.4 ? W : RUNE, cx + Math.cos(a) * R, cy + Math.sin(a) * R * 0.8, 1, 1, 1 - u);
          for (let i = 0; i < 10; i++) { const a = Math.PI + 0.3 + hash(i, rt.id) * (Math.PI - 0.6), v = 20 + hash(i, rt.id + 1) * 30; P(i % 3 ? "#727c7c" : "#4f8a3a", cx + Math.cos(a) * v * u, cy + Math.sin(a) * v * u + 40 * u * u, 1, 1, 1 - u); }
          P(CY, cx - 1, cy - 20 * (1 - u), 3, 20 * (1 - u), 0.5 * (1 - u)); P(W, cx, cy - 16 * (1 - u), 1, 16 * (1 - u), 0.7 * (1 - u));
        }
        continue;
      }
      const kk = RUNE_TILE.kinds[rt.kind], heat = rt.state === "armed" ? Math.min(1, 0.5 + (kk.delay > 0 ? rt.t / kk.delay : 1) * 0.5) : 0;
      const p = 0.5 + 0.5 * Math.sin(time * (3 + heat * 25)), lit = 0.35 + 0.25 * p + heat * 0.4, set = new Set(k.map(([a, b2]) => a + "," + b2));
      for (const [cx, cy] of k) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { // the lit edge of the stone
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || nx > 7 || set.has(nx + "," + ny)) continue;
        P(ny < 3 ? "#6aa84a" : "#a8c8c4", x + nx, gy + ny, 1, 1, lit * 0.5);
      }
      for (const [cx, cy] of k) { if (cy < 3 && !big) continue; P(cy >= 6 ? (p > 0.5 ? RUNE : CY) : heat > 0.6 && p > 0.5 ? W : "#eafff8", x + cx, gy + cy); }
      for (let i = 0; i < 4 + (big ? 3 : 0); i++) { const u = (time * (1.5 + heat * 3) + i * 0.27) % 1; P(i % 2 ? CY : RUNE, x + 2 + ((i * 3) % 5), gy - 1 - u * (4 + heat * 8 + (big ? 3 : 0)), 1, 1, (1 - u) * lit); } // light pouring up out of it
      if (heat > 0) { const fr = Math.floor(time * 20); for (let i = 0; i < 2 + heat * 6; i++) P(hash(fr, i) > 0.4 ? W : RUNE, x + 1 + hash(fr, i + 9) * 6, gy - 1 - hash(fr, i + 3) * (2 + heat * 5)); }
    }
  }

  // ---- Its fire turrets ----

  function drawVent(x, gy, heat) {
    P("#7a8686", x + 1, gy - 1, 6, 1); P("#2a3434", x + 1, gy, 6, 2);
    for (let i = 0; i < 3; i++) P(heat > 0.05 ? "#3fd4b0" : "#1d6a5c", x + 2 + i * 2, gy, 1, 1, 0.4 + 0.6 * heat);
    P("#4c5757", x, gy - 1, 1, 3); P("#4c5757", x + 7, gy - 1, 1, 3);
  }
  function drawFlame(cx, gy, h, t, seed) { // teal magic fire with a white-hot core, flickering, licks coming off its tip
    drawGlowAt("teal", h > 20 ? 2 : 1, cx, gy - h * 0.45, 0.55);
    const W = h < 16 ? 3 : 4;
    for (let y = 0; y < h; y++) {
      const f = y / h, sway = Math.round(Math.sin(t * 14 + y * 0.45 + seed) * (f * 1.4));
      let hw = W * Math.pow(1 - f, 0.55) + (f < 0.15 ? f * 4 : 0.6);
      hw = Math.max(0.5, hw - (Math.sin(t * 20 + y * 0.9 + seed) > 0.6 && f > 0.4 ? 1 : 0));
      for (let dx = -Math.ceil(hw); dx <= Math.ceil(hw); dx++) {
        const d = Math.abs(dx) / (hw + 0.01);
        if (d > 1.05) continue;
        P(d < 0.35 && f < 0.7 ? "#eafff8" : d < 0.65 ? "#8af7df" : d < 0.9 ? "#3fd4b0" : "#23a08a", cx + dx + sway, gy - 1 - y);
      }
    }
    for (let k = 0; k < 2; k++) { const u = (t * 2.2 + k * 0.5 + seed) % 1; P(k ? "#8af7df" : "#3fd4b0", cx + Math.round(Math.sin(t * 9 + k) * 2), gy - h - 1 - u * 5, 1, 1, 1 - u); }
  }
  function drawFireRows(level, camX, time) {
    for (const row of level.fireRows) {
      const x0 = row.x0 - camX;
      if (x0 > VIEW_W + 8 || x0 + row.n * TILE < -8) continue;
      const lit = level.fireFlames(row, time), before = level.fireFlames(row, time - 0.1);
      for (let i = 0; i < row.n; i++) {
        const on = lit.some((f) => f.i === i);
        drawVent(x0 + i * TILE, row.gy, on ? 1 : 0);
        if (!on && before.some((f) => f.i === i)) for (let k = 0; k < 5; k++) { const u = (time * 7 + k / 5) % 1; P(k % 2 ? "#8af7df" : "#eafff8", x0 + i * TILE + 4 + Math.sin(k * 2.3) * (2 + u * 4), row.gy - 2 - u * 7, 1, 1, 1 - u); } // sparks puffing as it moves on
      }
      for (const f of lit) drawFlame(x0 + f.i * TILE + 4, row.gy, f.h, time, f.i + row.id);
    }
  }

  // ---- Lasers (the eye-stones' and the gear lasers') ----

  function drawAim(bm, camX, time) { // the warning: a dotted line where the beam will go
    const n = Math.hypot(bm.dx, bm.dy), ux = bm.dx / n, uy = bm.dy / n;
    for (let k = 0; k < bm.len; k++) if ((k + Math.floor(time * 20)) % 4 < 2) P(RUNE, bm.x - camX + ux * k, bm.y + uy * k, 1, 1, 0.5);
  }
  // A firing laser, alive: it flashes wide as it fires, its edges crackle and flicker, bright pulses of energy race
  // out along it, sparks spit off its sides, and it thins away at the end. age: seconds since it fired (of `life`).
  function drawBeam(bm, camX, time, age = 0.25, life = 0.5) {
    const n = Math.hypot(bm.dx, bm.dy), ux = bm.dx / n, uy = bm.dy / n, nx = -uy, ny = ux;
    const flash = age < 0.07 ? 1 - age / 0.07 : 0, thin = age > life - 0.12 ? (life - age) / 0.12 : 1; // (wide at first, thinning out at the end)
    const frame = Math.floor(time * 30);
    for (let k = 0; k < bm.len; k++) {
      const x = bm.x - camX + ux * k, y = bm.y + uy * k;
      const flick = hash(frame, k >> 2), w = (thin < 0.5 ? 0 : 1) + (flick > 0.55 || flash > 0 ? 1 : 0) + (flash > 0.5 ? 1 : 0); // its crackling edge
      for (let q = -w; q <= w; q++) P(Math.abs(q) === w && w > 0 ? "#2fbfa8" : RUNE, x + nx * q, y + ny * q, 1, 1, (Math.abs(q) === w ? 0.45 : 0.8) * thin);
      const pulse = ((k - time * 320) % 18 + 18) % 18 < 3; // bright pulses racing out along it
      P(pulse || flash > 0.3 ? "#ffffff" : "#eafff8", x, y, 1, 1, Math.max(thin, 0.3));
      if (pulse && thin > 0.5) { P("#eafff8", x + nx, y + ny, 1, 1, 0.7); P("#eafff8", x - nx, y - ny, 1, 1, 0.7); }
    }
    for (let i = 0; i < Math.min(12, bm.len / 10); i++) { // sparks spitting off its sides, drifting away
      const k = hash(frame, i + 40) * bm.len, side = hash(frame, i + 60) > 0.5 ? 1 : -1, off = 2 + hash(frame, i + 80) * 4;
      P(hash(frame, i + 90) > 0.5 ? "#eafff8" : RUNE, bm.x - camX + ux * k + nx * side * off, bm.y + uy * k + ny * side * off, 1, 1, 0.8 * thin);
    }
    drawGlowAt("aurora", 1, bm.x - camX, bm.y, (0.5 + 0.4 * flash) * thin); // where it leaves the crystal
    const ex = bm.x - camX + ux * bm.len, ey = bm.y + uy * bm.len;
    drawGlowAt("aurora", 1, ex, ey, (0.5 + 0.3 * hash(frame, 7)) * thin);
    if (ey < VIEW_H) for (let i = 0; i < 7; i++) { // sparks bursting up where it hits, fresh every frame
      const a = -Math.PI / 2 + (hash(frame, i + 20) - 0.5) * 2.4, r = 1 + hash(frame, i + 30) * 7;
      P(i % 2 ? "#eafff8" : RUNE, ex + Math.cos(a) * r, ey - 1 + Math.sin(a) * r, 1, 1, thin);
    }
  }

  // The laser eye-stone: a round grey stone with four carved points (a teal crystal at each tip) and a 4-point star of
  // energy in its middle, aimed at the tips. Warning: light fills the star from its middle out and the crystals light
  // up; then the four beams fire from the crystal tips. Nothing on it moves: only the light changes.
  const EYE_DIRS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const ES = { edge: "#262e30", hi: "#d4dcdc", light: "#a8b2b2", mid: "#8a9494", dark: "#687272", deep: "#4e5858" };
  const esShade = (xx, yy, R) => { const l = (-xx - yy) / (R * 1.4); return l > 0.55 ? ES.hi : l > 0.2 ? ES.light : l > -0.25 ? ES.mid : l > -0.6 ? ES.dark : ES.deep; };
  function drawEyeStone(s, level, camX, time) {
    const st = level.eyeState(s, time), fill = st.firing ? 1 : st.warn, on = st.firing || st.warn > 0, cx = s.x - camX, cy = s.y;
    if (st.warn > 0) for (const bm of level.eyeBeams(s)) drawAim(bm, camX, time);
    if (st.firing) { const age = ((time / s.period - s.phase) % 1 + 1) % 1 * s.period; for (const bm of level.eyeBeams(s)) drawBeam(bm, camX, time, age, EYE.beam); }
    for (const [dx, dy] of EYE_DIRS) for (let k = 5; k <= 9; k++) { // the carved points
      const w = k < 7 ? 1.5 : k < 9 ? 1 : 0.5;
      for (let q = -w; q <= w; q += 0.5) P(q * dx * dy < 0 ? ES.light : ES.dark, cx + dx * k + q * dy * 0.7, cy + dy * k - q * dx * 0.7);
    }
    const R = 6;
    for (let yy = -R - 1; yy <= R + 1; yy++) for (let xx = -R - 1; xx <= R + 1; xx++) { // the round stone
      const d = Math.hypot(xx, yy);
      if (d > R + 1.3) continue;
      P(d > R + 0.3 ? ES.edge : d > R - 0.7 ? (-xx - yy > 0 ? ES.hi : ES.dark) : esShade(xx, yy, R), cx + xx, cy + yy);
    }
    for (const [dx, dy] of EYE_DIRS) for (let k = 6; k <= 7; k++) { P(ES.edge, cx + dx * k, cy + dy * k + 1); P(st.firing ? "#eafff8" : on ? RUNE : "#2a8a7c", cx + dx * k, cy + dy * k, 1, 1, on ? 1 : 0.9); } // inlaid channels
    const px = [[0, 0, 0], [0, -1, 0.3], [0, 1, 0.3], [-1, 0, 0.3], [1, 0, 0.3]]; // the star: fat in the middle, sharp points
    for (const [dx, dy] of EYE_DIRS) for (let k = 1; k <= 3; k++) { px.push([dx * k, dy * k, k]); if (k === 1) px.push([dx * 2, dy, 1.5], [dx, dy * 2, 1.5]); }
    for (const [x, y] of px) for (const [ox, oy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) P("#0b1422", cx + x + ox, cy + y + oy, 1, 1, 0.55);
    for (const [x, y, k] of px) { const u = k / 3; P(u <= fill * 1.05 && fill > 0 ? "#eafff8" : u < 0.3 ? RUNE : u < 0.7 ? "#3fbfa8" : "#2fbfa8", cx + x, cy + y); }
    drawGlowAt("aurora", fill > 0.6 ? 1 : 0, cx, cy, 0.25 + 0.6 * fill);
    for (const [dx, dy] of EYE_DIRS) { // the crystals at the tips
      const x = cx + dx * 9, y = cy + dy * 9;
      P(ES.edge, x - 1, y - 1, 3, 3); P("#1d6a60", x - 1, y, 3, 1); P("#1d6a60", x, y - 1, 1, 3);
      P(st.firing ? "#eafff8" : on ? RUNE : "#3fbfa8", x, y);
      drawGlowAt("aurora", 0, x, y, on ? 0.35 + 0.4 * fill : 0.12);
    }
  }

  // ---- The storm engine: a carved stone engine with a cog in its window, glowing pipes up its sides, an iron yoke
  // holding a gyroscope of two stone rings; and its balls of lightning ----

  const SW = "#ffffff", SICE = "#d8f4ff", SCY = "#8fd8ff";
  const SST = { edge: "#262e30", hi: "#c4cccc", light: "#a0aaaa", mid: "#828c8c", dark: "#646e6e", deep: "#4a5454" };
  const SIRON = { d: "#2a3234", m: "#4c5658", l: "#7a8688" }, SMOSS = ["#4a8a3a", "#5aa83a", "#3f7a32"];
  function stormBox(x, y, w, h) { P(SST.edge, x - 1, y - 1, w + 2, h + 2); P(SST.mid, x, y, w, h); P(SST.hi, x, y, w, 1); P(SST.light, x, y + 1, 1, h - 1); P(SST.dark, x + w - 1, y + 1, 1, h - 1); P(SST.deep, x + 1, y + h - 1, w - 2, 1); }
  const rivet = (x, y) => { P(SIRON.d, x, y + 1); P(SIRON.l, x, y); };
  function stormArc(x0, y0, x1, y1, seed, col, a = 1) { // a jagged arc of lightning
    const n = Math.max(3, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2));
    let px = x0, py = y0;
    for (let i = 1; i <= n; i++) {
      const u = i / n, j = i === n ? 0 : (hash(seed, i) - 0.5) * 3;
      const nx = x0 + (x1 - x0) * u - j * (y1 - y0) / n / 1.5, ny = y0 + (y1 - y0) * u + j * (x1 - x0) / n / 1.5;
      const steps = Math.max(1, Math.ceil(Math.hypot(nx - px, ny - py)));
      for (let s = 0; s < steps; s++) P(col, px + (nx - px) * s / steps, py + (ny - py) * s / steps, 1, 1, a);
      px = nx; py = ny;
    }
  }
  // the ball: k 0 (stable) .. 1 (about to blow). White light pulses through it, faster and harder as it destabilises; a
  // 4-point star of light turns at its heart (a cousin of the eye-stone's star); arcs snap off it
  function drawStormBall(cx, cy, k, seed, t) {
    const pulse = 0.5 + 0.5 * Math.sin(t * (2 + k * 10) * Math.PI * 2), r = 4 + Math.round(k * 1.5 + pulse * (0.5 + k));
    drawGlowAt(k > 0.7 && pulse > 0.6 ? "white" : "ice", k > 0.6 ? 3 : 2, cx, cy, 0.45 + 0.4 * pulse);
    const wob = k * 1.4, fr = Math.floor(t * 20);
    for (let yy = -r - 2; yy <= r + 2; yy++) for (let xx = -r - 2; xx <= r + 2; xx++) {
      const a = Math.atan2(yy, xx), rr = r + (hash(fr * 7 + seed, Math.round(a * 4 + 9)) - 0.5) * wob * 2, d = Math.hypot(xx, yy);
      if (d > rr) continue;
      P(d > rr - 1 ? (pulse > 0.5 ? SICE : SCY) : d < rr * 0.55 ? SW : pulse > 0.6 || k > 0.8 ? SW : SICE, cx + xx, cy + yy);
    }
    const ang = t * (1 + k * 3), L = 3 + Math.round(pulse * (1 + k * 3));
    for (let i = 0; i < 4; i++) { const a = ang + i * Math.PI / 2; for (let j = 1; j <= L + 2; j++) P(j > L ? SICE : SW, cx + Math.cos(a) * j, cy + Math.sin(a) * j, 1, 1, j > L ? 0.6 : 1); }
    P(SW, cx - 1, cy - 1, 3, 3);
    const arcs = Math.round(k * 7 + (pulse > 0.8 ? 2 : 0));
    for (let i = 0; i < arcs; i++) { const a = hash(fr + seed, i + 50) * Math.PI * 2, Lr = r + 2 + hash(fr + seed, i + 60) * (3 + k * 12); stormArc(cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6, cx + Math.cos(a) * Lr, cy + Math.sin(a) * Lr, fr * 31 + seed * 7 + i, i % 2 ? SW : SICE, 0.9); }
  }
  function drawStormRings(cx, cy, spin, e, t, ballK) { // the gyroscope: back halves, the ball (charging), front halves
    const R = 9;
    for (let pass = 0; pass < 2; pass++) {
      for (let a = 0; a < Math.PI * 2; a += 0.05) {
        const rings = [[Math.cos(a) * R * Math.cos(spin), Math.sin(a) * R, Math.cos(a) * Math.sin(spin)], [Math.cos(a) * R, Math.sin(a) * R * Math.cos(spin * 0.8 + 1), Math.sin(a) * Math.sin(spin * 0.8 + 1)]];
        for (const [x, y, z] of rings) {
          if ((z > 0) !== (pass === 1)) continue;
          const hot = e > 0.3 && hash(Math.round(a * 20), Math.floor(t * 14)) > 1 - e * 0.25;
          P(SST.edge, cx + x, cy + y + 1); P(hot ? SW : z > 0 ? (y < 0 ? SST.hi : SST.light) : SST.dark, cx + x, cy + y);
        }
      }
      if (pass === 0 && e > 0) drawStormBall(cx, cy, ballK, 7, t);
    }
    if (e > 0.5) for (let i = 0; i < 2; i++) { const a = t * 7 + i * 3; stormArc(cx, cy, cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, 600 + i + Math.floor(t * 20), SW, 0.8); }
  }
  function drawStormEngines(level, camX, time) {
    for (const s of level.storms) {
      const cx = Math.round(s.x - camX), gy = s.gy;
      if (cx < -40 || cx > VIEW_W + 40) continue;
      const st = level.stormState(s, time), e = st.charge, cy = gy - STORM.rise;
      // the base: a wide step on riveted iron feet, mossy
      stormBox(cx - 13, gy - 4, 27, 4);
      for (const x of [-12, 11]) { P(SIRON.d, cx + x - 1, gy - 6, 4, 6); P(SIRON.l, cx + x, gy - 6, 2, 1); rivet(cx + x, gy - 3); }
      stormBox(cx - 11, gy - 9, 23, 4);
      for (let i = 0; i < 23; i++) if (hash(i, s.id) > 0.35) P(SMOSS[i % 3], cx - 11 + i, gy - 10);
      // the carved block, with a riveted window onto a cog that turns with the rings
      stormBox(cx - 8, gy - 28, 17, 18);
      for (let x = -7; x <= 7; x++) { P(x % 2 ? SST.deep : SST.light, cx + x, gy - 27); P(x % 2 ? SST.light : SST.deep, cx + x, gy - 12); }
      P("#141c22", cx - 5, gy - 25, 11, 11);
      const ang = st.spin * 0.7;
      for (let yy = -5; yy <= 5; yy++) for (let xx = -5; xx <= 5; xx++) {
        const d = Math.hypot(xx, yy), a = Math.atan2(yy, xx) - ang, tooth = Math.cos(a * 8) > 0.2;
        if (d > (tooth ? 5.4 : 4.4)) continue;
        P(d > 3.8 ? (tooth ? SIRON.m : SIRON.d) : d > 2.6 ? SIRON.l : d > 1.2 ? SIRON.m : e > 0 ? SCY : "#2a6a62", cx + xx, gy - 20 + yy);
      }
      for (let i = 0; i < 4; i++) { const a = ang + i * Math.PI / 2; P(SIRON.d, cx + Math.cos(a) * 3, gy - 20 + Math.sin(a) * 3); }
      if (e > 0) drawGlowAt("ice", 1, cx, gy - 20, 0.3 + e * 0.5);
      P(SIRON.d, cx - 6, gy - 26, 13, 1); P(SIRON.d, cx - 6, gy - 14, 13, 1); rivet(cx - 6, gy - 26); rivet(cx + 6, gy - 26); rivet(cx - 6, gy - 15); rivet(cx + 6, gy - 15);
      P("#2a3234", cx + 5, gy - 13); P("#2a3234", cx + 6, gy - 12); // a little crack
      P(SST.edge, cx - 10, gy - 31, 21, 3); P(SST.hi, cx - 9, gy - 31, 19, 1); P(SST.light, cx - 9, gy - 30, 19, 1); // cornice
      // the energy pipes up its sides, light racing up them as it charges
      for (const sd of [-1, 1]) {
        const pts = [[9, 12], [10, 16], [10, 21], [10, 26], [9, 30], [7, 33], [5, 35]];
        pts.forEach(([dx, dy], i) => { const u = i / (pts.length - 1), on = u < e; P("#1d3a3a", cx + sd * dx - 1, gy - dy, 3, 1); P(on ? (hash(i, Math.floor(time * 18)) > 0.4 ? SW : SCY) : "#2a6a62", cx + sd * dx, gy - dy); });
      }
      // the yoke: an iron fork with a riveted collar, holding the rings' pivots
      const top = gy - 31;
      P(SIRON.d, cx - 2, cy + 12, 5, top - cy - 12); P(SIRON.m, cx - 1, cy + 12, 3, top - cy - 12); P(SIRON.l, cx - 1, cy + 12, 1, top - cy - 12);
      P(SIRON.d, cx - 3, top - 3, 7, 3); rivet(cx - 2, top - 2); rivet(cx + 2, top - 2);
      for (let x = -12; x <= 12; x++) { const y = cy + 12 + Math.round(-Math.abs(x) / 8); P(SIRON.d, cx + x, y - 1, 1, 3); P(Math.abs(x) < 3 ? SIRON.l : SIRON.m, cx + x, y); }
      for (const sd of [-1, 1]) { P(SIRON.d, cx + sd * 12 - 1, cy - 2, 3, 14); P(SIRON.m, cx + sd * 12, cy - 1, 1, 12); P(SIRON.d, cx + sd * 12 - 2, cy - 3, 5, 5); P(e > 0.85 ? SCY : "#2a6a62", cx + sd * 12, cy - 1); }
      drawStormRings(cx, cy, st.spin, e, time, 0);
    }
  }
  function drawStormBalls(world, camX, time) {
    for (const b of world.stormBalls) {
      const x = b.x - camX, k = Math.max(0, Math.min(1, (b.age - 0.3) / (STORM.life - 0.3)));
      if (x < -60 || x > VIEW_W + 60) continue;
      if (b.age > STORM.life - STORM.warn) { // the blast warning: a dashed ice line on the ground and a faint ring, as far as it'll reach
        const g = world.level.groundTop(b.x), R = STORM.blast, a = 0.5 + 0.4 * Math.sin(time * 30);
        if (g !== null) { for (let dx = -R; dx <= R; dx++) if ((dx + 99) % 3 !== 0) P(SICE, x + dx, g - 1, 1, 1, a); P(SW, x - R, g - 3, 1, 3, a); P(SW, x + R, g - 3, 1, 3, a); }
        for (let an = 0; an < Math.PI * 2; an += 0.12) P(SICE, x + Math.cos(an) * R, b.y + Math.sin(an) * R, 1, 1, a * 0.45);
      }
      drawStormBall(x, b.y, k, b.seed, time);
    }
    for (const bl of world.blasts) { // the explosion: two flashes, two shockwaves, bolts lashing out, sparks and chips; then a scorch mark
      const x = bl.x - camX, u = Math.min(1, bl.t / STORM.boom), fade = 1 - u, R = STORM.blast;
      for (let dx = -R; dx <= R; dx++) if (hash(dx, 9) > 0.3) P("#1a2226", x + dx, bl.gy, 1, 1, 0.8 * (1 - Math.abs(dx) / R) * Math.min(1, 2.5 - bl.t * 2.5));
      if (u >= 1) continue;
      if (u < 0.12 || (u > 0.22 && u < 0.3)) drawGlowAt("white", 5, x, bl.y, 0.95);
      for (const [lag, col] of [[0, SW], [0.18, SICE]]) {
        const v = Math.max(0, u - lag) / (1 - lag), r = Math.round(R * (0.2 + Math.sqrt(v)));
        if (v <= 0) continue;
        for (let an = 0; an < Math.PI * 2; an += 0.04) { const rr = r + (hash(Math.round(an * 60), Math.floor(u * 20)) - 0.5) * 4; P(col, x + Math.cos(an) * rr, bl.y + Math.sin(an) * rr, 2, 1, (1 - v) * 0.95); }
      }
      drawGlowAt("white", 4, x, bl.y, fade);
      for (let i = 0; i < 10; i++) { const an = hash(i, 5) * Math.PI * 2, len = R * (0.9 + hash(i, 6) * 0.7) * Math.min(1, u * 4); stormArc(x, bl.y, x + Math.cos(an) * len, bl.y + Math.sin(an) * len, 900 + i * 17 + Math.floor(u * 30), i % 3 ? SW : SICE, fade); }
      for (let i = 0; i < 18; i++) { const an = hash(i, 7) * Math.PI * 2, d = R * (0.3 + 1.3 * u) * (0.6 + hash(i, 8) * 0.6); P(i % 4 ? SW : "#8a9494", x + Math.cos(an) * d, bl.y + Math.sin(an) * d + u * u * 20, i % 4 ? 1 : 2, 1, fade); }
    }
  }

  // ---- The ruins' laser gun: the aim line while it charges, then the same teal laser as the ruins' own (the eye-stones'
  // and gear lasers', drawBeam) straight out to the edge of the screen (and on, forever) ----
  function drawLaserShots(world, camX, time) {
    const G = LASER_GUN;
    for (const s of world.laserShots) {
      const x0 = Math.round(s.x - camX), y = s.y;
      if (s.t < G.charge) { // charging: the muzzle glows and a dotted aim line flashes along it
        const a = 0.45 + 0.45 * Math.sin(time * 40), from = s.dir > 0 ? x0 : -4, to = s.dir > 0 ? VIEW_W + 4 : x0;
        for (let x = Math.max(-4, from); x <= Math.min(VIEW_W + 4, to); x++) if ((x - x0) % 3 === 0) P(RUNE, x, y, 1, 1, a);
        P("#eafff8", x0 - 1, y - 1, 3, 3, 0.6 + 0.4 * (s.t / G.charge));
        drawGlowAt("aurora", 1, x0, y, 0.5 + (s.t / G.charge) * 0.5);
        continue;
      }
      const len = Math.max(0, s.dir > 0 ? VIEW_W + 8 - x0 : x0 + 8); // (to the edge of the screen: it goes on forever)
      drawBeam({ x: s.x, y, dx: s.dir, dy: 0, len }, camX, time, s.t - G.charge, G.beam);
    }
  }

  // ---- The forest's mushroom orb: a mushroom thrown straight up, spinning, coming back down onto its thrower's head ----
  const THROWN_MUSHROOM = [ // 7 x 6, a quarter turn each frame as it spins
    [".hcccd.", "hcwcccd", "ccccccd", "..sss..", "..sss..", "...s..."],
    ["..hcd..", ".hccd..", ".ccccss", ".ccccss", ".hccd..", "..hcd.."],
    ["...s...", "..sss..", "..sss..", "dcccccc", "dcccwch", ".dccch."],
    ["..dch..", "..dcch.", "ssccccd", "ssccccd", "..dcch.", "..dch.."],
  ];
  function drawMushroomThrows(world, camX) {
    for (const m of world.mushroomThrows) {
      const u = Math.min(1, m.t / MUSHROOM_ORB.flight), p = m.p, C = SPORE_COLORS[m.kind];
      const x = Math.round(p.x + HITBOX_W / 2 - camX), y = Math.round(p.y - 4 - Math.sin(u * Math.PI) * MUSHROOM_ORB.height);
      const pal = { c: C.cap, h: C.capHi, d: C.capDk, w: "#ffffff", s: "#f4ead8" }, fr = THROWN_MUSHROOM[Math.floor(u * 12) % 4];
      fr.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== ".") { P("#1a0a1a", x - 3 + i, y - 3 + j + 1); } })); // (a dark shadow edge so it reads on the dark forest)
      fr.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== ".") P(pal[ch], x - 3 + i, y - 3 + j); }));
    }
  }

  // ---- The lightning mortar: an iron mortar on a stone turntable that turns to face its runner, and its bombs: round
  // iron shells with lightning trapped inside, pulsing behind a riveted porthole, and an electric fuse spitting sparks.
  // They blow up the moment they land: a real explosion (a flash, a fireball, iron shards, a shockwave, smoke) ----

  const MIR = { d: "#2a3234", m: "#4c5658", l: "#7a8688", hi: "#a8b4b6" };
  const IRN = ["#1c2224", "#3a4446", "#4c5658", "#66727a", "#8a969a", "#b4c0c2"]; // the mortar's iron: outline .. shine
  // The barrel, built on the pixel grid's own diagonals so every edge is an even staircase: it only ever points 45
  // degrees right, straight up or 45 degrees left (at 45 degrees "along" is x - y or -x - y and "across" is x + y or
  // y - x, whole numbers; straight up, along is -y and across is x). Lit from above; rings: raised coils round it.
  function mortarBarrel(px, py, dir, len, rad, rimR, kick, rings, bore) { // dir: 1 right, 0 up, -1 left
    const q = dir ? Math.SQRT2 : 1, L = Math.round(len * q), W = Math.round(rad * q), WR = Math.round(rimR * q);
    const ux = dir / Math.SQRT2 || 0, uy = dir ? -1 / Math.SQRT2 : -1, bx = Math.round(px - ux * kick), by = Math.round(py - uy * kick);
    for (let yy = -WR - L; yy <= WR + 2; yy++) for (let xx = -WR - L; xx <= WR + L; xx++) {
      const al = !dir ? -yy : dir > 0 ? xx - yy : -xx - yy, ac = !dir ? xx : dir > 0 ? xx + yy : yy - xx; // ac < 0: the upper, lit side
      if (al < -W || al > L) continue;
      const ring = rings.find((r) => al >= Math.round(r.u * q) && al < Math.round(r.u * q) + 2), rim = al > L - Math.round(3 * q);
      const R = rim ? WR : ring ? W + 1 : W;
      if (Math.abs(ac) > R || (al < 0 && al * al + ac * ac > W * W + 1)) continue;
      const edge = Math.abs(ac) >= R - (dir ? 1 : 0) || al === L || (al < 0 && al * al + ac * ac > (W - q) * (W - q));
      const f = ac / R, k = edge ? 0 : f < -0.55 ? 5 : f < -0.1 ? 4 : f < 0.35 ? 3 : f < 0.7 ? 2 : 1;
      let col = IRN[k];
      if (ring && !edge) col = f < -0.3 ? "#d8fff4" : ring.col;
      if (rim && al >= L - Math.round(q) && Math.abs(ac) < R - Math.round(1.5 * q)) col = bore; // the bore, seen end-on
      P(col, bx + xx, by + yy);
    }
    return [bx + ux * len, by + uy * len];
  }
  // The lightning mortar, a rune cannon: a carved stone pedestal on a round plinth ringed with teal runes, an iron yoke,
  // and a short fat barrel with three teal coils that flicker white one after another as it powers up a shot
  function drawMortars(level, camX, time) {
    for (const m of level.mortars) {
      const x = Math.round(m.x - camX), gy = m.gy;
      if (x < -40 || x > VIEW_W + 40) continue;
      const st = level.mortarState(m, time), face = m.face || 1, from = m.from === undefined ? face : m.from, e = m.on ? st.turning : 1, ch = m.on ? st.charge : 0;
      const dir = from === face || e >= 2 / 3 ? face : e >= 1 / 3 ? 0 : from; // (it snaps through straight up as it turns)
      const since = m.firedAt !== undefined ? time - m.firedAt : 9, kick = since < 0.12 ? 2 : since < 0.25 ? 1 : 0;
      // the plinth, its ring of runes sliding round as it turns
      for (let yy = -3; yy <= 0; yy++) for (let xx = -15; xx <= 15; xx++) { const el = (xx * xx) / 225 + ((yy + 1.5) * (yy + 1.5)) / 4; if (el <= 1) P(el > 0.75 ? SST.edge : yy <= -3 ? SST.hi : yy === -2 ? SST.light : SST.mid, x + xx, gy - 1 + yy); }
      const off = from === face ? 0 : Math.round(e * 3 * (face - from) / 2);
      for (let xx = -12; xx <= 12; xx += 3) P(ch > 0 ? SW : RUNE, x + xx + off, gy - 2, 1, 1, 0.6 + ch * 0.4);
      P(SST.edge, x - 8, gy - 10, 17, 7); P(SST.mid, x - 7, gy - 9, 15, 5); P(SST.hi, x - 7, gy - 9, 15, 1); P(SST.light, x - 7, gy - 8, 1, 4); P(SST.dark, x + 7, gy - 8, 1, 4); P(SST.dark, x - 6, gy - 5, 13, 1); // the pedestal
      P(RUNE, x - 3, gy - 7, 7, 1, 0.5 + ch * 0.5);
      P(IRN[0], x - 8, gy - 18, 4, 10); P(IRN[2], x - 7, gy - 17, 2, 8); P(IRN[4], x - 7, gy - 17, 2, 1); // the yoke's back arm
      const coil = (k) => (ch > k / 3 ? (Math.sin(time * 30 + k) > 0 ? SW : RUNE) : "#2fbfa8");
      const [mx, my] = mortarBarrel(x, gy - 14, dir, 15, 4.6, 5.4, kick, [{ u: 5, col: coil(0) }, { u: 7.5, col: coil(1) }, { u: 10, col: coil(2) }], ch > 0 ? "#d8fff4" : "#0a0e10");
      for (let yy = -3; yy <= 3; yy++) for (let xx = -3; xx <= 3; xx++) { const d = Math.hypot(xx, yy); if (d <= 2.6) P(d > 1.8 ? IRN[0] : d < 0.8 ? (ch > 0 ? SW : RUNE) : xx + yy < 0 ? IRN[5] : IRN[3], x + xx, gy - 14 + yy); } // the pivot, a rune at its pin
      P(IRN[0], x + 4, gy - 18, 4, 10); P(IRN[3], x + 5, gy - 17, 2, 8); P(IRN[4], x + 5, gy - 17, 2, 1); P(IRN[0], x - 7, gy - 10, 14, 2); P(IRN[3], x - 6, gy - 10, 12, 1); // ...its front arm
      if (ch > 0) drawGlowAt("aurora", ch > 0.6 ? 2 : 1, mx, my, 0.3 + ch * 0.6);
      if (since < 0.8) for (let i = 0; i < 6; i++) { // smoke from the muzzle after a shot
        const k = since / 0.8, r = 1 + Math.round(k * 2 + hash(i, m.id) * 1.5);
        const sx = mx + face * (2 + k * 6) + (hash(i, 3) - 0.5) * 6 * k, sy = my - 2 - k * 12 - hash(i, 4) * 4 * k;
        P(i % 2 ? "#6a6e72" : "#8a8e92", sx - r / 2, sy - r / 2, r, r, (1 - k) * 0.7);
      }
    }
  }
  // A bomb in flight: a dark iron orb with a big lens on its front (the lightning pulsing inside), a teal ring round the
  // lens with a light running round it, teal lines out to its rim, and a beacon on an antenna blinking faster as it falls
  const BOMB = ["#14191b", "#22292c", "#2f3a3d", "#44524f", "#66787a", "#b8c8c4"]; // dark iron: rim .. shine
  function drawBomb(x, y, ang, t, seed, falling) {
    const Rb = 6, pulse = 0.5 + 0.5 * Math.sin(t * 9), c = Math.cos(ang), s = Math.sin(ang), fr = Math.floor(t * 20);
    drawGlowAt("aurora", 2, x, y, 0.35 + 0.3 * pulse);
    for (let yy = -Rb; yy <= Rb; yy++) for (let xx = -Rb; xx <= Rb; xx++) {
      const d = Math.hypot(xx, yy);
      if (d > Rb + 0.4) continue;
      const u = xx * c + yy * s, v = -xx * s + yy * c, w = Math.hypot(u, v);
      let col;
      if (w < 2.6) col = w < 0.8 + pulse * 1.6 ? SW : hash(fr + seed, Math.round(u * 7 + v * 3 + 50)) > 0.45 ? "#d8fff4" : "#8af7df"; // the lens
      else if (w < 3.5) col = (Math.floor(t * 14) + Math.round(Math.atan2(v, u) * 3)) % 5 === 0 ? SW : RUNE; // its ring
      else if (Math.abs(u) < 0.5 || Math.abs(v) < 0.5) col = d > Rb - 0.7 ? BOMB[0] : "#2fbfa8"; // lines to the rim
      else {
        const light = ((-xx * 0.55 - yy * 0.75) / Rb) * 0.9 + Math.sqrt(Math.max(0, 1 - (d * d) / (Rb * Rb))) * 0.8 - 0.1;
        col = BOMB[d > Rb - 0.6 ? 0 : Math.max(1, Math.min(4, Math.round(1 + light * 3)))];
        if (Math.hypot(xx + 2.4, yy + 3) < 1.1) col = BOMB[5]; // the shine
      }
      P(col, x + xx, y + yy);
    }
    const up = (n) => [x + Math.round(s * n), y - Math.round(c * n)]; // the antenna, and its beacon
    for (let n = Rb; n <= Rb + 2; n++) { const [fx, fy] = up(n); P(n === Rb ? IRN[3] : IRN[4], fx, fy); }
    const [tx, ty] = up(Rb + 3), on = Math.sin(t * (8 + falling * 40)) > 0;
    P(on ? SW : RUNE, tx, ty);
    if (on) drawGlowAt("aurora", 0, tx, ty, 0.9);
  }
  const BOOM_FIRE = ["#ffffff", "#fff3b0", "#ffd050", "#ff9a30", "#e0601c", "#9a3418"];
  function drawMortarBombs(world, camX, time) {
    for (const bm of world.mortarBombs) {
      const { x, y, u, falling } = Game.bombAt(bm), sx = Math.round(x - camX);
      if (sx < -30 || sx > VIEW_W + 30) continue;
      for (let k = 1; k <= 6; k++) { // its trail of sparks
        const ub = { ...bm, age: bm.age - k * 0.05 };
        if (ub.age <= 0) break;
        const q = Game.bombAt(ub), fr = Math.floor(time * 20);
        P(k < 3 ? "#d8fff4" : RUNE, q.x - camX + (hash(k, fr) - 0.5) * 3, q.y + (hash(k + 4, fr) - 0.5) * 3, 1, 1, 1 - k / 7);
      }
      const fallK = falling;
      if (fallK > 0) { const k = fallK; for (let j = 2; j < 4 + k * 10; j += 2) P("#8af7df", sx + (j % 4) - 1, Math.round(y) - 7 - j, 1, 2, (1 - j / (5 + k * 10)) * 0.6 * k); } // streaking down
      drawBomb(sx, Math.round(y), bm.face * bm.age * Math.PI * 1.4, time, bm.seed, fallK); // (tumbling end over end)
    }
    for (const bm of world.booms) { // the explosion
      const x = bm.x - camX, y = bm.y, t = bm.t, R = bm.R || MORTAR.blast, gy = bm.gy, seed = bm.seed;
      if (x < -R * 2 || x > VIEW_W + R * 2) continue;
      const end = MORTAR.boom + 0.8;
      if (gy !== null) { // the scorch mark, lingering
        const a = Math.min(1, (end - t) / 0.5) * 0.85;
        for (let dx = -R * 0.7; dx <= R * 0.7; dx++) { const w = 1 - Math.abs(dx) / (R * 0.7); if (hash(Math.round(dx), seed) < 0.2 + w) P("#14181a", x + dx, gy, 1, 1, a * w + 0.15 * a); if (w > 0.5 && hash(Math.round(dx), seed + 1) > 0.6) P("#14181a", x + dx, gy + 1, 1, 1, a * w); }
        if (t < 0.9) for (let i = 0; i < 6; i++) P(hash(i, Math.floor(t * 10)) > 0.5 ? "#ffb040" : "#e0601c", x + (hash(i, seed) - 0.5) * R * 1.2, gy, 1, 1, 1 - t / 0.9); // embers on it
      }
      if (t >= MORTAR.boom + 0.6) continue;
      // the flash
      if (t < 0.1) { drawGlowAt("white", 5, x, y, 1); b.globalAlpha = 0.35 * (1 - t / 0.1); b.fillStyle = "#ffffff"; b.fillRect(0, 0, VIEW_W, VIEW_H); b.globalAlpha = 1; }
      if (t < 0.7) drawGlowAt("fire", 5, x, y - 8, (1 - t / 0.7) * 0.9);
      // the shockwave, racing out along the ground and up
      if (t < 0.3) { const v = t / 0.3, r = R * (0.3 + 0.9 * Math.sqrt(v)); for (let an = Math.PI; an < Math.PI * 2; an += 0.03) P(v < 0.4 ? SW : SICE, x + Math.cos(an) * r, y + 4 + Math.sin(an) * r * 0.6, 2, 1, (1 - v) * 0.9); }
      // dust kicked up along the ground both ways
      if (gy !== null && t < 0.9) for (const sd of [-1, 1]) for (let i = 0; i < 5; i++) {
        const v = Math.min(1, t / 0.5), dx = sd * R * (0.3 + 0.8 * v) * (0.6 + hash(i, seed + sd) * 0.4), r = 2 + Math.round(v * 3 * hash(i, seed + 5));
        P(i % 2 ? "#8a8478" : "#a8a090", x + dx - r / 2, gy - r - v * 3 * hash(i, 7), r, r, (1 - t / 0.9) * 0.7);
      }
      // the fireball: puffs of fire bursting out and up, burning from white to yellow to orange, then dark smoke rising
      const puffs = [];
      for (let i = 0; i < 26; i++) {
        const a = Math.PI - 0.1 + hash(i, seed) * (Math.PI + 0.2), dist = R * 0.85 * (0.25 + 0.75 * hash(i, seed + 1)), life = 0.45 + hash(i, seed + 2) * 0.6;
        const k = t / life, out = 1 - (1 - Math.min(1, t / 0.28)) ** 3;
        const r = (4 + hash(i, seed + 3) * 5) * (0.45 + out * 0.9) * (k > 0.8 ? 1 + (k - 0.8) * 1.2 : 1);
        puffs.push({ px: x + Math.cos(a) * dist * out, py: Math.min(y + 4, y + Math.sin(a) * dist * out * 0.75) - t * t * 22 - (k > 0.6 ? (k - 0.6) * 18 : 0), r, k });
      }
      for (let i = 0; i < 9; i++) { const k = (t - 0.2 - i * 0.04) / 1.3; if (k > 0 && k < 1) puffs.push({ px: x + (hash(i, seed + 9) - 0.5) * 14 + Math.sin(t * 2 + i) * 3, py: y - 8 - k * 46 - i * 4, r: 4 + k * 7 + (i % 3), k: 0.85 + k * 0.6 }); } // the smoke column, a mushroom rising
      puffs.sort((p1, p2) => p2.k - p1.k); // (the oldest, darkest at the back)
      for (const pf of puffs) {
        if (pf.k >= 1.45) continue;
        const ci = Math.min(5, Math.floor(pf.k * 7)), smoke = pf.k > 0.85, a = smoke ? Math.max(0, 1 - (pf.k - 0.85) / 0.6) * 0.8 : 1;
        const rr = Math.round(pf.r);
        for (let yy = -rr; yy <= rr; yy++) for (let xx = -rr; xx <= rr; xx++) {
          const d = Math.hypot(xx, yy);
          if (d > pf.r) continue;
          const shade = xx + yy > pf.r * 0.5;
          const col = smoke ? (shade ? "#2c2a2e" : yy < -pf.r * 0.4 ? "#5a585e" : "#424046") : BOOM_FIRE[Math.min(5, ci + (shade ? 1 : 0))];
          P(col, pf.px + xx, pf.py + yy, 1, 1, a);
        }
      }
      // lightning lashing out of it: the bomb's charge let loose
      if (t < 0.35) for (let i = 0; i < 6; i++) { const an = Math.PI + hash(i, seed + 4) * Math.PI, len = R * (0.6 + hash(i, seed + 6) * 0.6) * Math.min(1, t * 6); stormArc(x, y, x + Math.cos(an) * len, y + Math.sin(an) * len, 700 + i * 13 + Math.floor(t * 30), i % 2 ? SW : SICE, 1 - t / 0.35); }
      // iron shards and bits of its glass flying out, falling back down
      if (t < 1.1) for (let i = 0; i < 24; i++) {
        const an = Math.PI + 0.15 + hash(i, seed + 7) * (Math.PI - 0.3), v = 90 + hash(i, seed + 8) * 150;
        let sx = x + Math.cos(an) * v * t, sy = y + Math.sin(an) * v * t + 260 * t * t;
        if (gy !== null && sy > gy - 1) sy = gy - 1;
        const glass = i % 4 === 0, ember = i % 4 === 1;
        P(glass ? SICE : ember ? (t < 0.5 ? "#ffd050" : "#e0601c") : i % 2 ? MIR.m : MIR.l, sx, sy, glass || ember ? 1 : 2, glass || ember ? 1 : 2, Math.min(1, (1.1 - t) * 3));
      }
    }
  }

  // ---- The laser gate: two emitters (twin rune pillars, or an iron gantry), a laser strung between them sliding up
  // and down and blinking on and off ----

  function drawLaserGates(level, camX, time, front) { // front: just the beam and its warning (in front of the runners)
    const G = LASER_GATE;
    for (const g of level.laserGates) {
      const a = g.x0 - camX, z = g.x1 - camX;
      if (z < -20 || a > VIEW_W + 20) continue;
      const st = level.laserState(g, time), y = Math.round(st.y), top = g.gy - G.high - 8;
      if (g.vertical) { drawArchGate(g, st, a, z, time, front); continue; }
      if (front) {
        if (st.warn > 0) for (let x = a + 5; x < z - 4; x++) if ((x + Math.floor(time * 20)) % 4 < 2) P(RUNE, x, y, 1, 1, 0.35 + 0.4 * st.warn);
        if (!st.on) continue;
        const fr = Math.floor(time * 30);
        for (let x = a + 5; x < z - 4; x++) {
          const w = hash(fr, x >> 2) > 0.55 ? 1 : 0;
          P("#2fbfa8", x, y - 1 - w, 1, 3 + 2 * w, 0.5); P(RUNE, x, y - 1, 1, 3, 0.8);
          P(((x - time * 300) % 16 + 16) % 16 < 3 ? "#ffffff" : "#eafff8", x, y);
        }
        for (const ex of [a + 4, z - 4]) drawGlowAt("aurora", 1, ex, y, 0.8);
        continue;
      }
      // each emitter (chosen design CH1): a carved post, a big cog and a small drive cog on top, the emitter hanging on
      // two chains, and a rune-carved stone counterweight rising on the far side as it sinks. The cogs turn as it moves.
      const lift = (g.gy - G.low - st.y) / (G.high - G.low), ang = lift * 6, postTop = top + 4;
      for (const [ex, side] of [[a, 1], [z, -1]]) {
        for (let yy = postTop; yy < g.gy - 8; yy++) { P("#262e30", ex - 4, yy, 9, 1); P(yy % 7 === 0 ? "#4a5454" : "#828c8c", ex - 3, yy, 7, 1); P("#c4cccc", ex - 3, yy, 1, 1); P("#646e6e", ex + 3, yy, 1, 1); }
        // its base (chosen B1): two carved steps, riveted iron corner brackets, a band of runes that lights up while the beam's on
        P("#262e30", ex - 9, g.gy - 4, 19, 4); P("#828c8c", ex - 8, g.gy - 4, 17, 3); P("#c4cccc", ex - 8, g.gy - 4, 17, 1); P("#4a5454", ex - 8, g.gy - 1, 17, 1);
        P("#262e30", ex - 7, g.gy - 8, 15, 4); P("#a0aaaa", ex - 6, g.gy - 8, 13, 3); P("#c4cccc", ex - 6, g.gy - 8, 13, 1);
        for (let dx = -5; dx <= 5; dx += 2) P(st.on ? RUNE : "#2a6a62", ex + dx, g.gy - 6, 1, 1, st.on ? 1 : 0.8);
        if (st.on) drawGlowAt("aurora", 1, ex, g.gy - 6, 0.5);
        for (const dx of [-9, 8]) { P("#2a3234", ex + dx, g.gy - 5, 2, 5); P("#7a8688", ex + dx, g.gy - 5, 2, 1); P("#2a3234", ex + dx, g.gy - 2); P("#7a8688", ex + dx, g.gy - 3); }
        P("#2a3234", ex + 4 * side, g.gy - 3); P("#2a3234", ex + 5 * side, g.gy - 2); // a little crack
        for (let i = 0; i < 10; i++) if (hash(i, g.id + side) > 0.4) P(i % 2 ? "#5aa83a" : "#4a8a3a", ex - 8 + i * 2, g.gy - 9);
        gateCog(ex, top, 6, ang, RUNE); gateCog(ex - side * 7, top + 4, 3, -ang * 2, "#2a6a62");
        for (const cx of [ex + side * 3, ex + side * 6]) for (let yy = top + 5; yy < y - 5; yy += 2) { P("#7a8688", cx, yy); P("#2a3234", cx, yy + 1); } // the two chains
        P("#7a8688", Math.min(ex + side * 3, ex + side * 6), y - 5, 4, 1);
        const cw = Math.round(top + 6 + (g.gy - 10 - y) * 0.8), wx = ex - side * 5; // the counterweight
        for (let yy = top + 7; yy < cw; yy += 2) { P("#7a8688", wx, yy); P("#2a3234", wx, yy + 1); }
        P("#262e30", wx - 3, cw, 7, 6); P("#828c8c", wx - 2, cw + 1, 5, 4); P("#c4cccc", wx - 2, cw + 1, 5, 1); P("#2fbfa8", wx, cw + 3);
        const lx = ex + side * 4; // the emitter
        P("#2a3234", lx - 3, y - 3, 7, 6); P("#7a8688", lx - 3, y - 3, 7, 1); P("#262e30", lx - 1, y - 1, 3, 3); P(st.on ? "#ffffff" : RUNE, lx, y);
        drawGlowAt("aurora", 0, lx, y, st.on ? 0.9 : 0.35);
      }
    }
  }
  // ---- The vertical laser gate (v7.51, chosen V3-H): a stone arch over the course on two pillars, a chain under it, and
  // a gear rolling along the chain with the laser hanging off its hub (a pipe of energy from the hub down into a finned
  // housing and its lens). While it warns, energy climbs the pillars and runs along the chain from both ends into the
  // gear, the arch's runes light up from the gear outwards and the lens glows; then the beam fires straight down ----
  function agBox(x, y, w, h) { P(SST.edge, x - 1, y - 1, w + 2, h + 2); P(SST.mid, x, y, w, h); P(SST.hi, x, y, w, 1); P(SST.light, x, y + 1, 1, h - 1); P(SST.dark, x + w - 1, y + 1, 1, h - 1); P(SST.deep, x + 1, y + h - 1, w - 2, 1); }
  function agCog(cx, cy, r, ang, glow) {
    for (let yy = -r - 1; yy <= r + 1; yy++) for (let xx = -r - 1; xx <= r + 1; xx++) {
      const d = Math.hypot(xx, yy), tooth = Math.cos((Math.atan2(yy, xx) - ang) * 8) > 0.2;
      if (d > (tooth ? r + 0.8 : r - 0.2)) continue;
      P(d > r - 1.2 ? SIRON.m : d > 2.2 ? SIRON.l : glow > 0 ? (glow > 0.6 ? "#eafff8" : RUNE) : "#2a6a62", cx + xx, cy + yy);
    }
  }
  function drawArchGate(g, st, a, b, time, front) {
    const G = LASER_GATE, gy = g.gy, top = gy - G.archUp, w = st.on ? 1 : st.warn, x = Math.round(st.x - (g.x0 - a)), gearY = top + 9, lensY = gearY + 14;
    if (front) { // the beam and its warning (in front of the runners)
      if (st.warn > 0) { const al = 0.4 + 0.5 * Math.sin(time * 30); for (let yy = lensY + 1; yy < gy; yy += 3) P(RUNE, x, yy, 1, 1, al * (0.4 + st.warn * 0.6)); }
      if (st.on) {
        const fr = Math.floor(time * 30);
        for (let yy = lensY + 1; yy < gy; yy++) {
          const j = hash(yy, fr) > 0.8 ? 1 : 0;
          P("#2fbfa8", x - 2 - j, yy, 1, 1, 0.5); P(RUNE, x - 1, yy); P("#eafff8", x, yy); P(RUNE, x + 1, yy); P("#2fbfa8", x + 2 + j, yy, 1, 1, 0.5);
          if ((yy + time * 300) % 14 < 2) P("#ffffff", x - 1, yy, 3, 1);
        }
        drawGlowAt("white", 1, x, lensY, 0.7);
        for (let i = 0; i < 6; i++) { const an = Math.PI + hash(i, fr) * Math.PI; P(i % 2 ? "#eafff8" : RUNE, x + Math.cos(an) * hash(i + 3, fr) * 6, gy - 1 + Math.sin(an) * hash(i + 5, fr) * 5); }
        for (let i = -3; i <= 3; i++) P("#1a2226", x + i, gy, 1, 1, 0.6);
      }
      return;
    }
    const archY = (xx) => { const u = (xx - a) / (b - a); return top - 4 - Math.round(Math.sin(Math.max(0, Math.min(1, u)) * Math.PI) * 12); };
    for (const px of [a, b]) { // the pillars: energy climbing up their middle as it charges, a vine with a little flower
      agBox(px - 4, top + 2, 9, gy - top - 2);
      for (let yy = top + 8; yy < gy - 6; yy += 10) { P(SIRON.d, px - 4, yy, 9, 1); P(SIRON.l, px - 4, yy - 1, 9, 1, 0.5); }
      for (let yy = top + 6; yy < gy - 6; yy += 3) P(w > 0 && (gy - yy) / (gy - top) < w * 1.4 ? (hash(Math.floor(time * 20), yy) > 0.3 ? "#eafff8" : RUNE) : "#1d6a5c", px, yy, 1, 2);
      agBox(px - 6, gy - 4, 13, 4); agBox(px - 7, gy - 2, 15, 2);
      for (let i = -6; i < 7; i++) if (hash(i, px + g.id) > 0.45) P("#5aa83a", px + i, gy - 5);
      const vx = px + (px === a ? 4 : -4); for (let k = 0; k < 5; k++) P(k % 2 ? "#4a8a3a" : "#5aa83a", vx, top + 4 + k * 2, 1, 2); P("#ff9af0", vx, top + 14);
    }
    for (let xx = a - 6; xx <= b + 6; xx++) { const yy = archY(xx); P(SST.edge, xx, yy - 1, 1, 7); P((xx - a) % 9 === 0 ? SST.deep : SST.mid, xx, yy, 1, 5); P(SST.hi, xx, yy, 1, 1); P(SST.deep, xx, yy + 4, 1, 1); }
    for (let xx = a + 8; xx < b - 6; xx += 10) { const yy = archY(xx) + 2, on = w > 0 && Math.abs(xx - x) / (b - a) < w; P(on ? (Math.sin(time * 25 + xx) > 0 ? "#eafff8" : RUNE) : "#2a6a62", xx, yy, 2, 1); }
    const kx = Math.round((a + b) / 2), kp = 0.5 + 0.5 * Math.sin(time * 3); // the keystone, pulsing
    agBox(kx - 3, top - 21, 7, 6); P(kp > 0.5 ? "#eafff8" : RUNE, kx, top - 19, 1, 3); P(RUNE, kx - 1, top - 18, 3, 1); drawGlowAt("aurora", 0, kx, top - 18, 0.3 + 0.3 * kp);
    // the chain, its links running as the gear rolls; while it charges, sparks of energy run along it from both ends into the gear
    for (let xx = a + 5; xx < b - 4; xx++) { const k = (((xx - Math.floor(x * 0.5)) >> 1) % 2 + 2) % 2; P(k ? SIRON.l : SIRON.d, xx, top + 3 + (k ? 0 : 1)); }
    if (w > 0) for (const [from, dir] of [[a + 5, 1], [b - 5, -1]]) { const len = Math.abs(x - from); for (let k = 0; k < 3; k++) { const d = ((time * 90 + k * 22) % Math.max(8, len)); P("#eafff8", from + dir * d, top + 3, 2, 1); P(RUNE, from + dir * (d - 2), top + 3, 1, 1, 0.7); } }
    const fr = Math.floor(time * 24), was = level_laserX(g, time - 0.05, a);
    if (Math.abs(was - x) > 0) for (let i = 0; i < 2; i++) P(hash(fr, i) > 0.5 ? "#ffd23f" : "#eafff8", x + (hash(fr, i + 3) - 0.5) * 8, top + 4 + hash(fr, i + 5) * 3);
    // the gear, and the laser hanging off its hub
    agCog(x, gearY, 6, (st.x - g.x0) * 0.25, w);
    P(SIRON.d, x - 1, gearY + 3, 3, 5); P(w > 0 ? RUNE : "#1d6a5c", x, gearY + 3, 1, 5);
    agBox(x - 4, gearY + 8, 9, 5); P(SIRON.l, x - 4, gearY + 8, 9, 1); P(SIRON.d, x - 5, gearY + 10, 1, 2); P(SIRON.d, x + 5, gearY + 10, 1, 2);
    P(SIRON.d, x - 2, lensY - 1, 5, 1); P(w > 0 ? (w > 0.6 ? "#eafff8" : RUNE) : "#1d6a5c", x - 1, lensY - 1, 3, 1);
    if (w > 0) drawGlowAt("aurora", 1, x, lensY, 0.3 + 0.6 * w);
  }
  // ---- The laser sword (v7.52): the vertical gate's stone arch, a gear at its top, and a laser blade hanging from the
  // gear's hub on a carved hilt, swinging like a mace and stretching so its tip always touches the ground. Off for a
  // moment in the middle of each swing: just the hilt's lens glowing, then its outline flickering back ----
  function drawLaserSwords(level, camX, time, front) {
    const L = LASER_SWORD;
    for (const sw of level.laserSwords) {
      const x = Math.round(sw.x - camX), gy = sw.gy, reach = level.swordReach(), a = Math.round(x - reach - 12), b = Math.round(x + reach + 12);
      if (b < -20 || a > VIEW_W + 20) continue;
      const st = level.swordState(sw, time), py = gy - L.up, hx = x + Math.sin(st.ang) * 8, hy = py + Math.cos(st.ang) * 8;
      if (front) { // the blade (in front of the runners)
        const len = (gy - hy) / Math.cos(st.ang), sx = Math.sin(st.ang), cy = Math.cos(st.ang), fr = Math.floor(time * 30);
        if (st.on) {
          for (let d = 0; d < len; d++) {
            const bx = hx + sx * d, by = hy + cy * d, j = hash(d, fr) > 0.8 ? 1 : 0;
            P("#2fbfa8", bx - 2 - j, by, 1, 1, 0.5); P(RUNE, bx - 1, by); P("#eafff8", bx, by); P(RUNE, bx + 1, by); P("#2fbfa8", bx + 2 + j, by, 1, 1, 0.5);
            if ((d + time * 260) % 16 < 2) P("#ffffff", bx - 1, by, 3, 1);
          }
          const tx = hx + sx * len; // sparks and a scorch where its tip drags along the ground
          for (let i = 0; i < 5; i++) { const an = Math.PI + hash(i, fr) * Math.PI; P(i % 2 ? "#eafff8" : RUNE, tx + Math.cos(an) * hash(i + 3, fr) * 6, gy - 1 + Math.sin(an) * hash(i + 5, fr) * 4); }
          P("#1a2226", tx - 2, gy, 5, 1, 0.6);
          drawGlowAt("aurora", 1, hx, hy, 0.6);
        } else if (st.ghost > 0 && Math.floor(time * 40) % 2) { // its outline flickering back
          for (let d = 0; d < len; d += 2) P(RUNE, hx + sx * d, hy + cy * d, 1, 1, 0.25 + 0.5 * st.ghost);
        }
        continue;
      }
      // the arch and its pillars
      const archY = (xx) => { const u = (xx - a) / (b - a); return py - 10 - Math.round(Math.sin(Math.max(0, Math.min(1, u)) * Math.PI) * 10); };
      for (const px of [a, b]) {
        agBox(px - 4, py - 6, 9, gy - py + 6);
        for (let yy = py; yy < gy - 6; yy += 10) { P(SIRON.d, px - 4, yy, 9, 1); P(SIRON.l, px - 4, yy - 1, 9, 1, 0.5); }
        for (let yy = py - 2; yy < gy - 6; yy += 3) P(st.on ? "#1d6a5c" : RUNE, px, yy, 1, 2, st.on ? 1 : 0.8);
        agBox(px - 6, gy - 4, 13, 4); agBox(px - 7, gy - 2, 15, 2);
        for (let i = -6; i < 7; i++) if (hash(i, px + sw.id) > 0.45) P("#5aa83a", px + i, gy - 5);
      }
      for (let xx = a - 6; xx <= b + 6; xx++) { const yy = archY(xx); P(SST.edge, xx, yy - 1, 1, 7); P((xx - a) % 9 === 0 ? SST.deep : SST.mid, xx, yy, 1, 5); P(SST.hi, xx, yy, 1, 1); P(SST.deep, xx, yy + 4, 1, 1); }
      for (let xx = a + 6; xx < b - 4; xx += 9) P(st.on ? RUNE : "#2a6a62", xx, archY(xx) + 2, 2, 1);
      // a strut from the keystone down to the gear, the gear (turning with the swing), and the hilt on its hub
      P(SIRON.d, x - 1, archY(x) + 4, 3, py - archY(x) - 6); P(SIRON.l, x, archY(x) + 4, 1, py - archY(x) - 6);
      agCog(x, py, 6, st.ang * 3, st.on ? 0 : 1);
      const sx = Math.sin(st.ang), cy = Math.cos(st.ang);
      for (let d = 0; d <= 8; d++) for (let k = -2; k <= 2; k++) { // the hilt: a carved grip, a crossguard, a lens at its end
        const w = d >= 6 ? 2 : 1;
        if (Math.abs(k) > w) continue;
        P(d >= 7 ? (st.on ? "#eafff8" : RUNE) : Math.abs(k) === w ? SIRON.d : d % 2 ? SIRON.l : SIRON.m, x + sx * d + cy * k, py + cy * d - sx * k);
      }
    }
  }

  const level_laserX = (g, t, a) => { const G = LASER_GATE, p = ((t / g.sway + g.swayPhase) % 1 + 1) % 1, s = 0.5 - 0.5 * Math.cos(p * Math.PI * 2); return Math.round(a + G.edge + (g.x1 - g.x0 - 2 * G.edge) * s); };

  function gateCog(x, y, r, ang, hub) { // a little iron cog, its teeth turning with ang
    for (let yy = -r - 1; yy <= r + 1; yy++) for (let xx = -r - 1; xx <= r + 1; xx++) {
      const d = Math.hypot(xx, yy), a = Math.atan2(yy, xx) - ang, tooth = Math.cos(a * Math.max(6, r + 2)) > 0.2;
      if (d > (tooth ? r + 0.2 : r - 1)) continue;
      P(d > r - 1.6 ? (tooth ? "#4c5658" : "#2a3234") : d > r * 0.5 ? "#7a8688" : d > 1.2 ? "#4c5658" : hub, x + xx, y + yy);
    }
  }

  // ---- The gear laser: a carved post, a big gear turning on top of it carrying a laser ----

  const GM = { iron: "#4c5658", ironL: "#7a8688", ironD: "#2a3234", rim: "#5e6a6c", bolt: "#a8b4b6", steel: "#c8d4d8", steelD: "#7a8a90" };
  function drawGear(cx, cy, ang, R) { // teeth, a rim, spokes, a hub with a rune, bolts
    for (let yy = -R - 2; yy <= R + 2; yy++) for (let xx = -R - 2; xx <= R + 2; xx++) {
      const d = Math.hypot(xx, yy), a = Math.atan2(yy, xx) - ang, tooth = Math.cos(a * 12) > 0.3;
      if (d > (tooth ? R + 1.6 : R)) continue;
      let c = null;
      if (d > R - 0.5) c = tooth ? (Math.sin(a * 12) > 0 ? GM.ironL : GM.iron) : GM.ironD;
      else if (d > R - 2.5) c = xx + yy < 0 ? GM.ironL : GM.rim;
      else if (d > 3.5) c = Math.abs(Math.sin(a * 2)) < 0.22 ? GM.rim : null;
      else c = d > 1.5 ? GM.iron : GM.ironD;
      if (c) P(c, cx + xx, cy + yy);
      if (d > R - 2.5 && d < R - 1.5 && Math.cos(a * 4) > 0.97) P(GM.bolt, cx + xx, cy + yy);
    }
    P(RUNE, cx, cy);
  }
  function drawEmitter(cx, cy, ang, lit, charge) { // a sleek pale-metal barrel: fins, an energy line, a lens ring
    const dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy, ny = dx;
    for (let k = 3; k <= 17; k++) {
      const x = cx + dx * k, y = cy + dy * k, w = k > 14 ? 2 : k > 6 ? 1.5 : 2.5;
      for (let s = -w; s <= w; s += 0.5) P(Math.abs(s) >= w - 0.5 ? GM.ironD : s < 0 ? GM.steel : GM.steelD, x + nx * s, y + ny * s);
      P(lit ? "#eafff8" : "#3fbfa8", x, y, 1, 1, lit ? 1 : 0.7);
      if (k === 8 || k === 10 || k === 12) for (let s = -3.5; s <= 3.5; s += 0.5) P(Math.abs(s) > 3 ? GM.ironD : GM.steelD, x + nx * s, y + ny * s);
    }
    const ex = cx + dx * 18, ey = cy + dy * 18;
    for (let a = 0; a < Math.PI * 2; a += 0.4) P(lit ? RUNE : "#2fbfa8", ex + Math.cos(a) * 2.2, ey + Math.sin(a) * 2.2);
    P(lit ? "#eafff8" : RUNE, ex - 0.5, ey - 0.5, 2, 2);
    if (lit) drawGlowAt("aurora", 1, ex, ey, 0.5 + 0.3 * charge);
  }
  // small 7 x 7 six-tooth cogs (two frames, so they turn), seen through a little window into the machine
  const COG = [["..x.x..", ".xxxxx.", "xxx.xxx", ".x.o.x.", "xxx.xxx", ".xxxxx.", "..x.x.."], [".x...x.", ".xxxxx.", "xx...xx", "xx.o.xx", "xx...xx", ".xxxxx.", ".x...x."]];
  function drawCog(x, y, frame, clip, back) {
    COG[((frame % 2) + 2) % 2].forEach((r, j) => [...r].forEach((ch, i) => {
      const X = x + i, Y = y + j;
      if (X < clip[0] || X >= clip[0] + clip[2] || Y < clip[1] || Y >= clip[1] + clip[3]) return;
      if (ch === "x") P(back ? (i + j < 5 ? "#5a6668" : i + j > 7 ? "#2a3436" : "#3e4a4c") : (i + j < 5 ? "#a8b4b6" : i + j > 7 ? "#4a5658" : "#7a8688"), X, Y);
      else if (ch === "o") P(RUNE, X, Y);
      else if (Math.abs(i - 3) + Math.abs(j - 3) <= 1) P("#1a2224", X, Y);
    }));
  }
  function drawMachineWindow(x, y, mainAng) { // a glimpse into the machine: cogs half hidden behind the stone, more turning deep inside
    const f = Math.floor(mainAng / (Math.PI / 8) + 100), ox = x + 2, oy = y + 2, ow = 9, oh = 9, clip = [ox, oy, ow, oh];
    P("#2a3234", x, y, 13, 13); P("#56626a", x + 1, y + 1, 11, 11); P("#8a9696", x + 1, y + 1, 11, 1); P("#3c4848", x + 1, y + 11, 11, 1);
    P("#0a1012", ox, oy, ow, oh);
    drawGlowAt("teal", 0, ox + 4, oy + 5, 0.4);
    for (let yy = -7; yy <= 7; yy++) for (let xx = -7; xx <= 7; xx++) { const d = Math.hypot(xx, yy), a = Math.atan2(yy, xx) - mainAng * 0.5; if (d > (Math.cos(a * 10) > 0.4 ? 6.8 : 5.6) || d < 4.2) continue; const X = ox + 6 + xx, Y = oy + 7 + yy; if (X >= ox && X < ox + ow && Y >= oy && Y < oy + oh) P("#1e2a2c", X, Y); }
    P("#162022", ox + 3, oy, 1, oh);
    drawCog(ox + 3, oy + 3, f + 1, clip, true); drawCog(ox - 1, oy - 1, f, clip, false);
    P("#1a2224", ox, oy, ow, 1); P("#1a2224", ox, oy, 1, oh); P("#6a7676", ox + ow, oy, 1, oh + 1); P("#6a7676", ox, oy + oh, ow, 1);
    P("#cfe6e6", ox + ow - 2, oy + 1, 1, 1, 0.7);
    for (const [bx, by] of [[x + 1, y + 1], [x + 11, y + 1], [x + 1, y + 11], [x + 11, y + 11]]) P(GM.bolt, bx, by);
  }
  function drawCarvedPost(x, gy, top, time, ang) { // the carved rune column it stands on
    const w = 13, x0 = x - 6;
    P(GM.ironD, x0 - 5, gy - 5, w + 10, 5); P("#6a7676", x0 - 4, gy - 5, w + 8, 4); P("#8a9696", x0 - 4, gy - 5, w + 8, 1);
    P(GM.ironD, x0 - 2, gy - 9, w + 4, 4); P("#6a7676", x0 - 1, gy - 9, w + 2, 3); P("#8a9696", x0 - 1, gy - 9, w + 2, 1);
    for (const s of [-1, 1]) for (let k = 0; k < 7; k++) P(GM.iron, x + s * (7 + k * 0.6), gy - 9 - k * 2, 2, 2); // braces
    if (top >= gy - 10) return;
    P("#2a3234", x0 - 1, top, w + 2, gy - 9 - top); P("#6a7676", x0, top, w, gy - 9 - top); P("#8a9696", x0, top, 2, gy - 9 - top); P("#4c5656", x0 + w - 2, top, 2, gy - 9 - top);
    const winTop = top + 24, win = winTop < gy - 26;
    for (let y = top + 8; y < gy - 12; y += 12) { if (win && y + 3 > winTop - 1 && y < winTop + 16) continue; P("#2a3234", x0 - 2, y, w + 4, 3); P("#9aa6a6", x0 - 1, y, w + 2, 1); } // carved bands
    for (let y = top + 13, i = 0; y < gy - 16; y += 30, i++) { // glowing rune panels
      P("#1a2a2f", x0 + 3, y, 7, 7); const a = 0.6 + 0.4 * Math.sin(time * 3 + i);
      P(RUNE, x0 + 4, y + 1, 5, 1, a); P(RUNE, x0 + 6, y + 1, 1, 5, a); P(RUNE, x0 + 4, y + 5, 2, 1, a); drawGlowAt("aurora", 0, x0 + 6, y + 3, 0.25 * a);
    }
    if (win) drawMachineWindow(x0, winTop, ang);
    for (let y = top + 2; y < gy - 10; y++) { const s = Math.sin(y / 5); if (Math.cos(y / 5) > 0) { P(GM.ironD, x + s * 7.5 - 1, y, 3, 1); P((y + Math.floor(time * 30)) % 7 < 2 ? "#eafff8" : "#2fbfa8", x + s * 7.5, y); } } // an energy pipe spiralling up
    for (const [dx, dy] of [[0, 2], [1, 3], [11, 40], [12, 41]]) if (top + dy < gy - 10) P("#5a9a44", x0 + dx, top + dy); // moss
  }
  function drawGearLasers(level, camX, time, front) { // front: just the beams and aim lines (in front of the runners)
    for (const gl of level.gearLasers) {
      const st = level.gearState(gl, time), cx = gl.x - camX;
      const beam = st.phase === "warn" || st.phase === "fire" ? level.gearBeam(gl, st.ang) : null;
      if (front) {
        if (beam && st.phase === "warn") drawAim(beam, camX, time);
        if (beam && st.phase === "fire") drawBeam(beam, camX, time, st.u * GEAR_LASER.beam, GEAR_LASER.beam);
        continue;
      }
      if (cx < -40 || cx > VIEW_W + 40) continue;
      drawCarvedPost(cx, gl.gy, gl.cy + 12, time, st.ang);
      P(GM.ironD, cx - 7, gl.cy + 9, 15, 5); P(GM.rim, cx - 6, gl.cy + 10, 13, 3); P(GM.bolt, cx - 5, gl.cy + 11); P(GM.bolt, cx + 5, gl.cy + 11); // the housing
      drawGear(cx - 1, gl.cy + 13, -st.ang * 2 + 0.3, 5); // the drive gear
      drawGear(cx, gl.cy, st.ang, 10);
      const caught = st.phase !== "turn"; // the ratchet catch: dropped into the teeth (the click)
      P(GM.ironD, cx + 12, gl.cy - 10, 3, 3); P(GM.bolt, cx + 13, gl.cy - 9);
      for (let k = 0; k < 5; k++) P(k ? GM.ironL : GM.ironD, cx + 13 - k, gl.cy - 9 + (caught ? k : k * 0.4));
      if (st.phase === "hold" && st.u < 0.3 && st.fires !== undefined) for (const [dx, dy] of [[14, -9], [15, -11], [12, -12]]) P("#eafff8", cx + dx, gl.cy + dy); // the click's spark
      if (st.phase === "turn") for (let a = 0; a < 1.6; a += 0.12) P("#cfe6e6", cx + Math.cos(st.ang - a) * 12, gl.cy + Math.sin(st.ang - a) * 12, 1, 1, 0.3 * (1 - a / 1.6)); // motion arcs
      drawEmitter(cx, gl.cy, st.ang, st.phase === "warn" || st.phase === "fire", st.phase === "fire" ? 1 : st.phase === "warn" ? st.u : 0);
    }
  }

  // ---- Its portals ----

  // rocks stacked tightly in a circle (scatter / fall: bursting apart)
  function drawRockRing(cx, cy, R, scatter = 0, fall = 0) {
    const rock = ["#7a8686", "#6a7676", "#5c6868"];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 - Math.PI / 2, s = 1 + scatter * (0.6 + hash(i, 5) * 0.8);
      const x = cx + Math.cos(a) * R * s, y = cy + Math.sin(a) * R * s + (fall * (0.5 + hash(i, 9))) ** 2 * 30;
      const w = 5 + Math.floor(hash(i, 1) * 2), h = 4 + Math.floor(hash(i, 2) * 2);
      P("#3a4444", x - w / 2 - 1, y - h / 2 - 1, w + 2, h + 2); P(rock[i % 3], x - w / 2, y - h / 2, w, h); P("#9aa6a6", x - w / 2, y - h / 2, w - 1, 1); P("#3a4444", x - w / 2 + 1, y + h / 2 - 1, w - 1, 1);
      if (hash(i, 7) > 0.6) { P("#4a5454", x - 1, y - 1); P("#4a5454", x, y); }
    }
  }
  // the portal itself (the aurora vortex): a dark well, thin teal and green streaks curling in, stars deep inside
  // each portal's colours: the ruins' own aurora, or a biome portal's tint (so you can tell where it goes):
  // [streak, streak, faint streak, inner well, middle, rim]
  const VORTEX = {
    ruins: ["#3fae6e", "#2fbfa8", "#1f6a46", "#0b1422", "#12203a", "#1a3a6a"],
    prairie: ["#b8e04a", "#f0dc60", "#6a8a2a", "#0e140a", "#1e2a12", "#4a5a1e"],
    snow: ["#e8f6ff", "#a8d8f0", "#5a8aaa", "#0b1422", "#1a2c44", "#4a6e90"],
    desert: ["#ffcc66", "#f0a040", "#8a5a20", "#140e06", "#2e1e0c", "#6a4418"],
    jungle: ["#2fbf5a", "#1a8a3a", "#0e5a24", "#020c06", "#06200e", "#0e3a1a"],
  };
  function drawVortex(cx, cy, r, t, tint = "ruins") {
    if (r < 1) return;
    const V = VORTEX[tint];
    drawGlowAt("teal", 2, cx, cy, 0.25);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = Math.sqrt(x * x + y * y) / r;
      if (d > 1) continue;
      const a = Math.atan2(y, x), arm = Math.sin(a * 4 + Math.log(d + 0.05) * 7 + t * 4);
      if (d < 0.2) { P("#060a12", cx + x, cy + y); continue; }
      if (arm > 0.72) { P(Math.floor((a + Math.PI) / (Math.PI / 2)) % 2 ? V[0] : V[1], cx + x, cy + y, 1, 1, 0.35 + 0.65 * d); continue; }
      if (arm > 0.45) { P(V[2], cx + x, cy + y, 1, 1, 0.6 * d); continue; }
      P(d < 0.5 ? V[3] : d < 0.85 ? V[4] : V[5], cx + x, cy + y);
    }
    for (let i = 0; i < 5; i++) P("#cfe6e6", cx + Math.cos(i * 2.4 + t) * 3 * hash(i, 1), cy + Math.sin(i * 2.4 + t) * 3 * hash(i, 2), 1, 1, 0.6);
  }
  function drawDormant(cx, cy, r) { // switched off: dark stone, a few dim runes
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) P((x + y) % 5 === 0 ? "#1c2a30" : "#16222a", cx + x, cy + y);
    for (const [x, y] of [[-4, -3], [3, -5], [5, 3], [-3, 5]]) P("#3fbfa8", cx + x, cy + y, 2, 1, 0.5);
  }
  function drawRibbons(fx, fy, tx, ty, time, n = 2) { // aurora ribbons reaching from (fx, fy) to (tx, ty)
    for (let k = 0; k < n; k++) for (let i = 0; i < 26; i++) {
      const u = i / 25, x = fx + (tx - fx) * u + Math.sin(u * 9 + time * 8 + k * 2) * 3, y = fy + (ty - fy) * u + Math.cos(u * 7 + k) * 3;
      P(k % 2 ? "#4af0a0" : "#4ab0f0", x, y, 2, 1, 0.9 - u * 0.3); P("#d8fff0", x, y, 1, 1, 0.5);
    }
  }
  // The ruins portal on the main course: an old overgrown arch with the button under it. The button wakes its bricks
  // up into a ring (the vortex opening); a second press (or its time running out) sends them tumbling back into the arch
  function drawRuinsGates(level, camX, time) {
    for (const g of level.ruinsGates) {
      const cx = g.x - camX;
      if (cx < -60 || cx > VIEW_W + 60) continue;
      P("#3a4444", cx - 5, g.gy - 1, 10, 3); P(g.state === "off" ? "#7a8686" : "#5a6666", cx - 4, g.gy - 1, 8, 2); P(g.state === "off" ? "#3fbfa8" : RUNE, cx - 2, g.gy - 1, 4, 1); // the button
      if (g.state === "on") drawGlowAt("aurora", 0, cx, g.gy, 0.5);
      const cy = g.gy - RUINS.ringR - 1 - RUINS.floatUp;
      if (g.state === "off") { drawBrickPortal("old", cx, g.gy, cy, 0, 0, 0, time); continue; }
      if (g.state === "broken") { const f = Math.min(1, (time - g.brokenAt) / RUINS.breakTime); drawBrickPortal("old", cx, g.gy, cy, f < 1 ? 1 : 0, f < 1 ? f : 0, f < 0.4 ? 1 - f / 0.4 : 0, time); continue; }
      const u = (time - g.burstAt) / RUINS.buildTime;
      drawBrickPortal("old", cx, g.gy, cy, Math.min(1, u), 0, u >= 1 ? Math.min(1, (u - 1) * 6) : 0, time);
      if (time - g.burstAt < 0.7) for (let k = 0; k < 4; k++) { const a = -2.4 + k * 1.3, v = (time - g.burstAt) / 0.7; drawRibbons(cx, cy, cx + Math.cos(a) * 34 * v, cy + Math.sin(a) * 22 * v, time, 1); } // the aurora bursting out
    }
    const ex = level.exitPortal; // the ruins' way out: the clean gateway, standing open
    if (ex && Math.abs(ex.x - camX - VIEW_W / 2) < VIEW_W) { drawBrickPortal("clean", ex.x - camX, ex.gy, ex.y, 1, 0, 1, time); drawGlowAt("aurora", 2, ex.x - camX, ex.y, 0.2 + 0.1 * Math.sin(time * 3)); }
  }

  // Biome portals inside the ruins: a forced one is a clean gateway on the path, an optional one (a shortcut) a small
  // floating ring of stones; either way its vortex is tinted with the biome it sends you to
  function drawBiomeGates(level, camX, time) {
    for (const bg of level.biomeGates) {
      const cx = bg.x - camX;
      if (cx < -70 || cx > VIEW_W + 70) continue;
      if (bg.forced) { drawBrickPortal("clean", cx, bg.gy, bg.gy - RUINS.gateUp, 1, 0, 1, time, bg.biome); continue; }
      const cy = bg.gy - RUINS.optUp + Math.round(Math.sin(time * 2 + bg.x) * 1.5);
      drawGlowAt("teal", 1, cx, bg.gy - 1, 0.2); // (its soft light on the ground under it)
      drawVortex(cx, cy, 8, time, bg.biome);
      drawRockRing(cx, cy, 11);
    }
  }

  // Portals that build themselves out of bricks. "old" (the main course): an overgrown old ruin, half its ring sticking
  // up like a buried arch and its other bricks fallen round it, a mossy stump by it; the bricks shiver awake, tumble up
  // and clack into a ring. "clean" (the ruins, not worn by time): a stone arch between two carved rune pillars on a
  // carved base, a glowing keystone at its top; it unrolls into the ring. Either way: k (0 resting .. 1 a ring),
  // fall (0 .. 1: back to resting), open (0 .. 1: the vortex). They never disappear.
  // the old bricks: each its own size and shade of grey, some mossy, some cracked, two with a rune
  const BRICKS = Array.from({ length: 16 }, (_, i) => ({ w: 6 + Math.floor(hash(i, 21) * 3), h: 3 + Math.floor(hash(i, 22) * 2), base: ["#8a9494", "#7e8a8a", "#949e9c", "#86908e", "#7a8484"][i % 5], moss: hash(i, 23) > 0.6, rune: i === 3 || i === 11, crack: hash(i, 24) > 0.55, late: i === 7 }));
  function drawBrick(bk, x, y, ang) {
    const ca = Math.cos(ang), sa = Math.sin(ang), hw = bk.w / 2, hh = bk.h / 2, R = Math.ceil(Math.hypot(hw, hh)) + 1;
    for (let yy = -R; yy <= R; yy++) for (let xx = -R; xx <= R; xx++) {
      const u = xx * ca + yy * sa, v = -xx * sa + yy * ca;
      if (Math.abs(u) > hw + 0.5 || Math.abs(v) > hh + 0.5) continue;
      const edge = Math.abs(u) > hw - 0.5 || Math.abs(v) > hh - 0.5;
      let c = edge ? "#3c4444" : v < -hh + 1.5 ? "#b0baba" : v > hh - 1.5 ? "#6a7474" : bk.base;
      if (!edge && bk.moss && v < -hh + 1.5 && Math.abs(u) < hw - 1) c = Math.round(u) % 2 ? "#5a9a44" : "#4a8a3a";
      if (!edge && bk.rune && Math.abs(u) < 1.2 && Math.abs(v) < 0.8) c = RUNE;
      if (!edge && bk.crack && Math.round(u) === Math.round(hw / 2) && v > -0.5) c = "#4c5656";
      P(c, x + xx, y + yy);
    }
  }
  function brickRest(i, cx, R, gy) {
    const bk = BRICKS[i];
    if (i >= 13 || i <= 3) { const a = (i / 16) * Math.PI * 2 - Math.PI / 2; return { x: cx + Math.cos(a) * R, y: gy + 2 + Math.sin(a) * R, ang: a + Math.PI / 2 + (hash(i, 40) - 0.5) * 0.12 }; }
    const [dx, ang, where] = { 12: [-21, 1.3, "g"], 4: [20, 0.08, "g"], 6: [28, 0.04, "s"], 7: [34, -1.25, "g"], 5: [-28, 0.1, "g"], 8: [-10, 0, "p"], 9: [0, 0.12, "p"], 10: [10, -0.05, "p"], 11: [-35, 0.05, "s"] }[i];
    const half = Math.abs(Math.sin(ang)) > 0.7 ? bk.w / 2 : bk.h / 2;
    return { x: cx + dx, y: where === "p" ? gy + bk.h / 2 - 2 : gy - half + (where === "s" ? 1 : 0), ang };
  }
  function drawCleanBrick(x, y, ang, rune, lit) {
    const ca = Math.cos(ang), sa = Math.sin(ang), hw = 3, hh = 2;
    for (let yy = -4; yy <= 4; yy++) for (let xx = -4; xx <= 4; xx++) {
      const u = xx * ca + yy * sa, v = -xx * sa + yy * ca;
      if (Math.abs(u) > hw + 0.5 || Math.abs(v) > hh + 0.5) continue;
      const edge = Math.abs(u) > hw - 0.5 || Math.abs(v) > hh - 0.5;
      P(edge ? "#344040" : rune && Math.abs(u) < 1.2 && Math.abs(v) < 0.8 ? (lit ? "#eafff8" : RUNE) : v < -hh + 1.5 ? "#c8d2d2" : v > hh - 1.5 ? "#7e8a8a" : "#a2aeae", x + xx, y + yy);
    }
    if (rune) drawGlowAt("aurora", 0, x, y, lit ? 0.45 : 0.2);
  }
  function drawGateway(cx, gy, cy) { // the clean gateway's base, pillars and the arms that hold its ring
    P("#2a3234", cx - 31, gy - 6, 62, 6); P("#7a8686", cx - 30, gy - 6, 60, 5); P("#a8b4b4", cx - 30, gy - 6, 60, 1); P("#56626a", cx - 30, gy - 2, 60, 1);
    P("#2a3234", cx - 27, gy - 9, 54, 3); P("#8a9696", cx - 26, gy - 9, 52, 2); P("#b8c4c4", cx - 26, gy - 9, 52, 1);
    for (let x = cx - 26; x < cx + 26; x += 4) P(RUNE, x, gy - 4, 2, 1, 0.8);
    for (const x of [cx - 30, cx + 22]) {
      const top = gy - 58, w = 8;
      P("#2a3234", x - 1, top, w + 2, gy - 9 - top); P("#7a8686", x, top, w, gy - 9 - top); P("#9aa6a6", x, top, 1, gy - 9 - top); P("#56626a", x + w - 1, top, 1, gy - 9 - top);
      P("#9aa6a6", x - 2, top - 3, w + 4, 3); P("#3c4848", x - 2, top - 1, w + 4, 1);
      for (let y = top + 6; y < gy - 17; y += 11) { P(RUNE, x + 2, y, 4, 1); P(RUNE, x + 3, y + 1, 1, 3); P(RUNE, x + 5, y + 2, 1, 2); drawGlowAt("aurora", 0, x + 4, y + 2, 0.3); }
    }
    for (const sd of [-1, 1]) { const x0 = sd < 0 ? cx - 22 : cx + 18; P("#2a3234", x0, cy - 3, 4, 6); P("#8a9696", x0, cy - 2, 4, 4); P("#b8c4c4", x0, cy - 2, 4, 1); P(RUNE, sd < 0 ? x0 + 3 : x0, cy); }
  }
  function drawBrickPortal(style, cx, gy, cy, k, fall, open, time, tint = "ruins") {
    if (cx < -70 || cx > VIEW_W + 70) return;
    const clean = style === "clean", R = clean ? 15 : 16;
    if (clean) drawGateway(cx, gy, cy);
    else { // the mossy old stump beside it
      const x = cx - 34; P("#6a7474", x, gy - 14, 8, 14); P("#808a8a", x, gy - 14, 8, 1); P("#4c5656", x + 7, gy - 13, 1, 13);
      for (const [dx, dy] of [[1, -13], [2, -14], [5, -13], [6, -14]]) P("#5a9a44", x + dx, gy + dy); P(RUNE, x + 2, gy - 6, 3, 1, 0.35);
    }
    if (open > 0) drawVortex(cx, cy, Math.round((R - 3) * open), time, tint);
    const locked = k >= 1 && !fall;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2, ring = [cx + Math.cos(a) * R, cy + Math.sin(a) * R];
      let rest;
      if (clean) { const ra = Math.PI + ((i + 0.5) / 16) * Math.PI; rest = { x: cx + Math.cos(ra) * 19, y: cy + Math.sin(ra) * 19, ang: ra, key: i === 7 || i === 8 }; }
      else rest = brickRest(i, cx, R, gy);
      const bk = BRICKS[i];
      let kk = Math.max(0, Math.min(1, (k - hash(i, 27) * 0.12 - (!clean && bk.late ? 0.18 : 0)) / (clean ? 0.85 : 0.7)));
      if (fall) kk = 1 - Math.min(1, fall * (0.8 + hash(i, 28) * 0.6));
      let x, y, ang;
      if (kk < 0.1) { const s = kk / 0.1; x = rest.x + (Math.sin(time * 60 + i) > 0 ? 0.4 : -0.4) * s; y = rest.y - (i % 2) * s; ang = rest.ang; }
      else {
        const s = (kk - 0.1) / 0.9, e = 1 - (1 - s) ** 2;
        if (clean) { // unrolling along the curve into the ring
          const ra = Math.atan2(rest.y - cy, rest.x - cx), rr = Math.hypot(rest.x - cx, rest.y - cy); let ta = a;
          while (ta - ra > Math.PI) ta -= Math.PI * 2; while (ra - ta > Math.PI) ta += Math.PI * 2;
          const an = ra + (ta - ra) * e, rad = rr + (R - rr) * e; x = cx + Math.cos(an) * rad; y = cy + Math.sin(an) * rad - Math.sin(s * Math.PI) * 2;
        } else { const arc = Math.sin(s * Math.PI) * (14 + hash(i, 29) * 10); x = rest.x + (ring[0] - rest.x) * e; y = rest.y + (ring[1] - rest.y) * e - arc; }
        ang = rest.ang + (a + Math.PI / 2 - rest.ang) * e + (1 - e) * (hash(i, 30) > 0.5 ? 1 : -1) * s * (clean ? 3 : 6);
        if (s > 0.97 && s < 1 && !fall) { P("#ffffff", x - 3, y - 3); P(RUNE, x, y - 4); }
      }
      if (clean) drawCleanBrick(x, y, ang, i % 2 === 0 || (rest.key && kk < 0.1), locked || (rest.key && kk < 0.1));
      else drawBrick(bk, x, y, ang);
    }
    if (clean && locked) for (let i = 0; i < 16; i++) { const a = ((i + 0.5) / 16) * Math.PI * 2 - Math.PI / 2; P(RUNE, cx + Math.cos(a) * R, cy + Math.sin(a) * R, 1, 1, 0.8); } // its joints lit
    if (clean && k <= 0 && !fall) { drawGlowAt("aurora", 1, cx, cy - 19, 0.35); for (let i = 0; i < 15; i++) { const a = Math.PI + ((i + 1) / 16) * Math.PI; P(RUNE, cx + Math.cos(a) * 19, cy + Math.sin(a) * 19, 1, 1, 0.5); } } // the arch at rest
    if (!clean && k <= 0.05 && !fall) { // the old one lying there, overgrown
      for (let i = -36; i <= 36; i += 2) { const h = 1 + Math.floor(hash(i, 50) * 3); if (hash(i, 51) > 0.35) P(hash(i, 52) > 0.5 ? "#5aa83a" : "#7ac85a", cx + i, gy - h, 1, h); }
      for (let a = -Math.PI * 0.85; a < -Math.PI * 0.25; a += 0.06) { const vy = gy + 2 + Math.sin(a) * (R + 3) + 1; if (vy < gy) P("#3f8a3a", cx + Math.cos(a) * (R + 3), vy); } // a vine over it
      for (const [dx, c] of [[-26, "#f07ab0"], [-8, "#ffe070"], [12, "#f07ab0"], [30, "#ffffff"]]) { P("#4a8a3a", cx + dx, gy - 2, 1, 2); P(c, cx + dx, gy - 3); }
    }
  }
  function drawBuiltPortal(bp, camX, time) {
    const T = RUINS, u = bp.t;
    const k = bp.state === "rest" ? 0 : bp.state === "build" ? Math.max(0, Math.min(1, (u - 0.25) / (T.buildTime - 0.25))) : 1;
    const fall = bp.state === "close" ? Math.min(1, u / T.breakTime) : 0;
    const open = bp.state === "open" ? Math.min(1, u / 0.15) : bp.state === "close" ? Math.max(0, 1 - u / 0.3) : 0;
    drawBrickPortal(bp.style, bp.x - camX, bp.gy, bp.cy, k, fall, open, time);
  }

  // ---- Falling stones (the last seconds), the aurora's preservation ----

  function drawStones(level, camX) {
    for (const st of level.stones) {
      const x = st.x - camX, u = Math.min(1, st.t / RUINS.stoneWarn);
      P("#0a1012", x - st.w * (0.3 + 0.7 * u) / 2, st.gy - 1, Math.round(st.w * (0.3 + 0.7 * u)), 2, 0.5); // its shadow, growing
      if (st.t < RUINS.stoneWarn) continue;
      const y = Math.min(1, (st.t - RUINS.stoneWarn) / RUINS.stoneFall) * (st.gy - 6);
      P("#3a4444", x - st.w / 2 - 1, y - 7, st.w + 2, 7); P("#6a7676", x - st.w / 2, y - 6, st.w, 5); P("#8a9696", x - st.w / 2, y - 6, st.w - 1, 1);
    }
  }
  // The aurora's preservation: three little light spirits (green, teal, blue) with long shimmering tails, weaving round
  // you, in front and behind (back: just the parts behind you, drawn before the runner). When they take a hit they
  // burst out in rings of aurora light; they fade back in as they return.
  function drawAuroraLights(p, camX, time, ghost, back = false) {
    if (!p.aurora || p.dead || p.caught || p.trip) return;
    const cx = p.x + HITBOX_W / 2 - camX, cy = p.y + HITBOX_H / 2, base = ghost ? 0.35 : 1;
    if (!back && p.aurora.burst > 0) { // the block: rings of aurora light bursting out
      const u = 1 - p.aurora.burst / 0.5;
      for (let a = 0; a < Math.PI * 2; a += 0.08) { const rr = 4 + u * 18, k = Math.floor(a * 4) % 3; P(["#4af0a0", RUNE, "#4ab0f0"][k], cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.8, 2, 1, base * (1 - u)); }
      drawGlowAt("aurora", 2, cx, cy, base * (1 - u));
    }
    const fadeIn = p.aurora.back <= 0 ? 1 : p.aurora.back < 0.5 ? 1 - p.aurora.back / 0.5 : 0;
    if (fadeIn <= 0) return;
    const alpha = base * fadeIn;
    for (let k = 0; k < 3; k++) {
      const col = ["#4af0a0", RUNE, "#4ab0f0"][k];
      for (let j = 14; j >= 0; j--) {
        const a = time * 2.6 + k * 2.09 - j * 0.11, z = Math.sin(a);
        if ((z < 0) !== back) continue;
        const x = cx + Math.cos(a) * 10, y = cy + Math.sin(a * 2 + k) * 3 + Math.sin(a) * 3 + Math.sin(time * 8 + j) * 0.6;
        P(col, x, y, 1, 1, alpha * (1 - j / 15) * (z < 0 ? 0.5 : 1));
        if (j === 0) { P("#ffffff", x, y, 1, 1, alpha); drawGlowAt("aurora", 0, x, y, 0.5 * alpha); if (hash(Math.floor(time * 12), k) > 0.7) P("#ffffff", x - Math.cos(a) * 2, y + 2, 1, 1, 0.7 * alpha); }
      }
    }
  }
  function drawTripRibbons(p, camX, time) { // the aurora wrapped round someone being taken across
    const tr = p.trip;
    if (!tr || tr.stage !== "pull") return;
    const cx = p.x + HITBOX_W / 2 - camX, cy = p.y + HITBOX_H / 2;
    if (tr.portal) drawRibbons(tr.portal.x - camX, tr.portal.y !== undefined ? tr.portal.y : tr.portal.gy - RUINS.ringR - 1 - RUINS.floatUp, cx, cy, time, 2);
    else drawRibbons(cx, -10, cx, cy, time, 2);
    for (let k = 0; k < 8; k++) { const a = time * 9 + k * 0.8; P(k % 2 ? "#4af0a0" : "#4ab0f0", cx + Math.cos(a) * 6, cy + Math.sin(a) * 7, 2, 1, 0.9); }
  }

  // The ruins' platforms: stone slabs with glowing teal runes (the moving one floats on a glow; the crumbling one is cracked)
  // (v8.5: they're all electric, design E2: a carved rune post at each end. v8.6, the lightning chosen L1: while it's live, a
  // jagged bolt from post tip to post tip, re-striking many times a second, a white-hot core in a blue edge, little forks
  // flicking off it, the post tips white-hot and the slab's top lit blue; about to go live, sparks spit off the post tips;
  // about to go safe, the bolt sputters out)
  function drawRuinsPlatform(kind, x, y, w, time, el) {
    if (kind === "move") drawGlowAt("teal", 1, x + w / 2, y + 5, 0.4 + 0.15 * Math.sin(time * 2));
    const f = Math.floor(time * 24), on = el && el.live && !(el.warn && hash(f, 2) < 0.35); // (sputtering out: off some frames)
    P("#5a6668", x, y, w, 4); P("#7a8688", x, y, w, 1); P("#3f4a4c", x, y + 3, w, 1);
    if (on) P("#9adcff", x + 2, y, w - 4, 1, 0.5 + 0.3 * hash(f, 9)); // (its top lit by the bolt)
    for (let i = 2; i < w - 2; i += 6) P(RUNE, x + i, y + 1, 3, 1, kind === "fall" || el ? 0.6 : 1);
    if (kind === "fall") for (let k = 4; k < w - 2; k += 9) { P("#2f3939", x + k, y, 1, 2); P("#2f3939", x + k + 1, y + 2, 1, 2); }
    if (!el) return;
    const lit = el.live || el.warn, a = x + 1.5, b = x + w - 1.5, yy = y - 4;
    for (const px of [x, x + w - 3]) { // the posts
      P("#1c2426", px - 1, y - 6, 5, 6); P("#2a3436", px, y - 5, 3, 5); P("#7a8688", px, y - 5, 3, 1);
      P(lit ? "#8ae8ff" : "#2a5a66", px + 1, y - 4, 1, 2);
      if (lit) drawGlowAt("blue", 0, px + 1.5, y - 4, 0.6);
    }
    if (!el.live) { // about to go live: sparks spitting off the post tips
      if (el.warn) for (const px of [a, b]) for (let k = 0; k < 2; k++) if (hash(px + k, f) < 0.7) P("#c8f0ff", px + (hash(k, f) - 0.5) * 4, yy - hash(f, k + px) * 4);
      return;
    }
    if (!on) return;
    drawGlowAt("blue", 1, (a + b) / 2, yy, 0.45 + 0.2 * hash(f, 1));
    // the bolt: kinks re-rolled every frame, a blue edge 2 wide, a white core
    const n = Math.max(3, Math.round(w / 6)), pts = [[a, yy]];
    for (let i = 1; i < n; i++) pts.push([a + (b - a) * i / n + (hash(i, f) - 0.5) * 2, yy + (hash(f, i * 3) - 0.5) * 6]);
    pts.push([b, yy]);
    boltLine(pts, "#3a8aff", 0.9, 2); boltLine(pts, "#e8f8ff", 1, 1);
    for (let k = 0; k < 2; k++) { // two little forks
      const s0 = pts[1 + Math.floor(hash(k, f) * (pts.length - 2))], d = hash(f, k) < 0.5 ? -1 : 1;
      boltLine([s0, [s0[0] + 2 + hash(k, f + 3) * 3, s0[1] + d * (2 + hash(f + 1, k) * 2)], [s0[0] + 4, s0[1] + d * 4]], "#8ad8ff", 0.8, 1);
    }
    for (const px of [a, b]) { drawGlowAt("white", 0, px, yy, 0.7); P("#ffffff", px - 1, yy - 1, 2, 2); } // (the post tips, white-hot)
  }

  // A line of pixels through a list of points (the slabs' lightning bolts)
  function boltLine(pts, col, alpha, thick) {
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, ay] = pts[s], [bx, by] = pts[s + 1], n = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
      for (let i = 0; i <= n; i++) P(col, ax + (bx - ax) * i / n, ay + (by - ay) * i / n, thick, thick, alpha);
    }
  }

  // ---- The giant sleep mushroom (the way into the forest) ----

  function drawSleepShrooms(level, camX, time) {
    const S = SLEEP_SHROOM, img = sprites.sleepShroom;
    for (const g of level.sleepShrooms) {
      const x = Math.round(g.x - camX - img.width / 2);
      if (x > VIEW_W || x + img.width < 0) continue;
      // its cap glows softly as it's about to let its spores fall, and while they do
      const ph = level.sleepPhase(g, time), glow = ph.puffing ? 0.5 : ph.warn ? 0.5 * (ph.t - (ph.on + S.rest - S.warn)) / S.warn : 0;
      if (glow > 0) drawGlowAt("thorn", 2, g.x + S.lean - camX, g.gy - S.stem - 6, glow);
      b.drawImage(img, x, g.gy - img.height);
    }
  }

  // Its sleep spores: a slow, light rain, floating down and drifting off to one side
  function drawSleepClouds(level, camX, time) {
    for (const g of level.sleepShrooms) {
      if (Math.abs(g.x - camX - VIEW_W / 2) > VIEW_W / 2 + 60) continue;
      for (const sp of level.sleepSpores(g, time)) {
        const x = Math.round(sp.x - camX), y = Math.round(sp.y);
        drawGlowAt("thorn", 0, x, y, 0.6 * (1 - sp.f * 0.4));
        b.globalAlpha = 1 - sp.f * 0.3;
        b.fillStyle = "#d9a3ff";
        b.fillRect(x, y, 2, 2);
        b.fillStyle = "#ffffff";
        b.fillRect(x, y, 1, 1);
        b.globalAlpha = 1;
      }
    }
  }

  // Falling asleep / waking up: your screen goes dark (Zs rising while you fall asleep), then clears.
  // On the way out of the forest, fireflies swarm round you first, until they're all that's left.
  function drawDream(p, camX, time) {
    const d = p.dream;
    if (!d) return;
    const cx = p.x + HITBOX_W / 2 - camX, cy = p.y + HITBOX_H / 2;
    if (d.kind === "fireflies" && !d.moved) {
      const u = Math.min(1, d.t / SLEEP_SHROOM.fireflies);
      // the forest's own fireflies leave the background and fly in to join the swarm
      if (fireflyPull) for (let k = 0; k < BACK_FIREFLIES; k++) {
        const e = fireflyPullOf(k);
        if (e <= 0) continue;
        const from = backFirefly(k, camX, time), a = k * 2.399 + time * 3, r = 14 - 8 * u;
        drawFirefly(from.x + (cx + Math.cos(a) * r - from.x) * e, from.y + (cy + Math.sin(a) * r * 0.85 - from.y) * e, 0.6 + 0.4 * e);
      }
      if (u > 0.4) drawGlowAt("firefly", 2, cx, cy, (u - 0.4) * 1.4); // (all glowing together into one ball of light)
      for (let k = 0; k < 40; k++) {
        const a = k * 2.399 + time * (2 + (k % 3)), r = (24 - 17 * u) * (0.45 + 0.55 * ((k * 0.618) % 1)) + (k % 5 === 0 ? 3 * (1 - u) : 0);
        const fx = cx + Math.cos(a) * r, fy = cy + Math.sin(a) * r * 0.85 - (1 - u) * 4 * Math.sin(k);
        const on = Math.sin(time * 6 + k * 1.3) > -0.4 || u > 0.6; // (blinking, then all glowing together)
        if (!on) continue;
        drawGlowAt("firefly", u > 0.5 ? 1 : 0, fx, fy, 0.7 + 0.3 * u);
        b.fillStyle = "#ffffe0";
        b.fillRect(Math.round(fx), Math.round(fy), 1, 1);
      }
    }
    const dark = Game.dreamDark(p);
    if (dark > 0) {
      b.fillStyle = `rgba(14, 6, 26, ${dark})`;
      b.fillRect(0, 0, VIEW_W, VIEW_H);
      if (d.kind === "sleep" && !d.moved) { // Zzz
        b.fillStyle = "#e0b0ff";
        for (let k = 0; k < 3; k++) {
          const u = (d.t * 1.2 + k / 3) % 1, w = 5 + 2 * k, zx = Math.round(cx + 6 + k * 9 + Math.sin(u * 5) * 2), zy = Math.round(cy - 12 - k * 11 - u * 10);
          b.globalAlpha = Math.min(1, dark * 1.5) * (1 - u * 0.6);
          b.fillRect(zx, zy, w, 1); // a Z: top, the diagonal, bottom
          for (let j = 1; j < w - 1; j++) b.fillRect(zx + w - 1 - j, zy + j, 1, 1);
          b.fillRect(zx, zy + w - 1, w, 1);
        }
        b.globalAlpha = 1;
      }
    }
  }

  // ---- The forest's spore mushrooms ----

  function drawSporeShrooms(level, camX, time) {
    for (const m of level.sporeShrooms) {
      const img = sprites.sporeShrooms[m.kind][m.lean > 0 ? 1 : 0], x = Math.round(m.x - camX - img.width / 2);
      if (x > VIEW_W || x + img.width < 0) continue;
      if (growingFrom(m, time, x, img.width, () => b.drawImage(img, 0, 0), img.height)) continue;
      b.drawImage(img, x, m.gy - img.height);
    }
  }

  // A mushroom grown from one of Leave's seeds, still coming up out of the ground: drawn (by draw, at 0, 0) rising up
  // out of it (true), or false once it's grown
  function growingFrom(m, time, x, w, draw, h) {
    if (m.born === undefined || time >= m.born + LEAVE.growUp) return false;
    const k = Math.max(0, (time - m.born) / LEAVE.growUp), up = Math.round(h * (1 - (1 - k) * (1 - k)));
    b.save();
    b.beginPath();
    b.rect(x - 2, 0, w + 4, m.gy);
    b.clip();
    b.translate(x, m.gy - up);
    draw();
    b.restore();
    for (let i = 0; i < 3; i++) P(i % 2 ? "#5a3a7e" : "#a24cf0", x + w / 2 - 4 + i * 4, m.gy - 1 - Math.abs(Math.sin(time * 20 + i)) * 2); // (earth pushed up round it)
    return true;
  }

  // Its spores drifting down, glowing, fading a little as they fall
  function drawSpores(level, camX, time) {
    for (const m of level.sporeShrooms) {
      if (Math.abs(m.x - camX - VIEW_W / 2) > VIEW_W / 2 + 30) continue;
      const color = SPORE_COLORS[m.kind].spore, glow = { red: "thorn", blue: "cyan", green: "lime", pink: "pink" }[m.kind];
      for (const sp of level.sporesOf(m, time)) {
        const x = Math.round(sp.x - camX), y = Math.round(sp.y);
        drawGlowAt(glow, 0, x, y, 0.7 * (1 - sp.f * 0.5));
        b.globalAlpha = 1 - sp.f * 0.4;
        b.fillStyle = color;
        b.fillRect(x, y, 2, 2);
        b.fillStyle = "#ffffff";
        b.fillRect(x, y, 1, 1);
        b.globalAlpha = 1;
      }
    }
  }

  // While a spore's working on you: a few motes of its color circling you (and a glow while floating)
  function drawSporeAura(p, camX, time, ghost) {
    const on = Object.keys(p.spores).filter((k) => p.spores[k] > 0);
    if (!on.length) return;
    const cx = p.x + HITBOX_W / 2 - camX, cy = p.y + HITBOX_H / 2;
    if (ghost) b.globalAlpha = 0.35;
    if (p.spores.pink > 0) drawGlowAt("pink", 2, cx, cy, 0.5);
    on.forEach((k, i) => {
      b.fillStyle = SPORE_COLORS[k].spore;
      for (let n = 0; n < 2; n++) {
        const a = time * 4 + (n * Math.PI) + i * 2.1;
        b.fillRect(Math.round(cx + Math.cos(a) * 6), Math.round(cy + Math.sin(a) * 7), 1, 1);
      }
    });
    b.globalAlpha = 1;
  }

  const BACK_FIREFLIES = 16;
  let fireflyPull = null; // (on your way out of the forest: where the swarm is, and how far along: the background's fireflies join it)

  // Where one of the forest's background fireflies is (on the screen), and how much it's glowing (-1..1)
  function backFirefly(k, camX, time) {
    return {
      x: ((hash(k, 41) * VIEW_W * 2 - camX * 0.5 + Math.sin(time * 0.6 + k * 1.3) * 12) % VIEW_W + VIEW_W) % VIEW_W,
      y: 14 + hash(k, 42) * 72 + Math.sin(time * 0.9 + k * 2.1) * 6,
      on: Math.sin(time * 2.2 + k * 1.7),
    };
  }

  // How far a background firefly has flown towards the swarm (0..1): each sets off at its own moment
  function fireflyPullOf(k) {
    const s = clamp(fireflyPull.u * 1.7 - hash(k, 43) * 0.7, 0, 1);
    return s * s * (3 - 2 * s);
  }

  function drawFirefly(x, y, bright) {
    drawGlowAt("firefly", 1, x, y, bright);
    b.globalAlpha = bright * 0.8;
    b.fillStyle = "#f4ff6a";
    b.fillRect(Math.round(x) - 1, Math.round(y), 3, 1);
    b.fillRect(Math.round(x), Math.round(y) - 1, 1, 3);
    b.globalAlpha = 1;
    b.fillStyle = "#ffffe0";
    b.fillRect(Math.round(x), Math.round(y), 1, 1);
  }

  // Glowing grass tufts and tiny glowing mushrooms along the forest floor
  function drawForestDecoration(c, sx, sy, time) {
    const n = hash(c, 99);
    if (n < 0.22) {
      const fx = sx + 1 + Math.floor(hash(c, 5) * 4);
      b.fillStyle = "#c070ff";
      b.fillRect(fx, sy - 2, 1, 2);
      b.fillRect(fx + 2, sy - 3, 1, 3);
      b.fillStyle = "#ff9af0";
      b.fillRect(fx + 2, sy - 3, 1, 1);
    } else if (n < 0.3) {
      const fx = sx + 1 + Math.floor(hash(c, 3) * 3);
      const cap = ["#ff6ad5", "#6af0ff", "#b8ff6a"][Math.floor(hash(c, 4) * 3)];
      drawGlowAt(GLOW_OF[cap], 1, fx + 2, sy - 3, 0.6 + 0.3 * Math.sin(time * 1.6 + c));
      b.fillStyle = "#f0e0ff";
      b.fillRect(fx + 1, sy - 2, 2, 2);
      b.fillStyle = cap;
      b.fillRect(fx, sy - 4, 4, 2);
      b.fillStyle = "#ffffff";
      b.fillRect(fx + 1, sy - 4, 1, 1);
    }
  }

  // ---- Desert biome ----

  function drawDesertBackground(camX, time) {
    b.fillStyle = "#ffd9a0";
    b.fillRect(0, 0, VIEW_W, VIEW_H);
    b.fillStyle = "#ffc27a";
    b.fillRect(0, 0, VIEW_W, 70);
    b.fillStyle = "#f7a35c";
    b.fillRect(0, 0, VIEW_W, 30);
    b.fillStyle = "#fff3c4";
    b.fillRect(330, 12, 14, 14); // the sun
    b.fillStyle = "#ffffff";
    b.fillRect(333, 15, 8, 8);

    // Red rock mesas, far away
    const far = camX * 0.2;
    const first = Math.floor(far / 140) - 1;
    for (let k = first; k < first + VIEW_W / 140 + 3; k++) {
      if (hash(k, 51) < 0.25) continue;
      const w = 40 + Math.floor(hash(k, 52) * 60);
      const h = 16 + Math.floor(hash(k, 53) * 16);
      const x = Math.round(k * 140 + hash(k, 54) * 40 - far);
      b.fillStyle = "#d98e5e";
      b.fillRect(x, 78 - h, w, h + 50);
      b.fillStyle = "#e8a575";
      b.fillRect(x, 78 - h, w, 2);
      b.fillStyle = "#c27a4e";
      b.fillRect(x, 78 - h + 6, w, 2);
    }
    // Near sand dunes
    const near = camX * 0.45;
    b.fillStyle = "#e9b878";
    for (let x = 0; x < VIEW_W; x += 2) {
      const wx = x + near;
      const h = 86 - 8 * (Math.sin(wx * 0.025) * 0.6 + Math.sin(wx * 0.061 + 2) * 0.4);
      b.fillRect(x, Math.round(h), 2, VIEW_H);
    }
    // Heat shimmering in the air (faint)
    const fade = b.globalAlpha;
    b.globalAlpha = fade * 0.3;
    b.fillStyle = "#ffffff";
    for (let k = 0; k < 7; k++) {
      const x = ((k * 61 - camX * 0.3 + Math.sin(time * 2 + k) * 4) % VIEW_W + VIEW_W) % VIEW_W;
      b.fillRect(Math.round(x), 56 + (k % 3) * 7 + Math.round(Math.sin(time * 3 + k) * 1.5), 10, 1);
    }
    b.globalAlpha = fade;
  }

  // Quicksand surfaces, swirling (drawn over anyone stuck in it)
  function drawQuicksand(level, camX, time) {
    const firstCol = Math.floor(camX / TILE);
    const frame = Math.floor(time * 4) % 4;
    for (let c = firstCol; c <= firstCol + VIEW_W / TILE + 1; c++) {
      if (!level.isQuick(c)) continue;
      const top = level.groundTop(c * TILE);
      if (top === null) continue;
      const sx = c * TILE - camX;
      b.drawImage(sprites.quicksand[frame][c % 4], sx, top);
      b.drawImage(sprites.quicksand[(frame + 2) % 4][(c + 1) % 4], sx, top + TILE);
    }
  }

  function drawTumbleweeds(player, camX) {
    const r = DESERT.tumbleR;
    for (const tw of player.tumbleweeds) {
      const sx = tw.x - camX;
      if (sx < -12 || sx > VIEW_W + 12) continue;
      if (tw.broke) {
        b.fillStyle = "#a3743f";
        const t = tw.brokeT;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          b.globalAlpha = Math.max(0, 1 - t / 0.35);
          b.fillRect(Math.round(sx + Math.cos(a) * (r + t * 30)), Math.round(tw.y + Math.sin(a) * (r + t * 30)), 2, 1);
        }
        b.globalAlpha = 1;
        continue;
      }
      drawRotated(sprites.tumbleweed, Math.round(sx), Math.round(tw.y), tw.spin, r + 0.5, r + 0.5);
      // a little dust puff each time it lands
      if (tw.base - tw.y < 1.5) {
        b.fillStyle = "#e3b673";
        b.fillRect(Math.round(sx) + r - 1, Math.round(tw.base + r), 3, 1);
      }
    }
  }

  function drawSnowBackground(camX) {
    b.fillStyle = "#dfe7ef";
    b.fillRect(0, 0, VIEW_W, VIEW_H);
    b.fillStyle = "#cbd7e4";
    b.fillRect(0, 0, VIEW_W, 70);
    b.fillStyle = "#b4c3d6";
    b.fillRect(0, 0, VIEW_W, 30);

    // Far mountains with snowy tops (move slowly)
    const far = camX * 0.2;
    for (let x = 0; x < VIEW_W; x++) {
      const wx = x + far;
      const tri = 1 - Math.abs((((wx + 40) % 110) + 110) % 110 / 55 - 1);
      const tri2 = 1 - Math.abs((((wx + 95) % 70) + 70) % 70 / 35 - 1);
      const h = Math.round(78 - Math.max(30 * tri, 20 * tri2));
      b.fillStyle = "#a8b9d2";
      b.fillRect(x, h, 1, VIEW_H - h);
      const cap = Math.round(Math.max(0, 64 - h) * 0.7);
      if (cap > 0) {
        b.fillStyle = "#f4f8fc";
        b.fillRect(x, h, 1, cap);
      }
    }

    // Near snowy hills with pine trees
    const near = camX * 0.45;
    b.fillStyle = "#e9f1f8";
    for (let x = 0; x < VIEW_W; x += 2) {
      const wx = x + near;
      const h = 84 - 7 * (Math.sin(wx * 0.03) * 0.6 + Math.sin(wx * 0.069 + 1) * 0.4);
      b.fillRect(x, Math.round(h), 2, VIEW_H);
    }
    const first = Math.floor(near / 32) - 1;
    for (let k = first; k < first + VIEW_W / 32 + 3; k++) {
      if (hash(k, 41) < 0.35) continue;
      const tree = sprites.pines[Math.floor(hash(k, 42) * sprites.pines.length)];
      const wx = k * 32 + Math.floor(hash(k, 43) * 20);
      const hill = 84 - 7 * (Math.sin(wx * 0.03) * 0.6 + Math.sin(wx * 0.069 + 1) * 0.4);
      b.drawImage(tree, Math.round(wx - near), Math.round(hill - tree.height + 3));
    }
  }

  // A bear galloping (facing the way it runs), or rearing up to swipe
  function drawBear(bear, camX, time) {
    const frames = sprites.bears[bear.kind];
    const nose = Math.round(bear.x - camX);
    if (nose < -BEAR_W - 4 || nose > VIEW_W + BEAR_W) return;
    const frame = bear.state === "swipe" ? frames[3] : frames[Math.floor(bear.anim / 9) % 3];
    const y = Math.round(bear.y - (BEAR_H - 1) - bear.lift);
    if (bear.state === "leave" || (bear.state === "regroup" && bear.facing < 0)) {
      b.save();
      b.translate(nose + 1, y);
      b.scale(-1, 1); // heading back to the left (flipped in place, so it doesn't jump when it turns)
      b.drawImage(frame, 0, 0);
      b.restore();
    } else {
      b.drawImage(frame, nose - (BEAR_W - 1), y);
    }
    if (bear.state === "swipe" && bear.kind !== "black") {
      // claw marks slashing through the air
      b.fillStyle = "#ffffff";
      const t = Math.min(1, bear.t / 0.15);
      for (let k = 0; k < 3; k++) {
        for (let i = 0; i < 8 * t; i++) b.fillRect(nose - 4 + i, y + 2 + k * 3 + Math.round(i * 0.6), 1, 1);
      }
    }
  }

  // The rescue drone: propellers spinning, red light while it's carrying someone
  function drawDrone(d, camX, time) {
    const x = Math.round(d.x - camX) - 8;
    if (x < -20 || x > VIEW_W + 4) return;
    const f = d.mode === "carry" ? sprites.drone.grab : Math.floor(time * 20) % 2 ? sprites.drone.a : sprites.drone.b;
    b.drawImage(f, x, Math.round(d.y) - 7);
  }

  // A vulture: flapping while it circles or carries you, wings tucked as it dives, spread as it skims
  function drawVulture(v, camX, time) {
    if (v.state === "wait") return;
    const x = Math.round(v.x - camX);
    if (x < -24 || x > VIEW_W + 24) return;
    const frames = sprites.vultures[v.kind];
    const flap = ["up", "glide", "down", "glide"][Math.floor(time * 10) % 4];
    const img = v.state === "diving" ? frames.dive : v.state === "skim" ? frames.glide : v.state === "circle" ? (Math.floor(time * 3) % 3 ? frames.glide : frames[flap]) : frames[flap];
    const y = Math.round(v.y) - 5;
    if (v.facing < 0) {
      b.save();
      b.translate(x + 10, y);
      b.scale(-1, 1);
      b.drawImage(img, 0, 0);
      b.restore();
    } else {
      b.drawImage(img, x - 10, y);
    }
  }

  // Its shadow on the ground while it dives and skims, to help you time your jump
  function drawVultureShadow(v, level, camX) {
    if (v.state !== "diving" && v.state !== "skim") return;
    const g = level.groundTop(v.x);
    if (g === null) return;
    const x = Math.round(v.x - camX);
    const size = Math.max(2, 8 - Math.round((g - v.y) / 10));
    b.fillStyle = "rgba(60, 30, 10, 0.35)";
    b.fillRect(x - size, g - 1, size * 2, 1);
  }

  // Honey dripping off a player who got caught by a black bear
  function drawHoney(p, camX, time) {
    const x = Math.round(p.x - camX);
    const y = Math.round(p.y);
    b.fillStyle = "#ffb627";
    b.fillRect(x - 1, y - 1, 3, 2);
    b.fillRect(x + 3, y + 3, 3, 2);
    b.fillRect(x, y + 7, 2, 2);
    b.fillStyle = "#e08a00";
    for (let k = 0; k < 3; k++) {
      const drop = ((time * 18 + k * 5) % 10);
      b.fillRect(x + 1 + k * 2, y + 4 + Math.round(drop), 1, 2);
    }
  }

  // Snowflakes drifting down and sideways, in front of everything
  function drawSnowfall(camX, time, amount) {
    b.fillStyle = "#ffffff";
    for (let k = 0; k < 60; k++) {
      const speed = 10 + hash(k, 11) * 14;
      const y = (hash(k, 12) * VIEW_H + time * speed) % VIEW_H;
      const x = ((hash(k, 13) * VIEW_W * 1.5 - camX * (0.6 + hash(k, 14) * 0.5) + Math.sin(time * 1.5 + k) * 6) % VIEW_W + VIEW_W) % VIEW_W;
      b.globalAlpha = amount * (0.55 + hash(k, 15) * 0.45);
      b.fillRect(Math.round(x), Math.round(y), hash(k, 16) < 0.25 ? 2 : 1, 1);
    }
    b.globalAlpha = 1;
  }

  function drawSigns(level, camX) {
    for (const s of level.signs) {
      const sx = Math.round(s.x - camX);
      if (sx < -24 || sx > VIEW_W) continue;
      const ground = level.groundTop(s.x + 10);
      if (ground !== null) b.drawImage(sprites.signs[s.biome], sx, ground - 22);
    }
  }

  // Icicles under snowy ledges: still, shaking, falling, or shattered (each player sees their own)
  function drawIcicles(level, player, camX, time) {
    for (const ic of level.icicles) {
      const sx = Math.round(ic.x - camX);
      if (sx < -8 || sx > VIEW_W) continue;
      const s = player.icicleState.get(ic.id);
      if (s && s.gone) {
        if (s.goneT > 0.35) continue;
        // little shards bursting out where it hit the ground
        const ground = level.groundTop(ic.x + 3) ?? VIEW_H;
        b.fillStyle = "#bfefff";
        for (let k = 0; k < 6; k++) {
          const dir = k < 3 ? -1 : 1;
          const t = s.goneT;
          b.fillRect(sx + 3 + dir * Math.round((4 + k * 3) * t * 4), Math.round(ground - 2 - (8 + k * 4) * t * 4 + 60 * t * t * 4), 1, 1);
        }
        continue;
      }
      let x = sx, y = ic.y;
      if (s) {
        if (s.t < SNOW.icicleShake) x += Math.floor(time * 40) % 2 ? 1 : -1; // shaking
        y += Math.round(s.dy);
      }
      b.drawImage(sprites.icicles[ic.len], x, y);
    }
  }

  function drawSnowballs(player, camX) {
    for (const ball of player.snowballs) {
      const sx = ball.x - camX;
      if (sx < -12 || sx > VIEW_W + 12) continue;
      if (ball.broke) {
        // a puff of snow
        b.fillStyle = "#ffffff";
        const t = ball.brokeT;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          const d = ball.r + t * 30;
          b.globalAlpha = Math.max(0, 1 - t / 0.35);
          b.fillRect(Math.round(sx + Math.cos(a) * d), Math.round(ball.y + Math.sin(a) * d * 0.7), 2, 2);
        }
        b.globalAlpha = 1;
        continue;
      }
      const r = clamp(Math.round(ball.r), 2, 9);
      b.drawImage(sprites.snowballs[r - 2], Math.round(sx - r), Math.round(ball.y - r));
      // a couple of specks turning as it rolls
      b.fillStyle = "#9fb7cf";
      for (const off of [0, Math.PI]) {
        b.fillRect(Math.round(sx + Math.cos(ball.spin + off) * r * 0.55), Math.round(ball.y + Math.sin(ball.spin + off) * r * 0.55), 1, 1);
      }
    }
  }

  function drawBackground(camX) {
    b.fillStyle = "#b5e6ff";
    b.fillRect(0, 0, VIEW_W, VIEW_H);
    b.fillStyle = "#8fd6ff";
    b.fillRect(0, 0, VIEW_W, 70);
    b.fillStyle = "#6ec6f5";
    b.fillRect(0, 0, VIEW_W, 30);

    // Clouds drift slowly (parallax): they move at 1/5 of the camera speed
    const cloudCam = camX * 0.2;
    const first = Math.floor(cloudCam / 120) - 1;
    for (let k = first; k < first + 6; k++) {
      const x = k * 120 + hash(k, 1) * 60 - cloudCam;
      const y = 6 + Math.floor(hash(k, 2) * 30);
      b.drawImage(sprites.cloud, Math.round(x), y);
    }

    drawHills(camX * 0.35, 78, 10, "#9fdba0", 0.021);
    drawHills(camX * 0.6, 92, 8, "#7cc77a", 0.033);
  }

  function drawHills(offset, base, height, color, freq) {
    b.fillStyle = color;
    for (let x = 0; x < VIEW_W; x += 2) {
      const wx = x + offset;
      const h = base - height * (Math.sin(wx * freq) * 0.6 + Math.sin(wx * freq * 2.3 + 1) * 0.4);
      b.fillRect(x, Math.round(h), 2, VIEW_H);
    }
  }

  function drawTiles(level, camX, time) {
    const firstCol = Math.floor(camX / TILE);
    for (let c = firstCol; c <= firstCol + VIEW_W / TILE + 1; c++) {
      const sx = c * TILE - camX;
      for (let r = 0; r < ROWS; r++) {
        const t = level.tile(c, r);
        const sy = r * TILE;
        const biome = level.biomeAt(c);
        const snowy = biome === "snow";
        if (t === T_SPIKE) {
          if (biome === "jungle") {
            const kind = level.spikeKind[c];
            if (typeof kind === "number") b.drawImage(sprites.bamboo[kind], sx + 2, sy + TILE - kind);
            else if (level.tile(c - 1, r) !== T_SPIKE || level.spikeKind[c - 1] !== "thorn") {
              // a whole thorn bush, drawn once from its first tile
              let n = 1;
              while (n < 8 && level.tile(c + n, r) === T_SPIKE && level.spikeKind[c + n] === "thorn") n++;
              const img = sprites.thorns[n - 1];
              b.drawImage(img, sx - 3, sy + TILE - img.height);
            }
          } else if (biome === "camp") {
            b.drawImage(sprites.campWire[Math.floor(hash(c, 77) * 3)], sx, sy);
          } else if (biome === "forest") {
            drawGlowAt("thorn", 2, sx + 4, sy + 3, 0.45 + 0.2 * Math.sin(time * 2 + c));
            b.drawImage(sprites.forestThorns[Math.floor(hash(c, 77) * 3)], sx, sy + TILE - 10);
          } else if (biome === "desert") {
            const h = level.cactusHeight(c);
            b.drawImage(sprites.cactus[h][Math.floor(hash(c, 78) * 3)], sx - 2, sy + TILE - h);
          } else {
            b.drawImage(snowy ? sprites.iceSpikes[Math.floor(hash(c, 77) * sprites.iceSpikes.length)] : sprites.spike, sx, sy);
          }
        } else if (t === T_GROUND && biome === "jungle") {
          const variant = Math.floor(hash(c, r) * 4);
          const above = level.tile(c, r - 1);
          b.drawImage(above === T_GROUND ? sprites.soil[variant] : sprites.mossTop[variant], sx, sy);
          if (above === T_EMPTY) drawJungleDecoration(c, sx, sy);
        } else if (t === T_GROUND && biome === "ruins") {
          drawRuinsTile(level, c, r, sx, sy);
        } else if (t === T_GROUND && biome === "camp") {
          const variant = Math.floor(hash(c, r) * 4);
          b.drawImage(level.tile(c, r - 1) === T_GROUND ? sprites.campSoil[variant] : sprites.campTop[variant], sx, sy);
        } else if (t === T_GROUND && biome === "forest") {
          const variant = Math.floor(hash(c, r) * 4);
          const above = level.tile(c, r - 1);
          b.drawImage(above === T_GROUND ? sprites.forestSoil[variant] : sprites.forestTop[variant], sx, sy);
          if (above === T_EMPTY) drawForestDecoration(c, sx, sy, time);
        } else if (t === T_GROUND && biome === "desert") {
          const variant = Math.floor(hash(c, r) * 4);
          const above = level.tile(c, r - 1);
          b.drawImage(above === T_GROUND ? sprites.sandstone[variant] : sprites.sandTop[variant], sx, sy);
          if (above === T_EMPTY && !level.isQuick(c)) drawDesertDecoration(c, sx, sy);
        } else if (t === T_GROUND) {
          const variant = Math.floor(hash(c, r) * 4);
          const above = level.tile(c, r - 1);
          if (above === T_GROUND) {
            b.drawImage((snowy ? sprites.snowDirt : sprites.dirt)[variant], sx, sy);
          } else if (snowy) {
            const surface = level.groundTop(c * TILE) === sy; // ledges in the sky are never ice
            b.drawImage(surface && level.isIce(c) ? sprites.ice[variant] : sprites.snowTop[variant], sx, sy);
            if (above === T_EMPTY && !level.isIce(c)) drawSnowDecoration(c, sx, sy);
          } else {
            b.drawImage(sprites.grass[variant], sx, sy);
            if (above === T_EMPTY) drawDecoration(c, sx, sy);
          }
        }
      }
    }
  }

  // The low bushes all through the jungle's background (where a jaguar might be hiding)
  function drawBackBushes(level, camX) {
    for (const bu of level.backBushes(camX - 40, camX + VIEW_W + 40)) {
      const img = sprites.backBushes[bu.v];
      b.drawImage(img, Math.round(bu.x - camX - img.width / 2), bu.y - img.height);
    }
  }

  // A pair of eyes glowing in a bush (fading in or out), open, narrowed, or blinking shut
  function drawEyes(kind, x, y, camX, alpha, look) {
    if (alpha <= 0 || look === "shut") return;
    const img = sprites.catEyes[kind][look];
    const fade = b.globalAlpha;
    b.globalAlpha = fade * alpha;
    b.drawImage(img, Math.round(x - camX) - 7, Math.round(y) - 4);
    b.globalAlpha = fade;
  }

  function decoyOpacity(d) {
    return Math.min(1, d.t / JAGUAR.fadeIn, (d.life - d.t) / 0.5);
  }

  // A jaguar still in the background: its eyes fading in in a bush, narrowing, then it leaps out
  // (small and far away at first), with its shadow on the ground where it's going to land
  function drawJaguarBack(j, level, camX, time) {
    if (j.state === "eyes") drawEyes(j.kind, j.ex, j.ey, camX, Math.min(1, j.t / JAGUAR.fadeIn), j.t > JAGUAR.eyes - 0.5 ? "narrow" : "open");
    if (j.state !== "leap" || j.lunging) return;
    const u = Math.min(1, j.t / JAGUAR[j.kind].leap);
    const tx = Math.round(j.toX - camX);
    b.fillStyle = `rgba(0, 0, 0, ${0.15 + u * 0.3})`;
    const w = 6 + Math.round(u * 18);
    b.fillRect(tx - Math.floor(w / 2), Math.round(j.toY) - 1, w, 2);
    if (u >= 0.6) return; // (in front of the course from here: drawJaguar)
    const img = sprites.cats[j.kind][j.t < 0.12 ? "push" : "leap"], s = j.scale; // (pushing off out of the bush)
    b.save();
    b.globalAlpha = 0.6 + u * 0.6;
    b.translate(Math.round(j.x - camX), Math.round(j.y));
    b.scale(j.dir * s, s);
    b.drawImage(img, -23, -22);
    b.restore();
  }

  // A jaguar on the course: running, crouched to attack, leaping, slinking off
  function drawJaguar(j, camX, time) {
    if (j.state === "eyes" || (j.state === "leap" && j.t / JAGUAR[j.kind].leap < 0.6)) return;
    const sx = Math.round(j.x - camX);
    if (sx < -40 || sx > VIEW_W + 40) return;
    const frames = sprites.cats[j.kind], k = JAGUAR[j.kind];
    // turning round: a moment with its head swung to face you
    if (j.shownDir !== undefined && j.shownDir !== j.dir && (j.state === "run" || j.state === "wait" || j.state === "leave")) j.turnUntil = time + 0.15;
    j.shownDir = j.dir;
    let img;
    if (j.state === "crouch") {
      // sinking down (or rearing up) into it, then waiting with its tail twitching
      const kind = j.high ? "crouchHigh" : "crouchLow";
      img = frames[j.t < 0.1 ? kind + "Half" : Math.floor(j.t / 0.12) % 2 ? kind + "B" : kind];
    } else if (j.state === "attack") {
      const u = j.t / j.dur; // pushing off, flying, landing
      img = u < 0.15 ? frames.push : u > 0.8 ? frames.land : frames.leap;
    } else if (j.state === "leap") {
      img = j.lunging && (j.t - k.leap) / k.lunge > 0.7 ? frames.land : frames.leap;
    } else if (j.turnUntil > time) img = frames.turn;
    else img = j.state === "wait" ? frames.run1 : Math.floor(j.anim * 9) % 2 ? frames.run2 : frames.run1;
    const shake = j.state === "crouch" ? (Math.floor(j.t * 30) % 2) : 0;
    b.save();
    b.translate(sx + shake, Math.round(j.y));
    b.scale(j.dir, 1);
    b.drawImage(img, -23, -22);
    b.restore();
  }

  // Giant flytraps: open, rearing back, snapping, chewing (with someone's legs kicking out the top), opening
  function drawFlytraps(level, camX, time) {
    for (const f of level.flytraps) {
      const sx = Math.round(f.x - camX);
      if (sx < -30 || sx > VIEW_W + 30) continue;
      const fr = sprites.flytraps[f.big ? 1 : 0];
      let img = fr.open, dx = 0;
      if (f.state === "windup") { img = fr.windup; dx = Math.floor(time * 40) % 2 ? 1 : -1; }
      else if (f.state === "chew" || f.state === "chewNothing") {
        if (f.t < 0.12) img = fr.lunge;
        else if (f.gulped) img = fr.gulp;
        else img = Math.floor(f.t * (f.state === "chew" ? 6.5 : 4)) % 2 ? fr.chew : fr.shut;
      } else if (f.state === "opening") img = fr.half;
      const left = sx - img.width / 2 + dx, top = f.gy - FLYTRAP_H;
      b.drawImage(img, left, top);
      const v = f.victim;
      if (f.state === "chew" && v && v.eatenBy === f && !f.gulped && f.t >= 0.12) {
        // their legs, kicking
        const kick = Math.floor(f.t * 8) % 2;
        for (const [lx, up] of [[-1, kick], [1, 1 - kick]]) {
          const x = sx + lx - (lx < 0 ? 1 : 0), y = top + img.mouthY;
          b.fillStyle = v.palette.p;
          b.fillRect(x, y - 2 - up, 1, 3 + up);
          b.fillStyle = v.palette.k;
          b.fillRect(x + (lx < 0 ? -1 : 0), y - 3 - up, 2, 1);
        }
      }
    }
  }

  // Palm trees, with the coconuts that never fall (each player's falling ones: drawCoconuts)
  function drawPalms(level, player, camX) {
    for (const palm of level.palms) {
      const sx = Math.round(palm.x - camX);
      if (sx < -30 || sx > VIEW_W + 30) continue;
      const img = sprites.palms[palm.kind][palm.h];
      b.drawImage(img, sx - img.footX, palm.gy - img.height);
      const nuts = palm.drop && !player.coconutState.has(palm.id) ? [...palm.nuts, palm.drop] : palm.nuts;
      for (const [dx, dy] of nuts) b.drawImage(sprites.coconut, Math.round(palm.cx - camX) + dx - 2, palm.cy + dy);
    }
  }

  // This player's coconut that's wobbling or falling (its shadow growing on the ground), or split open
  function drawCoconuts(level, player, camX, time) {
    for (const palm of level.palms) {
      if (!palm.drop) continue;
      const s = player.coconutState.get(palm.id);
      if (!s) continue;
      const sx = Math.round(palm.cx + palm.drop[0] - camX);
      if (sx < -10 || sx > VIEW_W + 10) continue;
      if (s.landed) {
        if (s.landT > 4) continue;
        b.drawImage(sprites.coconutHalf, sx - 5, palm.gy - 3);
        b.drawImage(sprites.coconutHalf, sx + 1, palm.gy - 3);
        continue;
      }
      // the shadow: a faint dot that grows and darkens as it falls
      const fall = clamp((s.y - palm.cy) / (palm.gy - palm.cy), 0, 1);
      const w = 2 + Math.round(fall * 5);
      b.fillStyle = `rgba(0, 0, 0, ${0.2 + fall * 0.35})`;
      b.fillRect(sx - Math.floor(w / 2), palm.gy - 1, w, 1);
      const wobble = s.t < COCONUT.shake ? (Math.floor(time * 30) % 2 ? 1 : -1) : 0;
      b.drawImage(sprites.coconut, sx - 2 + wobble, Math.round(s.y));
    }
  }

  // Stars spinning round the head of someone bonked by a coconut
  function drawDizzy(p, camX, time, ghost) {
    b.globalAlpha = ghost ? 0.35 : 1;
    const hx = p.x + HITBOX_W / 2 - camX, hy = p.y - 2;
    for (let k = 0; k < 3; k++) {
      const a = time * 7 + (k * Math.PI * 2) / 3;
      const x = Math.round(hx + Math.cos(a) * 6), y = Math.round(hy + Math.sin(a) * 2);
      b.fillStyle = "#fff27a";
      b.fillRect(x, y - 1, 1, 3);
      b.fillRect(x - 1, y, 3, 1);
      b.fillStyle = "#ffffff";
      b.fillRect(x, y, 1, 1);
    }
    b.globalAlpha = 1;
  }

  // ---- The jungle's orbs: monsoon and monkey ----

  // The flood: deep water over everything (you can still make out what's under it), and the logs on it
  function drawFlood(world, camX, time) {
    if (!world.monsoon) return; // (someone in the forest, the ruins or the camp: no flood there. Drawing it there once froze the game)
    const surf = Game.floodSurface();
    if (surf === null) return;
    const s = Math.round(surf);
    b.globalAlpha = 0.72;
    b.fillStyle = "#2a7f8f";
    b.fillRect(0, s, VIEW_W, VIEW_H - s);
    b.fillStyle = "#1f6676";
    b.fillRect(0, s + 6, VIEW_W, VIEW_H - s - 6);
    b.globalAlpha = 1;
    // the current, streaking left
    b.fillStyle = "#9fe0e8";
    for (let i = 0; i < 30; i++) {
      const x = ((((i * 53) - time * 100 - camX * 0.0) % VIEW_W) + VIEW_W) % VIEW_W;
      const y = s + 5 + ((i * 17) % Math.max(1, VIEW_H - s - 6));
      b.globalAlpha = 0.5;
      b.fillRect(Math.round(x), y, 5 + (i % 3) * 3, 1);
    }
    b.globalAlpha = 1;
    for (const log of world.monsoon.logs) {
      const sx = Math.round(log.x - camX);
      if (sx > VIEW_W || sx + log.w < 0) continue;
      b.drawImage(sprites.logs[log.w] || sprites.logs[40], sx, Math.round(log.y));
    }
  }

  // ...and its surface in front: waves, covering the bottom of the logs and anyone swept along in it
  function drawFloodFront(world, camX, time) {
    if (!world.monsoon) return; // (someone in the forest, the ruins or the camp: no flood there. Drawing it there once froze the game)
    const surf = Game.floodSurface();
    if (surf === null) return;
    const s = Math.round(surf);
    b.globalAlpha = 0.85;
    b.fillStyle = "#2a7f8f";
    b.fillRect(0, s + 2, VIEW_W, 3);
    b.globalAlpha = 1;
    b.fillStyle = "#3fa0a8";
    for (let x = 0; x < VIEW_W; x++) b.fillRect(x, s + Math.round(Math.sin((x + camX) * 0.15 + time * 6)), 1, 2);
  }

  // Pouring rain over everything (a little darker), splashing where it lands on the water
  function drawRain(s, time) {
    b.globalAlpha = 0.18 * s;
    b.fillStyle = "#304a60";
    b.fillRect(0, 0, VIEW_W, VIEW_H);
    b.fillStyle = "#d8ecff";
    for (let i = 0; i < 160; i++) {
      const x = ((i * 83 + time * 60) % (VIEW_W + 20)) - 10, y = ((i * 47 + time * 420) % (VIEW_H + 20)) - 10;
      b.globalAlpha = (0.35 + (i % 3) * 0.15) * s;
      b.fillRect(Math.round(x), Math.round(y), 1, 4 + (i % 3));
    }
    b.globalAlpha = 1;
  }

  // The monkey: swinging on its vine (from above the top of the screen), scampering, or on someone's head
  function drawMonkey(mk, camX, time) {
    const x = Math.round(mk.x - camX), y = Math.round(mk.y);
    if (x < -40 || x > VIEW_W + 40) return;
    if (mk.mode === "swing" || mk.mode === "carry" || (mk.mode === "fetch" && !mk.from)) {
      const ax = mk.mode === "fetch" ? x : Math.round(mk.ax - camX), ay = mk.mode === "fetch" ? -40 : Math.round(mk.ay);
      b.fillStyle = "#4f8a2f";
      const n = Math.max(1, Math.ceil(Math.hypot(x - ax, y - ay) / 2));
      for (let k = 0; k <= n; k++) b.fillRect(Math.round(ax + (x - ax) * k / n), Math.round(ay + (y - 6 - ay) * k / n), 2, 1);
    }
    let frame = mk.frame;
    if (mk.mode === "ride") frame = "sit";
    const img = sprites.monkeys[frame][mk.facing < 0 ? 1 : 0];
    b.drawImage(img, x - 6, mk.mode === "ride" ? y - img.height + 4 : y - 6);
    if (mk.mode === "ride") { // its tail, swishing
      b.fillStyle = "#4a2a14";
      b.fillRect(x + 5, y - 1 + (Math.floor(time * 6) % 2), 1, 2);
    }
  }

  // ---- Purple catch-up orbs ----

  // A portal: an upright ring of swirling purple and teal, dark in the middle
  function drawPortalRing(cx, cy, alpha, time) {
    if (alpha <= 0) return;
    b.globalAlpha = Math.min(1, alpha);
    b.fillStyle = "#2a0c50";
    b.fillRect(Math.round(cx) - 4, Math.round(cy) - 9, 8, 18);
    b.fillRect(Math.round(cx) - 3, Math.round(cy) - 10, 6, 20);
    b.fillStyle = "#7b3fd0";
    b.fillRect(Math.round(cx) - 2, Math.round(cy) - 6, 4, 12);
    for (let k = 0; k < 28; k++) {
      const a = (k / 28) * Math.PI * 2 + time * 6;
      b.fillStyle = k % 4 === 0 ? "#ffffff" : k % 2 ? "#d070ff" : "#5ff0d0";
      b.fillRect(Math.round(cx + Math.cos(a) * 5.5) - 1, Math.round(cy + Math.sin(a) * 11) - 1, 2, 2);
    }
    b.globalAlpha = 1;
  }

  function drawWarp(w, camX, time) {
    const cy = w.from.y + HITBOX_H / 2;
    // the portal you go in, then the one you come out of
    const inAlpha = w.done ? 0 : !w.out ? w.t / 0.1 : 1 - w.t / 0.3;
    drawPortalRing(w.door - camX, cy, inAlpha, time);
    if (w.out) drawPortalRing(w.to.x + HITBOX_W / 2 - camX, w.to.y + HITBOX_H / 2, w.done ? 1 - w.t / 0.5 : 1, time);
  }

  // The grapple's rope: a sine wave while it flies out, pulled tight while it reels them in
  function drawGrapple(g, camX, time) {
    const p = g.owner;
    const x0 = p.x + HITBOX_W / 2, y0 = p.y + 4;
    const dx = g.x - x0, dy = g.y - y0, len = Math.hypot(dx, dy);
    if (len < 1) return;
    const nx = -dy / len, ny = dx / len;
    const amp = g.mode === "fly" ? GRAPPLE.wave : 0;
    b.fillStyle = "#e8d8ff";
    for (let d = 0; d <= len; d += 1.5) {
      const sx = x0 + (dx * d) / len - camX;
      if (sx < -2 || sx > VIEW_W + 2) continue;
      const off = amp * Math.sin(Math.PI * d / len) * Math.sin(d / 9 - time * 25);
      b.fillRect(Math.round(sx + nx * off), Math.round(y0 + (dy * d) / len + ny * off), 1, 1);
    }
    // the hook
    const hx = Math.round(g.x - camX), hy = Math.round(g.y);
    b.fillStyle = "#4a1680";
    b.fillRect(hx - 2, hy - 2, 4, 4);
    b.fillStyle = "#ffffff";
    b.fillRect(hx - 1, hy - 1, 2, 2);
  }

  // The vine: hanging from the treetops above the screen, it swings you up and lets go
  function drawVine(v, camX) {
    let tx, ty;
    if (v.mode === "drop") {
      const u = Math.min(1, v.t / VINE.drop);
      tx = v.ax;
      ty = v.ay + v.r * u * (2 - u);
    } else if (v.mode === "swing") {
      tx = v.owner.x + HITBOX_W / 2;
      ty = v.owner.y + 1;
    } else if (v.mode === "fly" && v.t < 0.8) {
      const a = Math.PI * 0.42 * Math.cos((v.t / 0.8) * Math.PI * 1.5) * (1 - v.t / 0.8); // swinging back, slowing down
      tx = v.ax + Math.sin(a) * v.r;
      ty = v.ay + Math.cos(a) * v.r;
    } else return;
    const n = Math.max(1, Math.ceil(Math.hypot(tx - v.ax, ty - v.ay)));
    for (let k = 0; k <= n; k++) {
      const x = Math.round(v.ax + ((tx - v.ax) * k) / n - camX), y = Math.round(v.ay + ((ty - v.ay) * k) / n);
      if (x < -3 || x > VIEW_W + 3 || y > VIEW_H) continue;
      b.fillStyle = "#2f7a24";
      b.fillRect(x, y, 2, 1);
      if (k % 11 === 5) { b.fillStyle = "#7ad04a"; b.fillRect(x + (k % 22 === 5 ? 2 : -2), y, 2, 2); } // leaves
    }
  }

  // Someone flung up off the top of their screen: a little arrow shows where they are
  function drawAboveMarker(p, camX) {
    const x = Math.round(p.x + HITBOX_W / 2 - camX);
    b.fillStyle = "#ffffff";
    b.fillRect(x, 0, 1, 1);
    b.fillRect(x - 1, 1, 3, 1);
    b.fillRect(x - 2, 2, 5, 1);
  }

  // Two big monkey hands over your eyes: they slap on, stay, then come away
  function drawMonkeyHands(left) {
    const img = sprites.monkeyHand, k = 9;
    const on = Math.min(1, (MONKEY.blind - left) / 0.18), off = Math.min(1, left / 0.25);
    const slide = Math.round((1 - Math.min(on, off)) * VIEW_H);
    b.save();
    b.translate(30 + img.width * k, -6 + slide);
    b.scale(-1, 1);
    b.drawImage(img, 0, 0, img.width, img.height, 0, 0, img.width * k, img.height * k);
    b.restore();
    b.drawImage(img, 0, 0, img.width, img.height, 206, -2 + slide, img.width * k, img.height * k);
  }

  // ---- The snow's orbs: snowstorm and snowball ----

  // Frost creeping up someone standing still in a snowstorm, the ice block it freezes them in
  // (cracked by each jump), the snowball's thick block (with a bar for the 10 s), and skates
  function drawSnowIce(p, camX, time, ghost) {
    const x = Math.round(p.x - camX) - 1, y = Math.round(p.y) - 1; // (the runner's 8 x 12 sprite)
    b.globalAlpha = ghost ? 0.35 : 1;
    if (p.chill > 0 && !p.stormIce) {
      const u = Math.min(1, p.chill / SNOWSTORM.freezeAfter), h = Math.round(12 * u);
      b.globalAlpha *= 0.6;
      b.fillStyle = "#c8ecff";
      b.fillRect(x, y + 12 - h, 8, h);
      b.globalAlpha = ghost ? 0.35 : 1;
      b.fillStyle = "#ffffff";
      for (let i = 0; i < 8; i++) if (i % 3 === 0 || u > 0.6) b.fillRect(x + i, y + 12 - h + ((i * 7) % 3), 1, 1);
      const r = 10 - u * 5; // the cold closing in
      for (let k = 0; k < 6; k++) { const a = k * 1.05 + time * 3; b.fillRect(Math.round(x + 4 + Math.cos(a) * r), Math.round(y + 6 + Math.sin(a) * r * 0.8), 1, 1); }
    }
    const block = (bx, top, w, h, thick) => {
      b.globalAlpha = (ghost ? 0.35 : 1) * (thick ? 0.6 : 0.35);
      b.fillStyle = "#c8ecff";
      b.fillRect(bx, top, w, h);
      b.globalAlpha = ghost ? 0.35 : 1;
      b.fillStyle = "#ffffff";
      b.fillRect(bx, top, w, 1);
      b.fillRect(bx, top, 1, h);
      b.fillRect(bx + 2, top + 2, 1, 3);
      b.fillStyle = "#5fb6e8";
      b.fillRect(bx + w - 1, top + 1, 1, h - 1);
      b.fillRect(bx + 1, top + h - 1, w - 1, 1);
    };
    if (p.stormIce) {
      block(x - 1, y - 2, 10, 15, false);
      b.fillStyle = "#ffffff";
      for (let c = 0; c < p.stormHits; c++) for (let i = 0; i < 5; i++) b.fillRect(x + 2 + c * 2 + (i % 2), y - 1 + i * 2, 1, 2); // a crack per jump
    }
    if (p.iceLock > 0) {
      block(x - 2, y - 3, 12, 16, true);
      b.fillStyle = "#ffffff";
      b.fillRect(x - 3, y - 5, 14, 2); // snow piled on top
      b.fillRect(x - 1, y - 6, 3, 1);
      b.fillRect(x + 6, y - 6, 2, 1);
      b.fillStyle = "#1b2a4a";
      b.fillRect(x - 2, y + 15, 12, 2);
      b.fillStyle = "#8fd8ff";
      b.fillRect(x - 2, y + 15, Math.ceil(12 * p.iceLock / SNOWBALL.freeze), 2);
    }
    if ((p.skate > 0 || p.iceWalker) && p.onGround && p.onIce && Math.abs(p.vx) > 40) { // skating: a glint of ice off your heels
      b.fillStyle = "#ffffff";
      for (let k = 1; k <= 3; k++) b.fillRect(x + 4 - Math.sign(p.vx) * (k * 4 + (Math.floor(time * 20) % 2)), y + 12, 2, 1);
    }
    b.globalAlpha = 1;
  }

  // The blizzard: a white-out haze, drifting bands of snow, and snow driving sideways
  function drawBlizzard(s, time) {
    b.globalAlpha = 0.35 * s;
    b.fillStyle = "#e8f4ff";
    b.fillRect(0, 0, VIEW_W, VIEW_H);
    for (let band = 0; band < 3; band++) {
      b.globalAlpha = 0.2 * s;
      b.fillStyle = "#ffffff";
      const shift = time * (50 + band * 30);
      for (let x = 0; x < VIEW_W; x += 2) b.fillRect(x, Math.round(15 + band * 32 + Math.sin((x + shift) * 0.025 + band * 2) * 9), 2, 9 + band * 3);
    }
    b.fillStyle = "#ffffff";
    for (let i = 0; i < 170; i++) {
      const speed = 140 + (i % 7) * 35;
      const x = ((((i * 97) - time * speed) % (VIEW_W + 40)) + VIEW_W + 40) % (VIEW_W + 40) - 20;
      const y = ((i * 53 + time * (20 + (i % 5) * 8)) % 120);
      b.globalAlpha = (0.6 + (i % 3) * 0.15) * s;
      if (i % 5) b.fillRect(Math.round(x), Math.round(y), i % 3 ? 2 : 3, 1);
      else b.fillRect(Math.round(x), Math.round(y), 2, 2);
    }
    b.globalAlpha = 1;
  }

  // ---- The desert's orbs: firehawk and sandstorm ----

  // Burning ground where a firehawk's stick landed: spreads out from the middle, flickers, dies down
  function drawGroundFires(level, camX, time) {
    for (const f of level.fires) {
      const img = sprites.firePatch[Math.floor(time * 10 + f.x) % 4];
      const sx = Math.round(f.x - camX);
      if (sx < -40 || sx > VIEW_W + 40) continue;
      const half = Math.round(FIREHAWK.fireHalf * Math.min(1, f.t / FIREHAWK.spread));
      const left = FIREHAWK.fireTime - f.t;
      b.globalAlpha = Math.min(1, left / 0.6);
      // (the last half second, the flames sink low)
      const sink = left < 0.6 ? Math.round((1 - left / 0.6) * img.height * 0.6) : 0;
      b.drawImage(img, FIREHAWK.fireHalf - half, 0, half * 2, img.height - sink, sx - half, f.gy - img.height + 1 + sink, half * 2, img.height - sink);
      b.globalAlpha = 1;
    }
  }

  // The firehawk, flapping (it glides while circling), with sparks trailing off it
  function drawHawk(h, camX, time) {
    const seq = ["up", "glide", "down", "glide"];
    const wing = h.mode === "dive" ? "glide" : seq[Math.floor(h.flap) % 4];
    const img = sprites.hawks[wing][Math.floor(time * 12) % 2][h.facing > 0 ? 0 : 1];
    const x = Math.round(h.x - camX), y = Math.round(h.y);
    if (x < -30 || x > VIEW_W + 30) return;
    for (let k = 1; k <= 4; k++) {
      b.globalAlpha = 0.6 - k * 0.12;
      b.fillStyle = k % 2 ? "#ff7a1a" : "#ffd23f";
      b.fillRect(x - h.facing * (6 + k * 5), y + 2 + Math.round(Math.sin(time * 14 + k) * 1.5), 2, 1);
    }
    b.globalAlpha = 1;
    b.drawImage(img, x - Math.round(img.width / 2), y - 5);
    // carrying the stick, before it lets go
    if (h.mode === "attack") {
      b.fillStyle = "#6a3a1a";
      b.fillRect(x - 4, y + 5, 7, 1);
      b.fillStyle = Math.floor(time * 12) % 2 ? "#ffd23f" : "#ff7a1a";
      b.fillRect(x + (h.facing > 0 ? 3 : -5), y + 4, 1, 2);
    }
  }

  function drawStick(st, camX, time) {
    const img = sprites.sticks[Math.floor(st.t * 16) % 8][Math.floor(time * 12) % 2];
    b.drawImage(img, Math.round(st.x - camX) - 6, Math.round(st.y) - 6);
  }

  // A burst of flame (and smoke) where a firehawk burned an animal
  function drawBurn(bu, camX) {
    const x = Math.round(bu.x - camX), y = Math.round(bu.y), u = bu.t / 0.8;
    for (let k = 0; k < 10; k++) {
      const a = k * 0.63, r = 3 + u * (8 + (k % 3) * 3);
      b.globalAlpha = 1 - u;
      b.fillStyle = bu.snow ? ["#ffffff", "#e8f8ff", "#a8d4f0"][k % 3] : u < 0.4 ? ["#fff3b0", "#ffd23f", "#ff7a1a"][k % 3] : ["#5a4a40", "#7a6a5a", "#ff7a1a"][k % 3];
      b.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r * 0.7 - u * 8), 2, 2);
    }
    b.globalAlpha = 1;
  }

  // The sandstorm: a sandy haze over everything, big drifting bands of sand, streaks blowing left,
  // and sand skittering along the ground
  function drawSandstorm(s, time) {
    b.globalAlpha = 0.3 * s;
    b.fillStyle = "#d8a860";
    b.fillRect(0, 0, VIEW_W, VIEW_H);
    for (let band = 0; band < 3; band++) {
      b.globalAlpha = 0.2 * s;
      b.fillStyle = "#c89048";
      const shift = time * (40 + band * 25);
      for (let x = 0; x < VIEW_W; x += 2) b.fillRect(x, Math.round(20 + band * 30 + Math.sin((x + shift) * 0.03 + band * 2) * 8), 2, 10 + band * 3);
    }
    for (let i = 0; i < 140; i++) {
      const speed = 160 + (i % 7) * 30, len = 4 + (i % 5) * 3;
      const x = ((((i * 97) - time * speed) % (VIEW_W + 40)) + VIEW_W + 40) % (VIEW_W + 40) - 20;
      b.globalAlpha = (0.5 + (i % 3) * 0.2) * s;
      b.fillStyle = i % 4 ? "#f0d8a0" : "#fff8e8";
      b.fillRect(Math.round(x), (i * 53) % 118, len, 1);
    }
    b.globalAlpha = 1;
  }

  // ---- The jungle's ancient turrets ----

  // The idol, as far out of the ground as it has risen (the ground, drawn after, hides the rest).
  // Just before it shoots, its eyes glow and the arrow's tip shows in its mouth.
  function drawTurrets(level, camX, time) {
    for (const tu of level.turrets) {
      if (tu.h <= 0) continue;
      const sx = Math.round(tu.x - camX);
      if (sx < -30 || sx > VIEW_W + 30) continue;
      const ready = tu.state === "aim" && !tu.moving && tu.t >= TURRET.rise[tu.low ? "low" : "regular"];
      const side = tu.dir < 0 ? 0 : 1;
      const shake = tu.moving ? (Math.floor(time * 30) % 2 ? 1 : -1) : 0;
      const left = sx - IDOL_W / 2 + shake, top = Math.round(tu.gy - tu.h);
      b.drawImage(sprites.idols[ready ? tu.kind : "none"][side], left, top);
      if (!ready) continue;
      const my = top + IDOL_MOUTH, tip = sprites.arrows[tu.kind][side];
      b.save();
      b.beginPath();
      if (tu.dir < 0) b.rect(left - 2, my, 7, 3);
      else b.rect(left + IDOL_W - 5, my, 7, 3);
      b.clip();
      b.drawImage(tip, tu.dir < 0 ? left - 1 : left + IDOL_W + 1 - tip.width, my);
      b.restore();
      const a = ARROW_KINDS[tu.kind];
      b.globalAlpha = 0.3 + 0.2 * Math.sin(time * 20);
      b.fillStyle = a.T || a.B;
      b.fillRect(tu.dir < 0 ? left - 3 : left + IDOL_W - 1, my - 1, 4, 5);
      b.globalAlpha = 1;
    }
  }

  // Dirt and pebbles hopping about while it rumbles, and while it grinds up or down
  function drawTurretDust(level, camX, time) {
    for (const tu of level.turrets) {
      if (tu.state !== "rumble" && !tu.moving) continue;
      const sx = Math.round(tu.x - camX);
      if (sx < -30 || sx > VIEW_W + 30) continue;
      for (let k = 0; k < 9; k++) {
        const x = sx + Math.round((hash(k, tu.id) - 0.5) * 24);
        const y = tu.gy - 1 - Math.round(Math.abs(Math.sin(time * 18 + k * 1.7)) * (2 + hash(k, tu.id + 1) * 3));
        b.fillStyle = k % 3 ? "#7a5a3a" : "#c8b090";
        b.fillRect(x, y, k % 4 ? 1 : 2, k % 4 ? 1 : 2);
      }
    }
  }

  // Tilted the way it's flying (nose dipping as it drops); stuck in the ground, it fades away
  function drawArrow(a, camX) {
    const img = sprites.arrows[a.kind][a.dir < 0 ? 0 : 1];
    const x = a.x - camX;
    if (x < -20 || x > VIEW_W + 20) return;
    if (a.stuck) b.globalAlpha = Math.min(1, (TURRET.stuck - a.t) / 0.4);
    b.save();
    b.translate(Math.round(x), Math.round(a.y) + 1); // turn round its tip
    b.rotate((a.stuck ? 0.45 : Math.atan2(a.vy, Math.abs(a.vx))) * a.dir); // (stuck: nose dug into the ground)
    b.drawImage(img, a.dir < 0 ? 0 : -img.width + 1, -1);
    b.restore();
    b.globalAlpha = 1;
  }

  // Asleep: little Zs drifting up from your head
  function drawSleep(p, camX, time, ghost) {
    const Z = ["wwww", "..w.", ".w..", "wwww"];
    for (let k = 0; k < 3; k++) {
      const u = (time * 0.7 + k / 3) % 1;
      const x = Math.round(p.x + 5 + u * 8 - camX), y = Math.round(p.y - 4 - u * 14);
      b.globalAlpha = (ghost ? 0.35 : 1) * Math.min(1, (1 - u) * 3);
      Z.forEach((row, j) => [...row].forEach((ch, i) => {
        if (ch !== "w") return;
        b.fillStyle = "#1a2a40";
        b.fillRect(x + i + 1, y + j + 1, 1, 1);
        b.fillStyle = "#ffffff";
        b.fillRect(x + i, y + j, 1, 1);
      }));
    }
    b.globalAlpha = 1;
  }

  // Poisoned: your half of the screen goes green and wobbly, then swims, doubles up and changes
  // color, worse and worse... then clears in the last second
  function drawPoison(x0, y0, left, time, max, lethal) {
    // (a Lobber's poison doesn't wear off: it just gets worse until it kills you)
    const s = lethal ? Math.min(1, 0.45 + (max - left) / max) : Math.min(1, (max - left) / (max - 1)) * Math.min(1, left);
    if (s <= 0) return;
    const pg = poisonCopy.getContext("2d");
    pg.clearRect(0, 0, VIEW_W, VIEW_H);
    pg.drawImage(buffer, x0, y0, VIEW_W, VIEW_H, 0, 0, VIEW_W, VIEW_H);
    b.save();
    b.translate(x0, 0); // (this view's place in the picture)
    b.beginPath();
    b.rect(0, y0, VIEW_W, VIEW_H);
    b.clip();
    const amp = (0.5 + s * 3.5) * (lethal ? 1.8 : 1); // each row slides a little sideways: the world swims
    for (let y = 0; y < VIEW_H; y++) b.drawImage(poisonCopy, 0, y, VIEW_W, 1, Math.round(Math.sin(y * 0.22 + time * 5) * amp), y0 + y, VIEW_W, 1);
    if (s > 0.35) { // double vision
      b.globalAlpha = (s - 0.35) * 0.7;
      b.drawImage(poisonCopy, Math.round(Math.sin(time * 1.7) * 6 * s), y0 + Math.round(Math.cos(time * 1.3) * 2 * s));
    }
    b.globalAlpha = 0.15 + s * 0.4; // green at first, then all the wrong colors
    b.globalCompositeOperation = "color";
    b.fillStyle = `hsl(${Math.round(110 + s * 200 + Math.sin(time * 0.9) * 40 * s)}, 85%, 50%)`;
    b.fillRect(0, y0, VIEW_W, VIEW_H);
    b.globalCompositeOperation = "source-over";
    if (s > 0.6) { // and dark round the edges
      const gr = b.createRadialGradient(VIEW_W / 2, y0 + VIEW_H / 2, 40, VIEW_W / 2, y0 + VIEW_H / 2, VIEW_W * 0.6);
      gr.addColorStop(0, "rgba(20, 0, 30, 0)");
      gr.addColorStop(1, `rgba(20, 0, 30, ${((s - 0.6) * 1.6).toFixed(2)})`);
      b.globalAlpha = 1;
      b.fillStyle = gr;
      b.fillRect(0, y0, VIEW_W, VIEW_H);
    }
    b.restore();
  }

  // Jungle rivers: the water, rippling left with the current, and the logs on it
  function drawRivers(level, camX, time) {
    for (const r of level.rivers) {
      const x0 = Math.round(r.x0 - camX), w = r.x1 - r.x0;
      if (x0 > VIEW_W || x0 + w < 0) continue;
      b.fillStyle = "#2a7f8f";
      b.fillRect(x0, r.wy, w, VIEW_H - r.wy);
      b.fillStyle = "#1f6676";
      b.fillRect(x0, r.wy + 5, w, VIEW_H - r.wy - 5);
      b.fillStyle = "#3fa0a8";
      b.fillRect(x0, r.wy, w, 2);
    }
    for (const p of level.platforms) {
      if (p.kind !== "log" || p.hidden) continue;
      const sx = Math.round(p.x - camX);
      if (sx > VIEW_W || sx + p.w < 0) continue;
      b.drawImage(sprites.logs[p.w], sx, Math.round(p.y + p.sinkY));
    }
  }

  // The water in front: covers the bottom of the logs, and anyone being swept along up to the neck
  function drawRiverFronts(level, camX, time) {
    for (const r of level.rivers) {
      const x0 = Math.round(r.x0 - camX), w = r.x1 - r.x0;
      if (x0 > VIEW_W || x0 + w < 0) continue;
      b.globalAlpha = 0.85;
      b.fillStyle = "#2a7f8f";
      b.fillRect(x0, r.wy + 2, w, 3);
      b.fillStyle = "#1f6676";
      b.fillRect(x0, r.wy + 5, w, VIEW_H - r.wy - 5);
      b.globalAlpha = 1;
      // ripples drifting left with the current
      const drift = time * 30;
      b.fillStyle = "#7fd6d0";
      for (let k = 0; k < w / 12; k++) {
        const x = ((k * 12 + hash(r.id, k) * 8 - drift) % w + w) % w;
        b.fillRect(x0 + Math.round(x), r.wy + (k % 2 ? 1 : 3), 3, 1);
      }
      b.fillStyle = "#5fc0c0";
      for (let k = 0; k < w / 17; k++) {
        const x = ((k * 17 + hash(r.id, k + 50) * 9 - drift * 0.7) % w + w) % w;
        b.fillRect(x0 + Math.round(x), r.wy + 7 + (k % 3) * 4, 2, 1);
      }
    }
  }

  // Sprouts and little red mushrooms in the jungle
  function drawJungleDecoration(c, sx, sy) {
    const n = hash(c, 99);
    if (n < 0.25) {
      b.fillStyle = "#5fb04f";
      const fx = sx + 2 + Math.floor(hash(c, 5) * 3);
      b.fillRect(fx, sy - 1, 1, 1);
      b.fillRect(fx + 1, sy - 2, 1, 2);
      b.fillRect(fx + 2, sy - 1, 1, 1);
    } else if (n < 0.31) {
      const fx = sx + 2 + Math.floor(hash(c, 3) * 3);
      b.fillStyle = "#e8e0c8";
      b.fillRect(fx + 1, sy - 2, 1, 2);
      b.fillStyle = "#d04a3a";
      b.fillRect(fx, sy - 3, 3, 1);
    }
  }

  // Pebbles and dry grass in the desert
  function drawDesertDecoration(c, sx, sy) {
    const n = hash(c, 99);
    if (n < 0.12) {
      b.fillStyle = "#8a6a3a";
      const fx = sx + Math.floor(hash(c, 5) * 5);
      b.fillRect(fx, sy - 2, 1, 2);
      b.fillRect(fx + 2, sy - 3, 1, 3);
      b.fillRect(fx + 1, sy - 1, 1, 1);
    } else if (n < 0.22) {
      b.fillStyle = "#9c7a5a";
      b.fillRect(sx + Math.floor(hash(c, 3) * 6), sy - 1, 2, 1);
    }
  }

  // Little snow lumps and pebbles in the snow
  function drawSnowDecoration(c, sx, sy) {
    const n = hash(c, 99);
    if (n < 0.2) {
      const fx = sx + Math.floor(hash(c, 5) * 5);
      b.fillStyle = "#ffffff";
      b.fillRect(fx, sy - 1, 3, 1);
      b.fillRect(fx + 1, sy - 2, 1, 1);
    } else if (n < 0.28) {
      b.fillStyle = "#6e5f6b";
      b.fillRect(sx + Math.floor(hash(c, 3) * 6), sy - 1, 2, 1);
    }
  }

  // Flowers and grass tufts on the prairie
  function drawDecoration(c, sx, sy) {
    const n = hash(c, 99);
    if (n < 0.15) {
      const colors = ["#feae34", "#ffffff", "#f6757a", "#c283ff"];
      const fx = sx + 1 + Math.floor(hash(c, 5) * 5);
      b.fillStyle = "#3e8948";
      b.fillRect(fx, sy - 2, 1, 2);
      b.fillStyle = colors[Math.floor(hash(c, 7) * colors.length)];
      b.fillRect(fx - 1, sy - 3, 3, 1);
      b.fillRect(fx, sy - 4, 1, 1);
    } else if (n < 0.4) {
      const fx = sx + Math.floor(hash(c, 3) * 6);
      b.fillStyle = "#63c74d";
      b.fillRect(fx, sy - 1, 1, 1);
      b.fillRect(fx + 2, sy - 2, 1, 2);
    }
  }

  // ---- The enchanted forest's gift: magic bridges ----

  // How strong a magic bridge's magic is: fading in, then (once everyone's left it) flickering as it fades away
  function bridgeAlpha(br) {
    const M = MAGIC_FEET;
    const fadeIn = Math.min(1, br.t / M.fadeIn);
    if (br.idle <= M.stay) return fadeIn;
    const u = (br.idle - M.stay) / M.fade;
    return fadeIn * (1 - u) * (Math.floor(br.idle * 14) % 2 ? 0.45 : 1);
  }

  // Someone held up over a hole by a magic bridge (or floating up: a pink spore, a Lobber's pink mushroom): no bridge to see, just the same magic that keeps the
  // forest's spike shooters afloat (a faint pink glow, sparkles drifting down) in a little stretch under
  // them, strongest right under their feet and fading out to either side
  function drawBridgeMagic(p, camX, time, ghost) {
    if (p.dead || p.caught) return;
    const br = p.standingOn, mid = p.x + HITBOX_W / 2, R = MAGIC_FEET.reach;
    if (br && br.kind === "bridge") {
      drawFootMagic(mid, Math.round(br.y), Math.max(br.x, mid - R), Math.min(br.x + br.w, mid + R), b.globalAlpha * bridgeAlpha(br) * (ghost ? 0.6 : 1), camX, time); // (never past the bridge's ends)
    } else if (p.floatAway || p.spores.pink > 0) {
      // floating (a pink spore, or a Lobber's pink mushroom): the same magic under your feet, carrying you up
      drawFootMagic(mid, Math.round(p.y + HITBOX_H), mid - R, mid + R, b.globalAlpha * (ghost ? 0.6 : 1), camX, time);
    }
  }

  // The magic itself: centred on mid, at height y, from..to (world x)
  function drawFootMagic(mid, y, from, to, strength, camX, time) {
    const fade = b.globalAlpha, R = MAGIC_FEET.reach;
    const near = (wx) => 1 - ((wx - mid) / R) ** 2; // 1 right under you, 0 at the ends
    b.globalAlpha = strength;
    // just sparkles, drifting down from under your feet (no solid band)
    for (let k = 0; k < 14; k++) {
      const t = (time * 1.1 + k / 14) % 1;
      const wx = mid - R + hash(Math.floor(time * 1.1 + k / 14), k) * 2 * R;
      if (wx < from || wx >= to) continue;
      b.fillStyle = k % 2 ? "#ff9af0" : "#d9a3ff";
      b.globalAlpha = strength * (1 - t) * Math.max(0.3, near(wx));
      b.fillRect(Math.round(wx - camX), y + Math.round(t * 8), 1, 1);
    }
    b.globalAlpha = fade;
  }

  // ---- The enchanted forest's roots ----

  // Weathered dark wood: charcoal bark, lighter ridges catching the light, darker grain, and a faint glow
  const ROOT = { core: "#2f2934", dark: "#1d1922", grain: "#211c26", edge: "#51485b", hi: "#776b82", glow: "#a060ff", crack: "#a898b8" };

  // Roots as [x0, y0 (where it comes out of the ground), x1, y1 (its sharp tip), w (how thick at the base),
  // cx, cy (the point it curves towards)], in screen pixels. Drawn in passes so the glow stays behind them all.
  function drawRootList(list) {
    const px = (x, y, w, h, c, a = 1) => { b.globalAlpha = a; b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    for (const pass of [0, 1, 2]) {
      for (const [x0, y0, x1, y1, w0, cx, cy] of list) {
        const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5);
        for (let i = 0; i <= n; i++) {
          const t = i / n, u = 1 - t;
          const x = u * u * x0 + 2 * u * t * cx + t * t * x1, y = u * u * y0 + 2 * u * t * cy + t * t * y1;
          const w = Math.max(1, Math.round(w0 * (1 - t) + 0.6 * t)); // tapering to a sharp tip
          if (pass === 0) px(x - w / 2 - 1, y - 1, w + 2, w + 2, ROOT.glow, 0.12);
          else if (pass === 1) {
            px(x - w / 2, y, w, w, t > 0.88 ? ROOT.dark : ROOT.core);
            if (w > 1) px(x - w / 2, y, 1, 1, ROOT.edge);     // the lit side of the bark
            if (w > 2) px(x + w / 2 - 1, y, 1, 1, ROOT.dark); // the shadowed side
          } else {
            if (w > 2 && i % 5 === 0) px(x - w / 2 + 1, y, 1, 1, ROOT.grain); // grain running along it
            if (w > 1 && i % 7 === 3) px(x - w / 2, y, 1, 1, ROOT.hi);        // ridges
            if (w > 2 && i === Math.floor(n * 0.4)) { px(x - w / 2, y, 2, 2, ROOT.dark); px(x - w / 2, y, 1, 1, ROOT.edge); } // a knot
          }
        }
      }
    }
    b.globalAlpha = 1;
  }

  const lerp = (a, c, k) => a + (c - a) * k;

  // Someone in the roots' grip: one thick root coiled tight round them, four more rearing back and stabbing
  // in, two at a time; flung back, they sink away; then the last one, straight up through them
  function drawRoots(r, camX, time) {
    const px = (x, y, w, h, c, a = 1) => { b.globalAlpha = a; b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    if (r.state === "grab" || r.state === "throw" || (r.state === "done" && !r.spike)) {
      const grow = r.state === "grab" ? Math.min(1, r.t / ROOTS.rise) : Math.max(0, 1 - r.t / 0.25); // bursting up, or sinking away
      if (grow <= 0) return;
      const jolt = r.state === "grab" && r.jolt > 0 ? (Math.floor(time * 60) % 2 ? 1 : -1) : 0; // they're struggling: it creaks and shifts
      const x = Math.round(r.x - camX) + jolt, y = Math.round(r.y), gy = r.gy, mid = x + 3;
      const after = Math.max(0, r.t - ROOTS.rise), phase = Math.floor(after / ROOTS.stabEvery) % 2;
      const thrust = Math.min(1, (after % ROOTS.stabEvery) / (ROOTS.stabEvery * 0.35)); // each stab: a quick strike, then held in
      const stabs = [[-17, -1], [-11, -1], [10, 1], [16, 1]].map(([dx, side], i) => {
        const bx = mid + dx;
        const k = r.state === "grab" && r.t > ROOTS.rise && (i + phase) % 2 === 0 ? thrust : 0;
        // reared back, tip up (k = 0) ... up, over and in, the tip in their side (k = 1)
        const tx = lerp(bx - side * 3, mid + side * 5, k), ty = lerp(y - 1 - (i % 2) * 2, y + 4 + (i % 2) * 3, k);
        const cx = lerp(bx + side * 4, bx + side, k), cy = lerp(y + 2, y - 8, k);
        return [bx, gy, lerp(bx, tx, grow), lerp(gy, ty, grow), 3, lerp(bx, cx, grow), lerp(gy, cy, grow)];
      });
      drawRootList(stabs);
      if (r.state !== "grab" || grow < 0.6) return;
      // the coil: up out of the ground beside their feet, across their legs (rising), round the back (just its
      // edges show at their sides), across the chest and out over a shoulder to a sharp tip
      drawRootList([[x - 3, gy, x - 2, y + 9, 2, x - 4, gy - 2]]);
      const band = (xa, ya, xb, yb) => {
        for (let xx = xa; xx <= xb; xx++) {
          const yy = Math.round(ya + (yb - ya) * (xx - xa) / Math.max(1, xb - xa));
          px(xx, yy, 1, 1, ROOT.hi);
          px(xx, yy + 1, 1, 1, (xx - xa) % 3 === 1 ? ROOT.grain : ROOT.core);
          px(xx, yy + 2, 1, 1, ROOT.dark);
        }
      };
      const turn = (tx, ya, yb) => { for (let yy = Math.min(ya, yb); yy <= Math.max(ya, yb) + 2; yy++) px(tx, yy, 1, 1, yy % 2 ? ROOT.core : ROOT.edge); };
      band(x - 2, y + 9, x + 7, y + 7); turn(x + 8, y + 7, y + 5);
      turn(x - 3, y + 5, y + 3); band(x - 2, y + 5, x + 7, y + 3); turn(x + 8, y + 3, y + 1);
      drawRootList([[x + 8, y + 1, x + 4, y - 2, 2, x + 9, y - 2]]);
      // strain: cracks flickering where it's creaking tight, and bark dust when they struggle
      if (Math.floor(time * 6) % 3) { px(x + 1, y + 9, 1, 1, ROOT.crack); px(x + 5, y + 4, 1, 1, ROOT.crack); }
      if (r.jolt > 0) { px(x + 9, y + 3, 1, 1, ROOT.hi, 0.8); px(x - 4, y + 6, 1, 1, ROOT.hi, 0.7); }
      // sparks where the stabbing roots strike
      if (r.t > ROOTS.rise && thrust >= 1 && after % ROOTS.stabEvery < ROOTS.stabEvery * 0.6) {
        const sx = phase ? x + 7 : x - 2, sy = y + 4 + (phase ? 2 : 0);
        px(sx, sy, 1, 1, "#e2a6ff"); px(sx + (phase ? 1 : -1), sy - 1, 1, 1, "#ffffff", 0.8);
      }
      b.globalAlpha = 1;
      return;
    }
    // the last root: straight up out of the ground, through them, then sinking back
    if (!r.spike) return;
    const sx = r.spike.x - camX, gy = r.spike.gy, full = r.hitY - 4;
    const top = r.state === "impale" ? lerp(gy, full, Math.min(1, r.t / ROOTS.impaleRise))
      : r.t < ROOTS.linger ? full : lerp(full, gy, Math.min(1, (r.t - ROOTS.linger) / 0.3));
    if (gy - top < 2) return;
    drawRootList([[sx - 1, gy, sx + 1, top, 4, sx, (gy + top) / 2]]);
  }

  // Alone: a tangle of roots arching up out of the ground in front of the fire and back over the flames,
  // tips jabbing at it, holding it back (rising up, swaying a little, then sinking away when they let go)
  function drawRootWall(wall, level, camX, time) {
    const grow = wall.t < ROOTS.wallTime ? Math.min(1, wall.t / 0.3) : Math.max(0, 1 - (wall.t - ROOTS.wallTime) / 0.6);
    if (grow <= 0) return;
    const x = wall.x - camX + 10, gy = level.groundTop(wall.x + 10) ?? VIEW_H - 8;
    const list = [];
    for (let i = 0; i < 10; i++) {
      const bx = x + (i % 5) * 4, h = (34 + ((i * 29) % 50)) * grow, sway = Math.sin(time * 3 + i) * 1.5;
      list.push([bx, gy, bx - (12 + (i % 3) * 4) * grow + sway, gy - h, 4 - (i % 2), bx + 6 + (i % 2) * 4, gy - h * 0.7]);
    }
    drawRootList(list);
  }

  // ---- The enchanted forest's bouncy mushrooms ----

  const BOUNCY_LOOK = {
    cap: "#ff9a2e", hi: "#ffd08a", rim: "#ffe6b8", dark: "#c45a1e", gill: "#8a2a3a", spot: "#fff0d8", glow: "255,170,60",
    rot: { cap: "#a08a98", hi: "#bca6b4", rim: "#ccb8c4", dark: "#6a5466", spot: "#2a1a30" }, // (rotten: dull, with holes)
    stem: ["#efe4f2", "#c8b4d4", "#8a72a0"], // the twist's light streak, the stem, its shadow
  };

  // Giant orange mushrooms on long twisting stems coming up from far below: squashing and springing back
  // (the stem wobbling) when someone bounces; a rotten one wobbles after your bounce, then it's gone (for you)
  function drawBouncies(level, player, camX, time) {
    const px = (x, y, w, h, c, a = 1) => { b.globalAlpha = a; b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    const L0 = BOUNCY_LOOK;
    for (const m of level.bouncies) {
      const cx0 = level.bouncyX(m, level.time) - camX;
      if (cx0 < -40 || cx0 > VIEW_W + 40) continue;
      const rot = m.rotten ? player.rotState.get(m.id) : undefined, popped = rot !== undefined && rot >= BOUNCY.rotWobble; // (rot: seconds since this player bounced on a rotten one)
      const P = m.rotten ? { ...L0, ...L0.rot } : L0;
      const since = time - m.bouncedAt;
      const squash = !popped && since < BOUNCY.squash ? Math.round(2 * Math.sin(Math.PI * since / BOUNCY.squash)) : 0; // squashing down and springing back
      const wob = since < 0.8 ? Math.sin(since * 28) * 2.5 * (1 - since / 0.8) : 0; // the stem twanging after a bounce
      const shake = rot !== undefined && !popped ? (Math.floor(time * 40) % 2 ? 1 : -1) : 0; // a rotten one, about to go
      const cx = Math.round(cx0) + shake, w = BOUNCY.capW + squash * 2, capY = m.y + squash;
      // the glow round its cap, in steps
      if (!popped) for (let r = 4; r >= 1; r--) {
        const rx = w / 2 + r * 3, ry = 3 + r * 2.2;
        for (let yy = -Math.floor(ry); yy <= ry; yy++) { const half = Math.floor(rx * Math.sqrt(1 - (yy / ry) ** 2)); px(cx - half, capY + 3 + yy, half * 2, 1, `rgb(${L0.glow})`, m.rotten ? 0.03 : 0.07); }
      }
      // the stem: winding down in an S (at least two curves), a light streak twisting round it, swaying with its cap
      const top = capY + 5, len = VIEW_H + 4 - top, seed = m.seed;
      for (let yy = popped ? top + 3 : top; yy < VIEW_H + 4; yy++) {
        const d = (yy - top) / len, k = 1 - d;
        const curl = Math.sin(d * Math.PI * 2 * Math.max(1.2, len / 26) + seed) * (2 + d * 2.5);
        // (worked out from its exact position and rounded once, so a swaying stem doesn't flicker; its foot stays put)
        const sx = Math.round(m.x0 - camX + (level.bouncyX(m, level.time) - m.x0) * k * k + shake - 1 + curl - Math.sin(seed) * 2 * d + wob * k);
        const tw = Math.floor((yy + seed * 10) / 3) % 3;
        px(sx, yy, 3, 1, L0.stem[1]);
        px(sx + tw, yy, 1, 1, L0.stem[0]);
        px(sx + (tw + 2) % 3, yy, 1, 1, L0.stem[2]);
      }
      if (popped) { // just a torn stump of stem left
        const sx = Math.round(cx - 1 + Math.sin(seed) * 2);
        px(sx - 1, top + 2, 1, 1, L0.stem[2]); px(sx + 3, top + 2, 1, 1, L0.stem[2]); px(sx + 1, top + 1, 1, 1, L0.stem[1]);
        continue;
      }
      const h = squash ? 6 - squash : 6, droop = m.rotten;
      // the cap: wide and flat, a lighter rim, gills underneath, a few spots (rotten: holes and a drooping rim)
      px(cx - w / 2 + 3, capY, w - 6, 1, P.hi);
      px(cx - w / 2 + 1, capY + 1, w - 2, 1, P.cap);
      px(cx - w / 2, capY + 2, w, h - 3, P.cap);
      px(cx - w / 2, capY + h - 1, w, 1, P.rim);
      px(cx - w / 2 + 2, capY + h, w - 4, 1, L0.gill);
      px(cx - w / 2, capY + 2, 1, h - 3, P.dark);
      px(cx + w / 2 - 1, capY + 2, 1, h - 3, P.dark);
      if (droop) { px(cx - w / 2, capY + h, 2, 2, P.rim); px(cx + w / 2 - 2, capY + h, 2, 1, P.rim); }
      for (const [dx, dy] of [[-w / 4, 1], [2, 2], [w / 4, 1]]) px(cx + dx, capY + dy + 1, m.rotten ? 1 : 2, 1, P.spot);
      if (m.rotten) { px(cx - 2, capY + 3, 1, 1, P.spot); px(cx + w / 2 - 4, capY + 2, 1, 2, P.spot); }
      if (squash) { px(cx - w / 2 - 2, capY + 1, 1, 1, P.hi); px(cx + w / 2 + 1, capY + 1, 1, 1, P.hi); } // a springy twang
    }
    b.globalAlpha = 1;
  }

  // ---- The enchanted forest's alive trees ----

  // Just like a tree in the background (a twisting trunk, crooked branches, a lumpy canopy), but standing on
  // the course: it sways a little, and now and then a branch twitches
  function drawAliveTrees(level, camX, time) {
    const px = (c, x, y, w = 1, h = 1) => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    for (const tr of level.trees) {
      const tx = Math.round(tr.x - camX) - 2, gy = tr.gy;
      if (tx < -40 || tx > VIEW_W + 40) continue;
      const sway = Math.sin(time * 1.3 + tr.seed) * 2, twitch = Math.sin(time * 7 + tr.seed * 3) > 0.7 ? -2 : 0;
      for (let y = 28; y < gy; y++) { const k = (gy - y) / (gy - 28); px("#2c1640", tx + Math.round(Math.sin(y * 0.12 + tr.seed) * 3 + sway * k), y, 4, 1); }
      for (const [dx, len] of [[-3, 6], [5, 7]]) for (let k = 0; k < len; k++) px("#2c1640", tx + dx + Math.sign(dx) * k, gy - 1 + (k > 3 ? 1 : 0)); // roots spreading at its foot
      // (each branch grows out of the trunk where it actually is at that height, swaying with it)
      for (const [by, dir] of [[48, -1], [60, 1]]) {
        const bx = tx + Math.round(Math.sin(by * 0.12 + tr.seed) * 3 + sway * (gy - by) / (gy - 28)) + (dir > 0 ? 3 : 0);
        for (let k = 0; k < 10; k++) px("#2c1640", bx + dir * k, by - Math.round(k * 0.6) + (dir > 0 ? Math.round(twitch * k / 10) : 0), 2, 1);
      }
      for (let k = 0; k < 70; k++) {
        const a = hash(tr.seed, k) * Math.PI * 2, r = hash(k, tr.seed) * 18;
        px(k % 6 ? "#4a2470" : "#6a3a9a", Math.round(tx + 2 + sway + Math.cos(a) * r * 1.5), Math.round(28 + Math.sin(a) * r * 0.75), 3, 3);
      }
    }
  }

  // Where an alive tree strikes: the ground at its trunk bulges up, cracking, pebbles hopping on it, until the
  // root's tip pokes through and it bursts out (or, the first time, the grabbing root); whoever it's grabbed is
  // pulled down under the ground; then the root shakes as it sinks back in, earth crumbling off it into the
  // hole, and the loose earth is pushed back in and the hole fills over a moment (ALIVE_TREE.close)
  function drawTreeStrikes(level, camX, time) {
    const px = (c, x, y, a = 1, w = 1, h = 1) => { b.globalAlpha = a; b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    const A = ALIVE_TREE, ease = (k) => 1 - (1 - k) * (1 - k);
    const bit = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }; // (a fixed pattern of loose earth)
    const SOIL = "#2a1634", SOIL2 = "#3c2148", DARK = "#14081c", CRUMB = "#5a3a7e";
    for (const tr of level.trees) {
      const closing = tr.state === "idle" && tr.close !== undefined && tr.close < A.close;
      if (tr.state === "idle" && !closing) continue;
      const x = Math.round(tr.sx - camX), gy = tr.sgy;
      if (x < -30 || x > VIEW_W + 30) continue;
      if (tr.state === "crack") {
        // a mound of earth rising and spreading, shaking at the end, cracks splitting it, the root's tip through the top
        const k = Math.min(1, tr.t / tr.w), lift = Math.round(1 + 3 * k), W = (tr.grab ? 10 : 7) + Math.round(3 * k);
        const shake = k > 0.6 ? (Math.floor(time * 40) % 2 ? 1 : -1) : 0;
        for (let dx = -W; dx <= W; dx++) {
          const l = Math.round(lift * (1 - (dx / (W + 1)) ** 2));
          if (l <= 0) continue;
          const X = x + dx + shake;
          px(SOIL, X, gy - l, 1, 1, l + 2); px("#a24cf0", X, gy - l, 1, 1, 2); px("#7a2ec0", X, gy - l + 2);
          if (bit(dx) > 0.85) px("#e2a6ff", X, gy - l);
        }
        if (k > 0.35) for (const [cx, n] of [[-3, 3], [2, 4], [5, 2]]) for (let i = 0; i < Math.round(n * k); i++) px(DARK, x + cx + shake + (i % 2), gy - lift + 1 + i);
        if (k > 0.85) { px(ROOT.dark, x + shake, gy - lift - 1); px(ROOT.edge, x + shake, gy - lift - 2); } // the tip, pushing through
        for (let i = 0; i < 3; i++) px(i % 2 ? CRUMB : SOIL2, x - 6 + i * 6, gy - lift - 1 - Math.abs(Math.sin(time * 18 + i * 2)) * 3 * k); // pebbles hopping
        b.globalAlpha = 1;
        continue;
      }
      // The ragged hole it burst out of. Once the root's back in, the earth round it is pushed back in: the clods
      // and the slumped mound slide into the hole and drop in, the hole fills in from its edges, and the grass
      // grows back over the turned earth a pixel at a time (ALIVE_TREE.close). Nothing just fades away.
      const k = closing ? tr.close / A.close : 0, clamp01 = (v) => Math.max(0, Math.min(1, v)), easeIn = (v) => v * v;
      const R0 = tr.grab ? 8 : 6, R = Math.round(R0 * (1 - ease(clamp01((k - 0.35) / 0.4))));
      for (let dx = -R; dx <= R; dx++) px(DARK, x + dx, gy, 1, 1, Math.round((1 - Math.abs(dx) / (R + 1)) * 4));
      const st = tr.state === "strike" ? tr.t : 9, W = tr.grab ? 13 : 10;
      if (st < A.burst) { // the mound bursting: its two halves slumping outwards and flattening
        const f = st / A.burst, lift = Math.round(4 * (1 - f));
        for (let dx = -W; dx <= W; dx++) {
          if (Math.abs(dx) <= R) continue;
          const l = Math.round(lift * (1 - (dx / (W + 1)) ** 2));
          if (l <= 0) continue;
          const X = x + dx + Math.sign(dx) * Math.round(3 * f);
          px(SOIL, X, gy - l, 1, 1, l + 2); px("#a24cf0", X, gy - l, 1, 1, 2);
        }
      } else { // ...left lying as a low ridge of loose earth either side of the hole, pushed back in as it closes
        const push = easeIn(clamp01(k / 0.45));
        for (let dx = R0 + 1; dx <= R0 + 5; dx++) for (const side of [-1, 1]) {
          if (bit(dx * side + 50) < 0.3) continue;
          const d = R0 + (dx - R0) * (1 - push);
          if (closing && d <= R + 0.5) continue; // (dropped in)
          px(bit(dx * side) > 0.5 ? CRUMB : SOIL2, x + side * d, gy - 1);
        }
      }
      // clods of earth flung out as it burst, landing round the hole; as it closes they slide back and drop in
      for (let i = 0; i < 10; i++) {
        const vx = (bit(i + 1) - 0.5) * 2 * (40 + 50 * bit(i + 21)), vy = -(70 + 80 * bit(i + 41)), g = 520;
        const land = (-vy + Math.sqrt(vy * vy + 2 * g * 3)) / g, tt = Math.min(st, land); // (it comes back down just below where it left: on the ground)
        const lx = x + vx * tt, cy = gy - 4 + vy * tt + 0.5 * g * tt * tt, big = i % 4 === 0;
        const p = easeIn(clamp01((k - 0.2 * bit(i + 61)) / 0.3)), cx = lx + (x - lx) * p;
        if (st >= land && Math.abs(cx - x) <= Math.max(R, 1) - (closing ? 0 : 0.5)) continue; // (in the hole)
        px(i % 3 === 0 ? "#a24cf0" : i % 3 === 1 ? CRUMB : SOIL2, cx, Math.min(cy, gy - (big ? 2 : 1)), 1, big ? 2 : 1, big ? 2 : 1);
      }
      if (closing) {
        // the turned earth where the hole was, the grass growing back over it a pixel at a time
        for (let dx = -R0 - 1; dx <= R0 + 1; dx++) {
          if (Math.abs(dx) <= R || k > 0.55 + 0.45 * bit(dx + 11)) continue;
          px(bit(dx + 7) > 0.5 ? CRUMB : SOIL2, x + dx, gy, 1, 1, 2);
        }
        b.globalAlpha = 1;
        continue;
      }
      b.globalAlpha = 1;
      if (tr.state !== "strike") continue;
      const t = tr.t, A2 = A, caught = tr.caughtAt !== null;
      const grabEnd = caught ? tr.caughtAt + A2.flingTime + A2.wrapTime + A2.yankTime : 0;
      const holdEnd = Math.max(A2.rise + A2.hold, grabEnd);
      const up = t < A2.rise ? t / A2.rise : t < holdEnd ? 1 : Math.max(0, 1 - (t - holdEnd) / A2.sink);
      if (up <= 0) continue;
      const v = tr.victim;
      if (tr.grab && v) {
        // one thick root up from the trunk, holding them up in the air and coiled tight round them
        const vx = Math.round(v.x - camX), vy = v.y, wob = Math.sin(time * 50) * 1;
        drawRootList([[x - 2, gy + 2, x - 1 + wob, vy + HITBOX_H + 1, 6, x - 7, (gy + vy) / 2]]);
        const band = (xa, ya, xb, yb) => { for (let xx = xa; xx <= xb; xx++) { const yy = Math.round(ya + (yb - ya) * (xx - xa) / Math.max(1, xb - xa)); px("#776b82", xx, yy); px("#2f2934", xx, yy + 1); px("#1d1922", xx, yy + 2); } };
        band(vx - 2, vy + 9, vx + 7, vy + 6); band(vx - 2, vy + 5, vx + 7, vy + 2);
        px("#2f2934", vx - 3, vy + 3, 1, 1, 9); px("#2f2934", vx + 8, vy + 1, 1, 1, 9); // round the back
        drawRootList([[vx + 8, vy + 2, vx + 3, vy - 4, 2, vx + 10, vy - 3]]);               // its tip, over the head
        b.globalAlpha = 1;
      } else if (tr.grab && caught) {
        // (it went down into the dirt with them: nothing left sticking up)
      } else if (tr.grab) {
        drawRootList([[x - 2, gy + 2, x, gy - A2.tall * up, 6, x - 6, gy - A2.tall * up / 2]]); // (a thick one: missed)
      } else {
        const sinking = t >= holdEnd, wob = sinking ? Math.round(Math.sin(time * 60)) : 0, h = A2.tall * (sinking ? ease(up) : up);
        drawRootList([[x - 1 + wob, gy + 2, x + 1 + wob, gy - h, 4, x + wob, gy - h / 2]]);
      }
      if (t >= holdEnd && !(tr.grab && caught)) { // sinking back in: earth crumbling off it, falling into the hole
        const k = Math.min(1, (t - holdEnd) / A2.sink), h = A2.tall * ease(up);
        for (let i = 0; i < 6; i++) { const f = (k * 3 + i / 6) % 1; px(i % 2 ? CRUMB : SOIL2, x + (i % 2 ? 3 : -3) + (i % 3 - 1), Math.min(gy - 1, gy - h * (1 - f) - 2)); }
        b.globalAlpha = 1;
      }
      // the dirt they're yanked down into (in front of them)
      if (tr.grab && (v ? v.y > gy - HITBOX_H : caught && t < grabEnd + 0.8)) { px("#241038", x - 12, gy + 1, 1, 25, 14); px("#8a3ad0", x - 12, gy, 1, 25, 1); b.globalAlpha = 1; }
    }
  }

  // ---- Leave, the enchanted forest's walking tree ----

  const LEAVE_BARK = "#2c1640", LEAVE_GLOW = "#e2a6ff", LEAVE_LEAF = ["#7a2ec0", "#a24cf0", "#c080ff"];
  const LEAVE_FEET = [-16, -9, -2, 6, 14]; // (its five roots, from its trunk)

  // A root along a curve from (x0, y0) through (cx, cy) to (x1, y1): thick at its base, thinning to its tip, with glowing
  // thorns when it's about to strike. Anything below `floor` is in the ground, out of sight.
  function leaveRoot(x0, y0, cx, cy, x1, y1, thick, thorns, floor = Infinity) {
    const n = Math.max(6, Math.round(Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy)));
    for (let i = 0; i <= n; i++) {
      const u = i / n, x = (1 - u) ** 2 * x0 + 2 * u * (1 - u) * cx + u * u * x1, y = (1 - u) ** 2 * y0 + 2 * u * (1 - u) * cy + u * u * y1;
      if (y > floor) continue;
      const w = Math.max(1, Math.round(thick * (1 - u * 0.6)));
      P(LEAVE_BARK, x - w / 2, Math.min(y - w / 2, floor - w + 1), w, w);
      if (thorns && i % 4 === 2 && u < 0.9 && y < floor - 2) { P(LEAVE_GLOW, x + w / 2 + 1, y - 1); P(LEAVE_GLOW, x - w / 2 - 1, y + 1); }
    }
  }

  // ...the same, bowing out to one side by `bend` (its roots as legs)
  function leaveLeg(x0, y0, x1, y1, bend, thick) {
    leaveRoot(x0, y0, (x0 + x1) / 2 - (y1 - y0) * bend, (y0 + y1) / 2 + (x1 - x0) * bend, x1, y1, thick, false);
  }

  // Leave itself: a bare tree just like the ones in the background (their twisting trunk and two branches), walking on
  // five roots that lift, swing forward and slam down one at a time. For its attacks: its front roots curling up and
  // slamming down into the ground in front of it; a canopy of leaves that grows and is torn off a third at a time; its
  // branches shaking. (Drawn behind the ground, so its roots go into it.)
  function drawLeave(level, camX, time) {
    const E = LEAVE, ez = (k) => k * k * (3 - 2 * k), lerp = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
    for (const L of level.leaveTrees) {
      if (L.gy === null) continue;
      const x = L.x - camX, gy = Math.round(L.gy);
      if (x < -60 || x > VIEW_W + 60) continue;
      const bob = L.moving ? Math.round(Math.abs(Math.sin(L.walk * Math.PI))) : 0, base = gy - 8 - bob, top = gy - 70 - bob;
      const shaking = (L.state === "seeds" && L.t < E.shake) || (L.awake && L.wakeT < 0.6) || (L.state === "leaves" && E.volleys.some((at) => L.t > at - 0.15 && L.t < at + 0.1));
      const sx = (y) => x + Math.round(Math.sin((y - gy) * 0.12 + L.seed) * 3 + (shaking && gy - y > 36 ? Math.sin(time * 40 + y) * 1.5 : 0));
      // its roots, as legs (the ones up for an attack are drawn below)
      const raised = L.state === "roots" ? L.roots.map((r) => r.foot) : [];
      LEAVE_FEET.forEach((f, i) => {
        if (raised.includes(f)) return;
        const ph = (((L.walk - i / 5) % 1) + 1) % 1, lifting = L.moving && ph < 0.35, k = lifting ? Math.sin((ph / 0.35) * Math.PI) : 0;
        const fx = x + 2 + f + (lifting ? (ph / 0.35) * 5 - 2.5 : 0), fy = gy - k * 7;
        leaveLeg(x + 2 + f * 0.15, base, fx, fy, f < 0 ? 0.25 : -0.25, 3);
      });
      // the trunk and its two branches (the background trees' own)
      for (let y = top; y < base + 2; y++) P(LEAVE_BARK, sx(y), y, 4, 1);
      for (const [dy, dir] of [[48, -1], [36, 1]]) {
        const by = gy - dy - bob, bx = sx(by) + (dir > 0 ? 3 : 0);
        for (let k = 0; k < 10; k++) P(LEAVE_BARK, bx + dir * k + (shaking ? Math.round((Math.sin(time * 50 + k + by) * k) / 5) : 0), by - Math.round(k * 0.6), 2, 1);
      }
      // the leaves it grows for its leaf attack (each burst tears a third of them off: they're drawn flying from there on)
      if (L.state === "leaves") {
        const grown = Math.min(1, L.t / E.grow);
        for (let k = 0; k < E.perVolley * 3; k++) {
          if (hash(k, 11) > grown || L.t >= E.volleys[k % 3]) continue;
          const at = level.leaveLeaf(L, k);
          P(LEAVE_LEAF[k % 3], at.x - camX, at.y - bob, 3, 3);
          if (k % 9 === 0) P("#ffffff", at.x - camX + 1, at.y - bob, 1, 1, 0.6);
        }
      }
      // its front roots for the root attack: curling up beside it, held there, slammed down into the ground in front of it,
      // and pulled back out once its spikes are done
      if (L.state === "roots") {
        const u = L.t, slam = E.rootRise + E.rootHold + E.rootSlam, out = slam + E.glow + E.crack + E.spikeRise + E.spikeHold + E.spikeSink;
        for (const r of L.roots) {
          const bx = x + 2 + r.foot * 0.15, by = base, j = r.foot === 14 ? 1 : 0;
          const foot = [[bx + r.foot * 0.5, gy - 2], [bx + r.foot, gy]], up = [[bx + 6, by - 24], [bx + 4 + j * 8, by - 40 - j * 6]], down = [[bx + r.d * 0.55, by - 30], [bx + r.d, gy + 8]];
          let pose;
          if (u < E.rootRise) { const k = ez(u / E.rootRise); pose = [lerp(foot[0], up[0], k), lerp(foot[1], up[1], k)]; }
          else if (u < E.rootRise + E.rootHold) pose = [up[0], [up[1][0] + Math.sin(time * 30 + r.foot) * 0.6, up[1][1]]];
          else if (u < slam) { const k = ((u - E.rootRise - E.rootHold) / E.rootSlam) ** 2; pose = [lerp(up[0], down[0], k), lerp(up[1], down[1], k)]; } // (speeding up: all its weight)
          else if (u < out) pose = down;
          else { const k = ez(Math.min(1, (u - out) / E.rootsOut)); pose = [lerp(down[0], foot[0], k), lerp(down[1], foot[1], k)]; }
          leaveRoot(bx, by, pose[0][0], pose[0][1], pose[1][0], pose[1][1], 4, u > 0.2 && u < out, gy);
        }
      }
    }
  }

  // In front: the ground broken open where its roots went in, the glow racing underground, the cracks and spikes where
  // they strike, the leaves and seeds it's flung, and the root that's grabbed someone
  function drawLeaveFront(level, camX, time) {
    const E = LEAVE;
    for (const L of level.leaveTrees) {
      if (L.gy === null) continue;
      const gy = Math.round(L.gy);
      if (L.state === "roots") {
        const slam = E.rootRise + E.rootHold + E.rootSlam, out = slam + E.glow + E.crack + E.spikeRise + E.spikeHold + E.spikeSink + E.rootsOut * 0.5;
        for (const r of L.roots) {
          const ex = L.x + 2 + r.foot * 0.15 + r.d - camX;
          if (ex < -30 || ex > VIEW_W + 30 || L.t < slam) continue;
          if (L.t < out) { P("#120818", ex - 2, gy, 5, 2); P("#a24cf0", ex - 3, gy - 1); P("#a24cf0", ex + 3, gy - 1); } // (the earth broken open round it)
          if (L.t < slam + 0.4) { // clods of earth flying as it hits
            const k = (L.t - slam) / 0.4;
            for (let q = 0; q < 6; q++) { const vx = (q - 2.5) * 9, vy = 26 + hash(q, r.foot) * 20; P(q % 2 ? "#5a3a7e" : "#2a1634", ex + vx * k, Math.min(gy - 2, gy - 1 - vy * k + 60 * k * k), 2, 2, 1 - k * 0.6); }
          }
        }
      }
      for (const sp of L.spikes) {
        const x = sp.x - camX, sgy = Math.round(sp.gy);
        if (x < -60 || x > VIEW_W + 60) continue;
        if (sp.t < 0.06 && sp.from !== undefined) { // a glow racing there underground (just under the grass)
          const k = Math.min(1, (sp.t + E.glow) / E.glow), dir = Math.sign(sp.x - sp.from) || 1, gx = sp.from + (sp.x - sp.from) * k - camX;
          for (let q = 0; q < 10; q++) P(LEAVE_GLOW, gx - q * 4 * dir, sgy + 3, 3, 1, (1 - q / 10) * (sp.t < 0 ? 1 : 1 - sp.t / 0.06));
        }
        if (sp.t >= 0 && sp.t < E.crack) { // the ground there cracking, bulging and glowing
          const k = sp.t / E.crack, W = 4 + Math.round(3 * k);
          drawGlowAt("lilac", 1, x, sgy - 2, 0.25 + 0.5 * k);
          for (let dx = -W; dx <= W; dx++) {
            const l = Math.round((1 + 2 * k) * (1 - (dx / (W + 1)) ** 2));
            P("#2a1634", x + dx, sgy - l, 1, l + 1);
            P("#a24cf0", x + dx, sgy - l);
            if (k > 0.6 && Math.floor(time * 30) % 2) P(LEAVE_GLOW, x + dx, sgy - l, 1, 1, 0.6);
          }
        } else if (sp.t >= E.crack) { // the spike: up, held, sinking back in (shaking)
          const st = sp.t - E.crack, up = st < E.spikeRise ? st / E.spikeRise : st < E.spikeRise + E.spikeHold ? 1 : Math.max(0, 1 - (st - E.spikeRise - E.spikeHold) / E.spikeSink);
          P("#120818", x - 3, sgy, 7, 2);
          if (up <= 0) continue;
          const h = E.spikeTall * up, wob = st > E.spikeRise + E.spikeHold ? Math.round(Math.sin(time * 60)) : 0;
          leaveRoot(x - 1 + wob, sgy + 2, x + wob, sgy - h / 2, x + 1 + wob, sgy - h, 4, true, sgy);
        }
      }
      if (L.grab && L.grab.t < E.grabLift + 0.06) { // a root out of its front, coiled round whoever touched it
        const v = L.grab.v, bx = L.x + 4 - camX, vx = v.x - camX, vy = v.y;
        leaveRoot(bx, gy - 8, bx + 12, vy + HITBOX_H + 6, vx + HITBOX_W / 2, vy + HITBOX_H - 1, 4, true);
        for (const yy of [3, 7]) { P(LEAVE_BARK, vx - 2, vy + yy, HITBOX_W + 4, 2); P(LEAVE_GLOW, vx - 2, vy + yy, 1, 1); P(LEAVE_GLOW, vx + HITBOX_W + 1, vy + yy + 1, 1, 1); }
      }
    }
    // the leaves it's flung: tumbling (four frames: flat, tilted, edge-on, tilted the other way), fluttering as they fly
    for (const s of level.leafShots) {
      const u = s.t - s.delay, x = Math.round(s.x - camX);
      if (x < -6 || x > VIEW_W + 6) continue;
      const col = LEAVE_LEAF[s.k % 3];
      if (u < 0) { P(col, x, s.y, 3, 3); continue; } // (still on its branch)
      const y = Math.round(s.y + (u > E.gather ? Math.sin(u * 13 + s.k) : 0)), f = Math.floor(time * 16 + s.k * 1.7) % 4;
      P("#5a2290", x - 3, y + 1, 2, 1, 0.35);
      if (f === 0) { P(col, x, y, 3, 2); if (s.k % 4 === 0) P("#ffffff", x + 2, y, 1, 1, 0.8); }
      else if (f === 1) { P(col, x, y + 1, 2, 1); P(col, x + 1, y, 2, 1); }
      else if (f === 2) P(col, x + 1, y - 1, 1, 3);
      else { P(col, x, y, 2, 1); P(col, x + 1, y + 1, 2, 1); }
    }
    // its seeds, in the air, then lying glowing on the ground until they sprout
    for (const s of level.leaveSeeds) {
      const x = Math.round(s.x - camX), y = Math.round(s.y);
      if (x < -6 || x > VIEW_W + 6) continue;
      if (s.t >= E.seedFlight) drawGlowAt("lilac", 1, x, y, 0.45 + 0.35 * Math.sin(time * 12));
      P("#c080ff", x - 1, y - 1, 3, 3);
      P("#ffffff", x - 1, y - 1);
      P("#5a2290", x + 1, y + 1);
    }
  }

  // ---- The enchanted forest's Mushroom Lobbers ----

  // Leaning toward whoever it's after, squashed down flat for a moment each time it spits, a soft glow round
  // its purple pore and a little spore dust drifting up out of it
  function drawLobbers(level, camX, time) {
    for (const lb of level.lobbers) {
      const firing = lb.squash < (lb.dark ? LOBBER.dark.squash : LOBBER.squash), look = lb.dark ? sprites.darkLobber : sprites.lobber, img = firing ? look.fire : look.rest;
      const x = Math.round(lb.x - camX - img.width / 2), y = lb.gy - img.height;
      if (x > VIEW_W + 10 || x + img.width < -10) continue;
      if (growingFrom(lb, time, x, img.width, () => b.drawImage(img, 0, 0), img.height)) continue; // (one of Leave's, still growing)
      if (lb.withering >= 0) { drawWither(LOBBER_REST_ROWS, DARK_LOBBER_PALETTE, x, lb.gy, lb.withering / LOBBER.dark.wither); continue; }
      const poreX = lb.x - camX + lb.dir * (firing ? 6 : 2), poreY = y + 2.5;
      drawGlowAt(lb.dark ? "blue" : "lilac", firing ? 1 : 0, poreX, poreY, firing ? 0.7 : 0.45);
      if (lb.dir > 0) b.drawImage(img, x, y);
      else { b.save(); b.translate(x + img.width, y); b.scale(-1, 1); b.drawImage(img, 0, 0); b.restore(); }
      for (let k = 0; k < 3; k++) { // spore dust, up and out of the pore
        const u = (time * 0.6 + k / 3 + lb.seed) % 1;
        b.globalAlpha = 0.7 * (1 - u);
        b.fillStyle = "#e8d0f8";
        b.fillRect(Math.round(poreX + lb.dir * (1 + u * 6 + k)), Math.round(poreY - 2 - u * 8), 1, 1);
      }
      b.globalAlpha = 1;
    }
  }

  // A Spore Lobber dying (k: 0..1, design B): it swells up, then bursts in a puff of its own dark spores that drift up
  // and fade, its stalk left to sink into the ground
  function drawWither(rows, pal, x, gy, k) {
    const h = rows.length, w = rows[0].length, cap = 13; // (rows above this are its cap)
    if (k < 0.3) { // swelling
      const sw = 1 + k * 0.6;
      rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== ".") P(pal[ch], x + w / 2 + (i - w / 2) * sw, gy - (h - j) * (j < cap ? sw : 1)); }));
      return;
    }
    const u = (k - 0.3) / 0.7;
    rows.forEach((r, j) => [...r].forEach((ch, i) => { // the stalk, sinking
      const y = gy - (h - j) + Math.round(u * 8);
      if (ch !== "." && j >= cap && y < gy) P(pal[ch], x + i, y, 1, 1, 1 - u);
    }));
    for (let q = 0; q < 40; q++) { // the puff of spores
      const a = hash(q, 1) * Math.PI * 2, d = 4 + u * 22 * hash(q, 4);
      P(q % 3 ? pal.b : pal.R, x + w / 2 + Math.cos(a) * d, gy - 14 + Math.sin(a) * d * 0.6 - u * 10, 1, 1, 1 - u);
    }
  }

  // The little mushrooms in the air, turned to follow their arc (cap first: tipping up as they climb, over the
  // top, then nose down as they drop)
  function drawLobShots(level, camX) {
    for (const s of level.lobShots) {
      const x = s.x - camX;
      if (x < -8 || x > VIEW_W + 8) continue;
      drawGlowAt(s.kind, 0, x, s.y, 0.6);
      b.save();
      b.translate(Math.round(x), Math.round(s.y));
      b.rotate(Math.atan2(s.vy, s.vx) + Math.PI / 2);
      b.drawImage(sprites.lobShots[s.kind], -2, -2);
      b.restore();
    }
  }

  function drawPlatforms(level, player, camX, time) {
    for (const p of level.platforms) {
      if (p.kind === "log" || p.kind === "flood" || p.kind === "float" || p.kind === "bridge") continue; // (drawn with their river, the flood, their floating shooter, or the magic under someone's feet: drawBridgeMagic)
      const sx = Math.round(p.x - camX);
      if (sx > VIEW_W || sx + p.w < 0) continue;

      let y = p.y;
      let shake = 0;
      let crack = 0;
      if (p.kind === "fall") {
        const top = player.platformTop(p);
        if (top === null) continue;
        y = top;
        const s = player.fallState.get(p.id);
        if (s && s.snap) {
          // a rotten branch: cracks spread as you stand on it, and it creaks and shakes just before it snaps
          crack = s.on / FOREST.branchHold;
          if (player.standingOn === p && s.on > FOREST.branchHold - FOREST.branchCreak) shake = Math.floor(time * 50) % 2 ? 1 : -1;
        } else if (s && s.t < FALLING.shakeTime) shake = Math.floor(time * 40) % 2 ? 1 : -1;
      }
      if (forestAt(level, p.x + p.w / 2)) { drawForestPlatform(p.kind, sx + shake, Math.round(y), p.w, time, crack); continue; }
      if (ruinsAt(level, p.x + p.w / 2) || p.elec) { drawRuinsPlatform(p.kind, sx + shake, Math.round(y), p.w, time, p.elec ? level.elecState(p, level.time) : null); continue; }
      const colors = {
        static: ["#e8b37a", "#a0663a", "#6e4325"],
        move: ["#dfe9f2", "#7a8fa6", "#4d5d70"],
        fall: ["#f0d29a", "#c9a26b", "#7a5a2a"],
      }[p.kind];
      const x = sx + shake;
      const sy = Math.round(y);

      b.fillStyle = colors[1];
      b.fillRect(x, sy, p.w, 5);
      b.fillStyle = colors[0];
      b.fillRect(x, sy, p.w, 1);
      b.fillStyle = colors[2];
      b.fillRect(x, sy + 4, p.w, 1);
      for (let px = 0; px < p.w; px += 8) {
        if (p.kind === "static") b.fillRect(x + px, sy + 1, 1, 3);     // plank edges
        if (p.kind === "move") b.fillRect(x + px + 2, sy + 2, 1, 1);   // rivets
        if (p.kind === "fall") {                                       // cracks
          b.fillRect(x + px + 3, sy + 1, 1, 2);
          b.fillRect(x + px + 4, sy + 3, 1, 1);
        }
      }
    }
  }

  function drawPortal(x, y, outer, inner, time, dark = "#1b2a4a") {
    for (let r = 0; r < 16; r++) {
      const half = Math.round(4 * Math.sqrt(1 - ((r - 7.5) / 8) ** 2));
      b.fillStyle = outer;
      b.fillRect(x + 4 - half, y + r, half * 2, 1);
      if (half > 1) {
        b.fillStyle = dark;
        b.fillRect(x + 5 - half, y + r, half * 2 - 2, 1);
      }
    }
    b.fillStyle = inner;
    for (let k = 0; k < 3; k++) {
      const sy = (Math.floor(time * 20) + k * 5) % 12;
      b.fillRect(x + 3 + (k % 2), y + 2 + sy, 1, 1);
    }
  }

  function drawPortals(level, camX, time) {
    for (const p of level.portals) {
      const sx = Math.round(p.x - camX);
      if (sx > -10 && sx < VIEW_W) {
        if (forestAt(level, p.x)) drawPortal(sx, p.y, "#3ad0c0", "#b0fff0", time, "#2a0e38"); // (in the forest: teal in, pink out)
        else drawPortal(sx, p.y, "#3fa9f5", "#a6e1ff", time);
      }
    }
    for (const e of level.exits) {
      const sx = Math.round(e.x - camX);
      if (sx > -10 && sx < VIEW_W) {
        if (forestAt(level, e.x)) drawPortal(sx, e.y, "#ff6ad5", "#ffd0f0", time, "#2a0e38");
        else drawPortal(sx, e.y, "#ff8c1a", "#ffd27a", time);
      }
    }
  }

  function drawOrbs(level, camX, time, viewer) {
    for (const o of level.orbs) {
      if (o.used) continue;
      const sx = Math.round(o.x - camX);
      if (sx < -10 || sx > VIEW_W) continue;
      const bob = o.sand ? 0 : Math.round(Math.sin(time * 3 + o.x) * 1.5); // (one in a sandstorm bobs in the wind already)
      if (o.sand) for (let k = 1; k <= 4; k++) P(k % 2 ? "#e8c890" : "#c8a060", sx + 9 + k * 3, o.y + 2 + ((k * 3 + Math.floor(time * 12)) % 5), 2, 1, 0.8 - k * 0.15); // (sand streaming off it)
      if (Math.floor(time * 4) % 2) {
        const ability = o.kind === "zap" || o.kind === "hand" || o.kind === "wind" || o.kind === "drone" || o.kind === "firehawk" || o.kind === "snowball" || o.kind === "monkey" || o.kind === "mushroom" || o.kind === "laser";
        b.fillStyle = o.purple ? "rgba(215, 160, 255, 0.55)" : ability ? "rgba(170, 225, 255, 0.5)" : "rgba(255, 240, 150, 0.5)";
        b.fillRect(sx - 1, o.y + bob + 1, 10, 6);
        b.fillRect(sx + 1, o.y + bob - 1, 6, 10);
      }
      const sprite = { blackout: sprites.blackoutOrb, freeze: sprites.freezeOrb, dash: sprites.dashOrb, zap: sprites.zapOrb, hand: sprites.handOrb, wind: sprites.windOrb, drone: sprites.droneOrb, sandstorm: sprites.sandOrb, firehawk: sprites.hawkOrb, snowstorm: sprites.stormOrb, snowball: sprites.snowballOrb, monsoon: sprites.monsoonOrb, monkey: sprites.monkeyOrb, portalgun: sprites.portalGunOrb, grapple: sprites.grappleOrb, vine: sprites.vineOrb }[o.kind] || sprites.orb;
      if (o.kind === "wind") drawOrbWisps(sx, o.y + bob, time + o.x);
      if (o.kind === "reverse") { drawReverseOrb(sx - 2, o.y + bob - 2, time); continue; } // (12 x 12, its spiral spinning)
      if (o.kind === "mushroom" || o.kind === "laser") { b.drawImage(o.kind === "laser" ? sprites.laserOrb : sprites.mushroomOrb, sx - 2, o.y + bob - 2); continue; } // (12 x 12: a little bigger)
      b.drawImage(sprite, sx, o.y + bob);
    }
  }

  // The forest's reverse orb (design P3): a 12 x 12 gold coin with a purple spiral line on it, spinning like the one over a
  // reversed runner's head
  function drawReverseOrb(x, y, time) {
    for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) {
      const dx = i - 5.5, dy = j - 5.5, d = Math.hypot(dx, dy);
      if (d > 6.1) continue;
      let col = d > 5 ? "#b8860b" : "#ffd23f";
      if (d <= 5) {
        const a = Math.atan2(dy, dx) + time * 5, band = ((a / (Math.PI * 2) + d * 0.3) % 1 + 1) % 1;
        if (band < 0.36) col = d < 1.2 ? "#9a4ae0" : "#5a2290";
      }
      P(col, x + i, y + j);
    }
  }

  // White wind wisps that keep blowing off the back of a wind dash orb
  function drawOrbWisps(sx, y, time) {
    b.fillStyle = "#ffffff";
    for (let k = 0; k < 3; k++) {
      const t = (time * 1.6 + k / 3) % 1;          // each wisp drifts left and fades
      const len = 2 + Math.round(3 * (1 - t));
      b.globalAlpha = 0.85 * (1 - t);
      b.fillRect(Math.round(sx - 1 - t * 9 - len), y + 2 + ((k * 2) % 5), len, 1);
    }
    b.globalAlpha = 1;
  }

  // Charging glow while hanging before a dash, and after-images + speed lines during it
  function drawDashEffects(p, camX, time) {
    const x = Math.round(p.x - camX);
    const y = Math.round(p.y);
    if (p.windTime > 0) {
      // Wind dash: a faint white after-image and quick gusts streaming off behind you
      const d = p.windDir;
      const back = d > 0 ? x - 1 : x + HITBOX_W + 1;   // the side the wind trails from
      const frame = sprites.runners[p.palette.name].jump;
      b.globalAlpha = 0.25;
      if (d > 0) b.drawImage(frame, x - 1 - 6, y - 1);
      else {
        b.save();
        b.translate(x + 7 + 6, y - 1);
        b.scale(-1, 1);
        b.drawImage(frame, 0, 0);
        b.restore();
      }
      b.fillStyle = "#ffffff";
      for (let k = 0; k < 5; k++) {
        const t = hash(k, Math.floor(time * 40));
        const len = 6 + Math.round(t * 10);
        b.globalAlpha = 0.5 + 0.4 * t;
        const ly = y + 1 + ((k * 7 + Math.floor(time * 60)) % 11);
        b.fillRect(d > 0 ? back - len - Math.round(t * 4) : back + Math.round(t * 4), ly, len, 1);
      }
      // little curls at the tips of the gust
      b.globalAlpha = 0.7;
      const cx = d > 0 ? back - 14 : back + 14;
      b.fillRect(cx, y + 3, 2, 1);
      b.fillRect(cx - d, y + 4, 1, 1);
      b.fillRect(cx, y + 5, 2, 1);
      b.globalAlpha = 1;
      return;
    }
    if (p.dashHold > 0) {
      // A ring that shrinks in as the launch gets closer
      const r = 3 + Math.round(10 * (p.dashHold / DASH.hold));
      b.fillStyle = "rgba(255, 210, 63, 0.8)";
      for (let k = 0; k < 8; k++) {
        const a = time * 6 + (k * Math.PI) / 4;
        b.fillRect(Math.round(x + 3 + Math.cos(a) * r), Math.round(y + 5 + Math.sin(a) * r), 1, 1);
      }
    } else if (p.dashTime > 0) {
      const frame = sprites.runners[p.palette.name].jump;
      for (let k = 3; k >= 1; k--) {
        b.globalAlpha = 0.12 * (4 - k);
        b.drawImage(frame, x - 1 - k * 7, y - 1);
      }
      b.globalAlpha = 1;
      b.fillStyle = "rgba(255, 255, 255, 0.8)";
      for (let k = 0; k < 4; k++) {
        const ly = y + 1 + ((k * 3 + Math.floor(time * 30)) % 10);
        b.fillRect(x - 30 + ((k * 11) % 12), ly, 10, 1);
      }
    }
  }

  // ---- Spike shooters ----

  function drawShooters(level, camX, time) {
    for (const s of level.shooters) {
      const sx = s.x - camX;
      if (s.eye) { if (sx > -EYE.reach && sx < VIEW_W + EYE.reach) drawEyeStone(s, level, camX, time); continue; } // (the ruins' laser eye-stone)
      if (sx < -SHOOTER.range - 8 || sx > VIEW_W + SHOOTER.range + 8) continue;
      const forest = forestAt(level, s.x);
      for (const spike of level.shooterSpikes(s, time)) drawFlyingSpike(spike.x - camX, spike.y, spike.dx, spike.dy, forest);
      drawShooterBlock(s, Math.round(sx), level.shooterCharge(s, time), time, forest);
    }
  }

  // A stone block with a nozzle on each corner and a core that glows red before it fires
  // (in the forest: a mossy hollow stump with thorns at its corners, glowing pink inside)
  function drawShooterBlock(s, cx, charge, time, forest) {
    const shake = charge > 0.3 ? (Math.floor(time * 50) % 2 ? 1 : -1) : 0;
    const x = cx - 4 + shake;
    const y = s.row * TILE;
    if (forest) {
      if (charge > 0) drawGlowAt("pink", 2, x + 4, y + 4, charge);
      if (s.float) {
        // floating by magic: a faint glow and sparkles drifting down from under it
        drawGlowAt("pink", 1, x + 4, y + 10, 0.35);
        for (let k = 0; k < 3; k++) {
          const t = (time * 0.8 + k / 3 + s.x0 * 0.01) % 1;
          b.fillStyle = k % 2 ? "#ff9af0" : "#d9a3ff";
          b.globalAlpha = 1 - t;
          b.fillRect(x + 1 + ((k * 3 + Math.floor(s.x0)) % 6), y + 9 + Math.round(t * 6), 1, 1);
        }
        b.globalAlpha = 1;
      }
      b.fillStyle = "#2c1640";
      b.fillRect(x, y, 8, 8);
      b.fillStyle = "#4a2468";
      b.fillRect(x + 1, y + 1, 6, 6);
      b.fillStyle = "#8a5ab0";
      b.fillRect(x + 1, y + 1, 6, 1);
      b.fillRect(x + 1, y + 1, 1, 6);
      b.fillStyle = "#a24cf0";
      b.fillRect(x, y, 8, 1); // moss on top
      b.fillStyle = "#ff7ae0";
      for (const [dx, dy] of SHOOTER_DIRS) b.fillRect(x + (dx > 0 ? 7 : 0) + dx, y + (dy > 0 ? 7 : 0) + dy, 1, 1);
      b.fillStyle = "#1e0f26";
      b.fillRect(x + 2, y + 2, 4, 4); // the hollow...
      b.fillStyle = `rgb(${Math.round(90 + 165 * charge)}, ${Math.round(30 + 90 * charge)}, ${Math.round(110 + 110 * charge)})`;
      b.fillRect(x + 3, y + 3, 2, 2); // ...and the glow deep inside
      return;
    }
    b.fillStyle = "#3a3d44";
    b.fillRect(x, y, 8, 8);
    b.fillStyle = "#6b707a";
    b.fillRect(x + 1, y + 1, 6, 6);
    b.fillStyle = "#8a8f99";
    b.fillRect(x + 1, y + 1, 6, 1);
    b.fillRect(x + 1, y + 1, 1, 6);
    // nozzles poking out of each corner
    b.fillStyle = "#cfd4dc";
    for (const [dx, dy] of SHOOTER_DIRS) b.fillRect(x + (dx > 0 ? 7 : 0) + dx, y + (dy > 0 ? 7 : 0) + dy, 1, 1);
    // core: dark red at rest, glowing orange-red while charging
    const glow = Math.round(80 + 175 * charge);
    b.fillStyle = `rgb(${glow}, ${Math.round(30 + 90 * charge)}, 30)`;
    b.fillRect(x + 3, y + 3, 2, 2);
    if (charge > 0) {
      b.fillStyle = `rgba(255, 120, 40, ${0.35 * charge})`;
      b.fillRect(x - 2, y - 2, 12, 12);
    }
  }

  // A metal spike flying diagonally: a 2-pixel-thick shaft with a dark edge and a bright point
  // (in the forest: a purple thorn with a glowing tip)
  function drawFlyingSpike(x, y, dx, dy, forest) {
    const tx = Math.round(x);
    const ty = Math.round(y);
    for (let k = 5; k >= 1; k--) {
      b.fillStyle = forest ? "#2a0e38" : "#3a3d44"; // dark edge so it shows against the sky and the grass
      b.fillRect(tx - k * dx, ty - (k - 1) * dy, 1, 1);
      b.fillStyle = forest ? (k > 3 ? "#8a3ab0" : "#c070f0") : k > 3 ? "#7d828c" : "#b8bdc6";
      b.fillRect(tx - k * dx, ty - k * dy, 1, 1);
    }
    b.fillStyle = forest ? "#ffd0f4" : "#ffffff";
    b.fillRect(tx, ty, 1, 1);
  }

  // ---- Lightning ----

  // The bolt is redrawn with a new random zigzag 25 times a second so it crackles.
  // hash() keeps the shape the same in both halves of the screen at the same moment.
  function drawBolt(bolt, level, camX, time) {
    const tail = bolt.x - bolt.dir * ZAP.length;
    const left = Math.min(tail, bolt.x) - camX;
    if (left > VIEW_W + 4 || left + ZAP.length < -4) return; // not in this view
    const tick = Math.floor(time * 25);

    // Points along the bolt, following the ground, each nudged up or down at random
    const pts = [];
    for (let k = 0; k <= ZAP.length; k += 4) {
      const wx = bolt.x - bolt.dir * k;
      const ground = level.groundTop(wx);
      const baseY = ground === null ? bolt.y : ground - ZAP.height;
      const jitter = k === 0 ? 0 : Math.round((hash(bolt.id * 31 + k, tick) - 0.5) * 7);
      pts.push({ x: Math.round(wx - camX), y: Math.round(baseY) + jitter });
    }
    const fade = Math.max(0, 1 - bolt.traveled / ZAP.range);

    // Deep purple edge (so it stands out against the sky), electric blue glow, white-hot core
    pixelPath(pts, `rgba(70, 30, 160, ${0.6 * fade})`, 2);
    pixelPath(pts, `rgba(40, 170, 255, ${0.95 * fade})`, 1);
    pixelPath(pts, Math.floor(time * 30) % 3 ? "#ffffff" : "#d8f6ff", 0);

    // Two little forks branching off
    for (let f = 0; f < 2; f++) {
      const p = pts[1 + Math.floor(hash(bolt.id + f * 7, tick) * (pts.length - 2))];
      const up = hash(bolt.id + f, tick + 3) < 0.5 ? -1 : 1;
      const back = -bolt.dir;
      const fork = [p, { x: p.x + back * 3, y: p.y + up * 3 }, { x: p.x + back * 5, y: p.y + up * 6 }];
      pixelPath(fork, `rgba(40, 170, 255, ${0.9 * fade})`, 0);
    }

    // Blazing head with sparks flying off it
    const head = pts[0];
    b.fillStyle = `rgba(70, 30, 160, ${0.45 * fade})`;
    b.fillRect(head.x - 4, head.y - 4, 9, 9);
    b.fillStyle = `rgba(40, 170, 255, ${0.8 * fade})`;
    b.fillRect(head.x - 2, head.y - 2, 5, 5);
    b.fillStyle = "#ffffff";
    b.fillRect(head.x - 1, head.y - 1, 3, 3);
    for (let s = 0; s < 4; s++) {
      const sx = head.x + Math.round((hash(bolt.id + s * 3, tick) - 0.5) * 12);
      const sy = head.y + Math.round((hash(bolt.id + s * 5, tick + 1) - 0.5) * 10);
      b.fillStyle = s % 2 ? "#fff27a" : "#28aaff";
      b.fillRect(sx, sy, 1, 1);
    }
  }

  // Draws a pixel-sharp line through the points; `thick` adds rows above and below
  function pixelPath(pts, color, thick) {
    b.fillStyle = color;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const c = pts[i];
      const steps = Math.max(Math.abs(c.x - a.x), Math.abs(c.y - a.y), 1);
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(a.x + ((c.x - a.x) * s) / steps);
        const y = Math.round(a.y + ((c.y - a.y) * s) / steps);
        b.fillRect(x, y - thick, 1, 1 + thick * 2);
      }
    }
  }

  // Flashing warning at the edge of the screen when a bolt is coming at you from off-screen
  function drawBoltWarnings(world, player, camX) {
    if (Math.floor(world.time * 8) % 2) return;
    for (const bolt of world.bolts) {
      if (world.players[bolt.owner] === player) continue;
      const sx = bolt.x - camX;
      const coming = (bolt.dir > 0 && sx < 0 && sx > -260) || (bolt.dir < 0 && sx > VIEW_W && sx < VIEW_W + 260);
      if (!coming) continue;
      const y = Math.round(Math.min(VIEW_H - 8, Math.max(8, bolt.y)));
      const x = bolt.dir > 0 ? 2 : VIEW_W - 9;
      // a little lightning symbol
      b.fillStyle = "#ffd23f";
      [[4, -4], [3, -3], [2, -2], [3, -1], [4, -1], [5, -1], [4, 0], [3, 1], [2, 2]].forEach(([dx, dy]) =>
        b.fillRect(x + (bolt.dir > 0 ? dx : 7 - dx), y + dy, 1, 1));
      b.fillStyle = "rgba(255, 210, 63, 0.35)";
      b.fillRect(bolt.dir > 0 ? 0 : VIEW_W - 3, y - 6, 3, 12);
    }
  }

  // Little sparks dancing around a runner who is holding a lightning shot
  function drawCrackle(p, camX, time) {
    const tick = Math.floor(time * 20);
    const cx = Math.round(p.x - camX) + HITBOX_W / 2;
    const cy = Math.round(p.y) + HITBOX_H / 2;
    for (let k = 0; k < 4; k++) {
      const a = hash(k, tick) * Math.PI * 2;
      const r = 6 + hash(k + 9, tick) * 3;
      b.fillStyle = {
        hand: ["#ffffff", "#c9a3ff", "#9b5de5", "#c9a3ff"],
        wind: ["#ffffff", "#e8f4ff", "#ffffff", "#cfe3f5"],
        drone: ["#ffffff", "#4fc0ff", "#c9d4df", "#4fc0ff"],
        zap: ["#ffffff", "#28aaff", "#5a2bd0", "#28aaff"],
        firehawk: ["#fff3b0", "#ff7a1a", "#ffd23f", "#c8301a"],
        snowball: ["#ffffff", "#a8e0ff", "#ffffff", "#6cc4f0"],
        monkey: ["#e8c090", "#7a4a2a", "#c8946a", "#4a2a14"],
        portalgun: ["#5ff0d0", "#b04bff", "#ffffff", "#7b3fd0"],
        grapple: ["#ffffff", "#d9a3ff", "#b04bff", "#d9a3ff"],
        roots: ["#a898b8", "#2f2934", "#a060ff", "#776b82"],
        mushroom: ["#ff6a7a", "#6ab8ff", "#9aff6a", "#ff9af0"], // (the four mushrooms it could be)
        laser: ["#7af0d8", "#2fbfa8", "#ffffff", "#eafff8"],
      }[p.power][k];
      b.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1);
    }
  }

  // ---- Missiles ----

  function drawMissile(m, world, camX) {
    const time = world.time;
    const img = m.striped ? sprites.missileStriped : sprites.missile;
    let x = m.x - camX;
    let y = m.y;
    let angle = m.angle;
    let scale = 1;
    let alpha = 1;

    if (m.state === "approach") {
      // Zooming in from far away: tiny and faded at first, growing as it gets close
      scale = m.scale;
      alpha = 0.35 + 0.65 * ((m.scale - 0.15) / 0.85);
    }
    // Smoke trail from the zoom-in: thin far away, thicker as the missile gets closer
    if (m.smoke && m.smoke.length) {
      const baseX = m.state === "approach" ? m.anchor.x : m.smokeAnchorX;
      for (const puff of m.smoke) {
        const age = time - puff.t;
        const fade = Math.max(0, 1 - age / 1.6);
        if (fade <= 0) continue;
        const px = baseX + puff.rx - Math.cos(m.state === "approach" ? angle : Math.atan2(m.oy - m.sy, m.ox - m.sx)) * 9 * puff.s - camX;
        const py = puff.y - Math.sin(m.state === "approach" ? angle : Math.atan2(m.oy - m.sy, m.ox - m.sx)) * 9 * puff.s;
        const size = Math.max(1, Math.round(1 + puff.s * 2.5 + age * 2)); // grows with the missile, and spreads as it drifts
        b.fillStyle = `rgba(${age < 0.15 ? "255, 244, 214" : "235, 238, 245"}, ${0.75 * fade})`;
        b.fillRect(Math.round(px - size / 2), Math.round(py - size / 2 - age * 3), size, size);
      }
    }

    // A glint where it first appears, like sunlight catching it far away
    if (m.state === "approach" && m.t < 0.45) {
      const k = Math.sin((Math.PI * m.t) / 0.45);
      const gx = Math.round(m.anchor.x + m.sx - camX);
      const gy = Math.round(m.sy);
      const arm = Math.round(2 + 7 * k);
      const diag = Math.round(1 + 3 * k);
      b.fillStyle = `rgba(255, 250, 200, ${0.35 * k})`;
      b.fillRect(gx - 3, gy - 3, 7, 7);
      b.fillStyle = "#ffd23f";
      b.fillRect(gx - arm, gy, arm * 2 + 1, 1);
      b.fillRect(gx, gy - arm, 1, arm * 2 + 1);
      b.fillStyle = "#fff6c8";
      for (let d = 1; d <= diag; d++) {
        b.fillRect(gx + d, gy + d, 1, 1); b.fillRect(gx - d, gy - d, 1, 1);
        b.fillRect(gx + d, gy - d, 1, 1); b.fillRect(gx - d, gy + d, 1, 1);
      }
      b.fillStyle = "#ffffff";
      b.fillRect(gx - 1, gy - 1, 3, 3);
    }

    if (x < -40 || x > VIEW_W + 40) return;

    if (m.state === "boom") return drawExplosion(x, y, m.t);

    // Smoke trail behind it while it flies
    if (m.state === "fly") {
      for (const p of m.trail) {
        const age = time - p.t;
        const fade = Math.max(0, 1 - age * 4);
        if (fade <= 0) continue;
        b.fillStyle = `rgba(150, 150, 160, ${0.6 * fade})`;
        const s = age < 0.08 ? 1 : 2;
        b.fillRect(Math.round(p.x - Math.cos(angle) * 9 - camX), Math.round(p.y - Math.sin(angle) * 9), s, s);
      }
    }

    // Lock-on: a bold flashing red target on the player and a dotted line showing where it'll fly
    if (m.state === "lock" && m.target && m.aim) {
      const on = Math.floor(time * 12) % 2 === 0;
      const tx = Math.round(m.target.x + HITBOX_W / 2 - camX);
      const ty = Math.round(m.target.y + HITBOX_H / 2);
      const red = on ? "#ff2a35" : "#b8131d";
      // aim line: always shown, pulsing
      const ax = m.aim.x - camX;
      const len = Math.hypot(ax - x, m.aim.y - y);
      for (let d = 10; d < len; d += 4) {
        b.fillStyle = (Math.floor(d / 4 + time * 20) % 2) ? red : "#ffffff";
        b.fillRect(Math.round(x + ((ax - x) * d) / len), Math.round(y + ((m.aim.y - y) * d) / len), 2, 2);
      }
      // target: shrinking corner brackets + a rotating ring of dots
      const r = Math.round(12 - 4 * Math.min(1, m.t / MISSILE.lock));
      b.fillStyle = red;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        b.fillRect(tx + sx * r - (sx > 0 ? 2 : 0), ty + sy * r - (sy > 0 ? 0 : 0), 3, 1);
        b.fillRect(tx + sx * r - (sx > 0 ? 0 : 0), ty + sy * r - (sy > 0 ? 2 : 0), 1, 3);
      }
      for (let k = 0; k < 8; k++) {
        const a = time * 4 + (k * Math.PI) / 4;
        b.fillRect(Math.round(tx + Math.cos(a) * (r - 3)), Math.round(ty + Math.sin(a) * (r - 3)), 2, 2);
      }
      b.fillRect(tx, ty, 1, 1);
    }

    b.save();
    b.globalAlpha = alpha;
    b.translate(Math.round(x), Math.round(y));
    b.rotate(angle);
    b.scale(scale, scale);
    b.drawImage(img, -9, -3);
    // flickering flame out the back
    const flick = Math.floor(time * 30) % 2;
    b.fillStyle = flick ? "#ffd23f" : "#f77f00";
    b.fillRect(-12 - flick, -1, 3 + flick, 3);
    b.fillStyle = "#f77f00";
    b.fillRect(-14 - flick * 2, 0, 2, 1);
    b.restore();
  }

  // A small pixel explosion: white flash, fireball, burst with sparks, then smoke
  function drawExplosion(x, y, t) {
    const f = t / MISSILE.blastTime;
    const ring = (r, color) => {
      b.fillStyle = color;
      for (let yy = -r; yy <= r; yy++) {
        const w = Math.round(Math.sqrt(r * r - yy * yy));
        b.fillRect(Math.round(x - w), Math.round(y + yy), w * 2 + 1, 1);
      }
    };
    if (f < 0.15) ring(3, "#ffffff");
    else if (f < 0.35) { ring(7, "#f77f00"); ring(5, "#ffd23f"); ring(2, "#ffffff"); }
    else if (f < 0.55) {
      ring(MISSILE.blast + 1, "#d1361e"); ring(MISSILE.blast - 1, "#f77f00"); ring(4, "#ffd23f");
      b.fillStyle = "#ffd23f";
      for (let k = 0; k < 10; k++) {
        const a = hash(k, Math.round(x)) * Math.PI * 2;
        const r = MISSILE.blast + 2 + hash(k + 5, Math.round(y)) * 3;
        b.fillRect(Math.round(x + Math.cos(a) * r), Math.round(y + Math.sin(a) * r), 1, 1);
      }
    } else {
      const fade = 1 - (f - 0.55) / 0.45;
      for (let k = 0; k < 8; k++) {
        const a = hash(k, Math.round(x) + 3) * Math.PI * 2;
        const r = 3 + hash(k + 2, Math.round(y)) * 6 + (f - 0.55) * 8;
        b.fillStyle = k % 3 === 0 && f < 0.75 ? `rgba(209, 54, 30, ${fade})` : `rgba(130, 130, 140, ${fade})`;
        b.fillRect(Math.round(x + Math.cos(a) * r - 2), Math.round(y + Math.sin(a) * r - 2 - (f - 0.55) * 6), 4, 4);
      }
    }
  }

  // ---- Mystic hand ----

  // Draw a sprite rotated around one of its own pixels (the pivot)
  function drawRotated(img, x, y, angle, pivotX, pivotY, alpha = 1) {
    b.save();
    b.globalAlpha = alpha;
    b.translate(Math.round(x), Math.round(y));
    b.rotate(angle);
    b.drawImage(img, -pivotX, -pivotY);
    b.restore();
  }

  // Purple sparkles drifting off the hand
  function handSparkles(x, y, behind, seed, time, count = 6) {
    const tick = Math.floor(time * 18);
    const colors = ["#c9a3ff", "#9b5de5", "#f5e8ff"];
    for (let k = 0; k < count; k++) {
      const sx = x + behind * (6 + hash(seed + k, tick) * 16);
      const sy = y + (hash(seed + k * 3, tick + 1) - 0.5) * 12;
      b.fillStyle = colors[k % 3];
      b.fillRect(Math.round(sx), Math.round(sy), k % 4 === 0 ? 2 : 1, k % 4 === 0 ? 2 : 1);
    }
  }

  function drawHand(h, world, camX, time = world.time) {
    const target = h.victim || world.players[h.owner]; // (whoever it caught)
    const open = sprites.handOpen;
    const back = sprites.handBack;
    const fist = sprites.handFist;
    const seed = h.owner * 97 + Math.round(h.tx || 0);

    if (h.state === "fly") {
      const x = h.x - camX;
      if (x < -20 || x > VIEW_W + 20) return;
      const bob = Math.round(Math.sin(time * 18) * 0.7);
      const img = h.dir > 0 ? open : back;
      b.drawImage(img, Math.round(x - img.width / 2), Math.round(h.y - img.height / 2) + bob);
      handSparkles(x, h.y, -h.dir, seed, time);
      return;
    }

    const cx = target.x + HITBOX_W / 2 - camX;
    const cy = target.y + HITBOX_H / 2;

    if (h.state === "grab") {
      // Fist closes on them, then swings up and back over the top
      drawRotated(fist, cx, cy, h.angle || 0, fist.width / 2, fist.height / 2);
      handSparkles(cx, cy, 1, seed, time, 4);
      // a purple swoosh tracing the arc behind them
      if (h.angle) {
        b.fillStyle = "rgba(201, 163, 255, 0.8)";
        const r = HAND.suplexRadius;
        const ox = h.tx + HITBOX_W / 2 - r - camX;
        const oy = h.ty + HITBOX_H / 2;
        for (let a = 0; a < -h.angle; a += 0.25) b.fillRect(Math.round(ox + (r + 7) * Math.cos(a)), Math.round(oy - (r + 7) * Math.sin(a)), 1, 1);
      }
      return;
    }

    if (h.state === "swat") {
      // Backhand: wind up (fingers swing up), then whip down through them
      const wind = 0.1;
      const t = h.t;
      let angle;
      if (t < wind) angle = (t / wind) * 1.15;
      else angle = 1.15 - ((t - wind) / (HAND.swatTime - wind)) * 1.75;
      const wristX = cx + 14;
      const wristY = cy - 1;
      drawRotated(back, wristX, wristY, angle, back.width - 3, back.height / 2);
      if (t >= wind) { // white and purple swoosh along the swing
        for (let a = -0.6; a < angle + 0.2 && a < 1.2; a += 0.12) {
          const px = wristX - 14 * Math.cos(a);
          const py = wristY - 14 * Math.sin(a);
          b.fillStyle = "#ffffff";
          b.fillRect(Math.round(px - 2), Math.round(py), 1, 1);
          b.fillStyle = "#c9a3ff";
          b.fillRect(Math.round(px - 1), Math.round(py), 1, 1);
        }
      }
      return;
    }

    // fade: the hand dissolves into sparkles
    const alpha = Math.max(0, 1 - h.t / 0.3);
    if (h.swatted) {
      // SMACK burst where the backhand landed
      const sx = h.smackX - camX;
      const sy = h.smackY;
      const r1 = 2 + h.t * 20;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        b.fillStyle = k % 2 ? "#ffd23f" : "#ffffff";
        b.globalAlpha = alpha;
        b.fillRect(Math.round(sx + Math.cos(a) * r1), Math.round(sy + Math.sin(a) * r1), 2, 2);
      }
      b.globalAlpha = 1;
      drawRotated(back, sx + 14, sy - 1, -0.6, back.width - 3, back.height / 2, alpha * 0.7);
    } else if (h.tx !== undefined) {
      drawRotated(fist, h.tx + HITBOX_W / 2 - 2 * HAND.suplexRadius - camX, h.ty + HITBOX_H / 2 - 4, -Math.PI, fist.width / 2, fist.height / 2, alpha);
    } else {
      const img = h.dir > 0 ? open : back;
      b.globalAlpha = alpha;
      b.drawImage(img, Math.round(h.x - camX - img.width / 2), Math.round(h.y - img.height / 2));
      b.globalAlpha = 1;
    }
    handSparkles(h.x - camX, h.y, -h.dir, seed, time, Math.round(6 * alpha));
  }

  // A block of ice around a frozen runner, with a bar showing how long is left
  function drawIce(p, camX) {
    const x = Math.round(p.x - camX) - 2;
    const y = Math.round(p.y) - 2;
    b.fillStyle = "rgba(170, 225, 255, 0.55)";
    b.fillRect(x, y, HITBOX_W + 4, HITBOX_H + 3);
    b.fillStyle = "#e8f8ff";
    b.fillRect(x, y, HITBOX_W + 4, 1);
    b.fillRect(x, y, 1, HITBOX_H + 3);
    b.fillRect(x + 2, y + 2, 1, 3);
    b.fillStyle = "#6cc4f0";
    b.fillRect(x + HITBOX_W + 3, y + 1, 1, HITBOX_H + 2);
    b.fillRect(x + 1, y + HITBOX_H + 2, HITBOX_W + 3, 1);
    // time left
    const w = Math.ceil((HITBOX_W + 4) * (p.frozen / FREEZE_TIME));
    b.fillStyle = "#1b2a4a";
    b.fillRect(x, y - 3, HITBOX_W + 4, 2);
    b.fillStyle = "#a6e1ff";
    b.fillRect(x, y - 3, w, 2);
  }

  // ---- Swinging maces ----

  // ---- Thin ice (snow) ----

  function drawPonds(level, players, camX, time) {
    const px = (c, x, y, w = 1, h = 1) => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    for (const pond of level.ponds) {
      const x0 = Math.round(pond.x0 - camX), w = pond.x1 - pond.x0, gy = pond.gy;
      if (x0 > VIEW_W || x0 + w < 0) continue;
      const breaking = pond.state === "water" && time - pond.brokeAt < THIN_ICE.breakTime;
      if (breaking) {
        drawPondBreaking(pond, x0, time - pond.brokeAt, time);
        continue;
      }
      if (pond.state === "ice") {
        // a pale, frosty sheet with the dark water just showing through in blotches
        for (let x = 0; x < w; x++) {
          px(hash(pond.id, x * 3) < 0.15 ? "#ffffff" : "#eef7fc", x0 + x, gy);
          px("#d3e8f4", x0 + x, gy + 1);
          const dark = hash(pond.id + Math.floor(x / 3), 5) < 0.45;
          px(dark ? "#7fa9c8" : "#b7d4e6", x0 + x, gy + 2);
          px(dark ? "#5d88aa" : "#9fc2d9", x0 + x, gy + 3);
          px("#6f6474", x0 + x, gy + 4);
        }
        // Cracks: each one spreads out from where someone stepped, then stays
        for (const c of pond.cracks) drawIceCrack(c, x0 - pond.x0, pond, Math.min(1, (time - c.t) / THIN_ICE.crackGrow));
      } else {
        // broken: open icy water with bits of ice bobbing in it
        for (let x = 0; x < w; x++) {
          const wave = Math.sin(x * 0.6 + time * 5) > 0.6 ? 1 : 0;
          px("#8ccbef", x0 + x, gy + 1 + wave);
          px("#3f7fb2", x0 + x, gy + 2 + wave);
          px("#2b5d8a", x0 + x, gy + 3 + wave, 1, 6 - wave);
        }
        for (let k = 0; k < Math.floor(w / 8); k++) {
          const cx = x0 + 2 + Math.floor((hash(pond.id + k, 2) * w + time * 3) % (w - 5));
          px("#f2fbff", cx, gy + 1, 3, 1);
          px("#b9d6e8", cx, gy + 2, 3, 1);
        }
      }
      px("#ffffff", x0 - 1, gy - 1, 2, 1); // snow on the banks
      px("#ffffff", x0 + w - 1, gy - 1, 2, 1);
    }
  }

  // The ice giving way: first cracks race out across the whole sheet from where it broke,
  // then it snaps into chunks that tip, sink and drift apart while the water splashes up
  function drawPondBreaking(pond, x0, t, time) {
    const px = (c, x, y, w = 1, h = 1) => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    const w = pond.x1 - pond.x0, gy = pond.gy, bx = pond.breakX - pond.x0;
    const crackPhase = 0.25; // seconds of cracking before it breaks up
    if (t < crackPhase) {
      // the sheet still holding for a moment, bold cracks racing out from the break
      const f = t / crackPhase;
      for (let x = 0; x < w; x++) {
        px("#eef7fc", x0 + x, gy);
        px("#d3e8f4", x0 + x, gy + 1);
        px(hash(pond.id + Math.floor(x / 3), 5) < 0.45 ? "#7fa9c8" : "#b7d4e6", x0 + x, gy + 2);
        px("#9fc2d9", x0 + x, gy + 3);
        px("#6f6474", x0 + x, gy + 4);
      }
      for (const c of pond.cracks) drawIceCrack(c, x0 - pond.x0, pond, 1);
      for (let k = 0; k < 6; k++) {
        const dir = k % 2 ? 1 : -1, len = Math.round(w * Math.min(1, f * 1.6) * (0.5 + hash(pond.id, k) * 0.7));
        let x = bx, y = k % 3;
        for (let i = 0; i < len; i++) {
          x += dir;
          if (x < 0 || x >= w) break;
          if (hash(pond.id + k, i) < 0.35) y = Math.max(0, Math.min(3, y + (hash(k, i) < 0.5 ? -1 : 1)));
          px("#1f4466", x0 + x, gy + y);
          if (y > 0) px("#ffffff", x0 + x, gy + y - 1);
        }
      }
      px("#1f4466", x0 + bx - 1, gy, 3, 4); // the hole where it gave way
      px("#3f7fb2", x0 + bx, gy + 1, 1, 2);
    } else {
      // the water underneath
      for (let x = 0; x < w; x++) {
        px("#8ccbef", x0 + x, gy + 1);
        px("#3f7fb2", x0 + x, gy + 2);
        px("#2b5d8a", x0 + x, gy + 3, 1, 6);
      }
      // broken up: slabs of ice tipping, sinking and drifting away from the break
      const f = (t - crackPhase) / (THIN_ICE.breakTime - crackPhase);
      let x = 0, k = 0;
      while (x < w) {
        const cw = 4 + Math.floor(hash(pond.id + k, 9) * 4), mid = x + cw / 2;
        const away = Math.sign(mid - bx) || 1, near = 1 - Math.min(1, Math.abs(mid - bx) / w);
        const drift = away * f * 3 * (0.5 + near);
        const sink = f * (1.5 + 4 * near) + (hash(k, pond.id) < 0.3 ? f * 2 : 0);
        const tilt = (hash(pond.id, k * 7) - 0.5) * 4 * Math.min(1, f * 2);
        if (sink < 6) {
          for (let i = 0; i < cw - 1; i++) {
            const cx = x0 + x + i + drift;
            if (cx < x0 || cx >= x0 + w) continue;
            const cy = gy + sink + Math.round(tilt * (i / Math.max(1, cw - 2) - 0.5));
            const edge = i === 0 || i === cw - 2;
            px(edge ? "#2f587c" : "#ffffff", cx, cy);
            px(edge ? "#2f587c" : "#d3e8f4", cx, cy + 1);
            px("#7fa9c8", cx, cy + 2);
          }
        }
        x += cw;
        k++;
      }
      // splash: drops thrown up from the break, falling back
      for (let i = 0; i < 10; i++) {
        const dir = (hash(pond.id, i + 20) - 0.5) * 2, up = 14 + hash(i, pond.id) * 12, ft = f * 1.4;
        const dx = dir * 12 * ft, dy = -up * ft + 24 * ft * ft;
        if (dy > 1) continue;
        px(i % 2 ? "#ffffff" : "#8ccbef", x0 + bx + dx, gy + dy, i % 3 ? 1 : 2, 1);
      }
    }
    px("#ffffff", x0 - 1, gy - 1, 2, 1);
    px("#ffffff", x0 + w - 1, gy - 1, 2, 1);
  }

  // One crack in thin ice: two jagged lines zig-zagging out left and right from the footstep,
  // forking as they go, growing with `grow` (0..1). A bright edge along each makes it read as a crack.
  function drawIceCrack(c, offset, pond, grow) {
    const px = (col, x, y) => {
      if (x < pond.x0 || x >= pond.x1) return;
      b.fillStyle = col;
      b.fillRect(Math.round(x + offset), pond.gy + y, 1, 1);
    };
    // where the foot pressed down: a small dark star
    px("#2f587c", c.x, 1);
    if (grow > 0.15) { px("#2f587c", c.x - 1, 0); px("#2f587c", c.x + 1, 2); }
    // a thin jagged line running out each way, sometimes forking, a bright edge above it
    const reach = 5 + Math.floor(hash(c.seed, 1) * 5);
    for (const dir of [-1, 1]) {
      let x = c.x, y = 1;
      const len = Math.round(reach * grow);
      for (let i = 1; i <= len; i++) {
        x += dir;
        const r = hash(c.seed + dir * 7, i);
        if (r < 0.35 && y > 0) y--;
        else if (r > 0.65 && y < 2) y++;
        px(i > reach - 2 ? "#6f97b8" : "#3d6688", x, y); // fades out toward the tip
        if (y > 0 && i < reach - 1) px("#ffffff", x, y - 1);
        if (i === 3 && hash(c.seed, dir + 5) < 0.6 && grow > 0.6) px("#6f97b8", x + dir, Math.min(3, y + 1)); // a small fork
      }
    }
  }

  // Everyone frozen in the same pond shares one block of ice; cracks show their jumps so far
  function drawIceBlocks(level, camX) {
    const px = (c, x, y, w = 1, h = 1) => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    for (const pond of level.ponds) {
      if (!pond.frozen.length) continue;
      const xs = pond.frozen.map((p) => Math.round(p.x - camX));
      const x = Math.min(...xs) - 2, w = Math.max(...xs) - Math.min(...xs) + HITBOX_W + 4;
      const top = pond.gy - 9, h = 13;
      if (x > VIEW_W || x + w < 0) continue;
      b.globalAlpha = 0.35;
      px("#c8ecff", x, top, w, h);
      b.globalAlpha = 1;
      px("#ffffff", x, top, w, 1);
      px("#ffffff", x, top, 1, h);
      px("#ffffff", x + 2, top + 2, 1, 3);
      px("#5fb6e8", x + w - 1, top + 1, 1, h - 1);
      for (const p of pond.frozen) {
        let cx = Math.round(p.x - camX) + 1;
        for (let c = 0; c < p.pondHits; c++, cx += 2) {
          for (let i = 0; i < 5; i++) px("#ffffff", cx + (i % 2 ? 1 : 0), top + 1 + i * 2, 1, 2);
        }
      }
      px("#3f7fb2", x - 1, pond.gy + 1, w + 2, 1); // the water lapping at the block
    }
  }

  // ---- Desert sinkholes ----

  function drawSinkholes(level, camX, time) {
    const px = (c, x, y, w = 1, h = 1) => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), w, h); };
    for (const s of level.sinkholes) {
      const cx = Math.round(s.x - camX), gy = s.gy;
      if (cx < -60 || cx > VIEW_W + 60) continue;
      if (s.state === "idle") {
        // just a little dip in the sand, barely darker than the sand round it
        const w = SINK.hole[s.size];
        for (let dx = -w; dx <= w; dx++) {
          const k = 1 - (dx / (w + 0.5)) ** 2;
          px("#e3b673", cx + dx, gy, 1, 1);
          if (k > 0.3) px("#d39a5c", cx + dx, gy + 1, 1, 1);
          if (k > 0.75) px("#c98a4b", cx + dx, gy + 2, 1, 1);
        }
        px("#c98a4b", cx - 1, gy, 3, 1);
        continue;
      }
      if (s.size === 2) {
        // caved in: a dark gap, ragged edges, sand still pouring in
        const W = (SINK.gap + 0.5) * TILE;
        for (let dx = -W; dx <= W; dx++) {
          const lip = Math.abs(dx) > W - 3 ? Math.round(hash(s.col + dx, 3) * 3) : 0;
          for (let y = lip; y < VIEW_H - gy; y += 1) {
            px(y < 4 ? "#8a5a2b" : y < 9 ? "#6b4420" : y < 16 ? "#4a2e14" : y < 22 ? "#2e1c0c" : "#170e06", cx + dx, gy + y, 1, 1);
          }
          if (lip) px("#c98a4b", cx + dx, gy, 1, lip);
        }
        const pour = Math.max(0, 1 - (time - s.openedAt) / 3); // pours for a few seconds, then trickles
        for (let i = 0; i < 16; i++) {
          if (i / 16 > pour + 0.2) continue;
          const side = i % 2 ? 1 : -1;
          px(i % 3 ? "#e3b673" : "#f2d091", cx + side * (W - 2 - (i % 4)), gy + 2 + ((time * 45 + i * 7) % 26), 1, 2);
        }
        continue;
      }
      // a small or medium one, opened into a funnel
      const [W, D] = SINK.funnel[s.size];
      const depth = (dx) => Math.round(D * Math.max(0, 1 - Math.abs(dx) / W) ** 0.7);
      const spin = Math.min(1, (time - s.openedAt) / SINK.pull); // it widens as it opens
      for (let dx = -W; dx <= W; dx++) {
        const sd = Math.round(depth(dx) * spin);
        for (let y = 0; y < sd; y++) px(y / D > 0.66 ? "#4a2e14" : y / D > 0.33 ? "#6b4420" : "#8a5a2b", cx + dx, gy + y, 1, 1);
        px("#f2d091", cx + dx, gy + sd, 1, 1);
        px("#d39a5c", cx + dx, gy + sd + 1, 1, 1);
      }
      if (!level.sinkCalm(s)) {
        // loose sand streaming down the slopes to the middle
        for (let i = 0; i < 10; i++) {
          const side = i % 2 ? 1 : -1, f = (time * 1.4 + i / 10) % 1, dx = Math.round(side * (W - 1) * (1 - f));
          px("#fff1cf", cx + dx, gy + Math.round(depth(dx) * spin) - 1, 1, 1);
        }
      } else {
        // the sand stops for a moment: sparkle = jump now!
        for (const side of [-1, 1]) {
          px("#ffffff", cx + side * 5, gy + D - 15);
          px("#ffffff", cx + side * 6, gy + D - 17);
          px("#ffffff", cx + side * 4, gy + D - 18);
        }
      }
    }
  }

  // Sand piled round the legs of someone stuck in a sinkhole
  function drawSinkPile(s, camX) {
    const cx = Math.round(s.x - camX), D = SINK.funnel[s.size][1];
    b.fillStyle = "#e3b673";
    b.fillRect(cx - 4, s.gy + D - 2, 9, 2);
    b.fillStyle = "#f2d091";
    b.fillRect(cx - 3, s.gy + D - 3, 7, 1);
  }

  // ---- Bear traps and bushes ----

  // Little arrows above someone stuck in a trap, flashing left then right: wiggle!
  function drawWiggleHint(p, camX, time) {
    const cx = Math.round(p.x - camX) + HITBOX_W / 2, y = Math.round(p.y) - 6;
    const left = Math.floor(time * 6) % 2 === 0;
    for (const [dir, lit] of [[-1, left], [1, !left]]) {
      b.fillStyle = lit ? "#ffffff" : "#8a8f99";
      const x = cx + dir * 5; // an arrow pointing out: wide base, then narrower, then the tip
      b.fillRect(x, y - 2, 1, 5);
      b.fillRect(x + dir, y - 1, 1, 3);
      b.fillRect(x + 2 * dir, y, 1, 1);
    }
  }

  function drawTraps(level, player, other, camX) {
    for (const t of level.traps) {
      const sx = t.x - camX;
      if (sx < -40 || sx > VIEW_W + 40) continue;
      if (t.bush && !t.bush.torn) continue; // hidden in a bush
      const shut = t.sprung; // once it's snapped on anyone, it stays shut for everyone
      const gy = level.groundTop(t.x);
      if (gy === null) continue;
      const pop = t.poppedAt !== undefined ? level.time - t.poppedAt : 9;
      if (pop < 0.3) {
        // someone just got out: the jaws spring apart (jumping a pixel), with a few sparks
        drawTrap(sx, gy - (pop < 0.1 ? 1 : 0), t.size, "open");
        b.fillStyle = "#ffffff";
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI + 0.3, d = 3 + pop * 30;
          b.fillRect(Math.round(sx + Math.cos(a) * d * (k % 2 ? 1 : -1)), Math.round(gy - 2 - Math.sin(a) * d * 0.6), 1, 1);
        }
      } else drawTrap(sx, gy, t.size, shut ? "shut" : "open");
    }
  }

  // A bear trap, like a real one: two round jaws hinged on posts at each end, a round trigger pan
  // in the middle, a long leaf spring out each side and a chain. Open, it lies flat in the grass
  // (hard to spot); snapped, the jaws stand up in an arch with the teeth meshed and the springs sprung.
  function drawTrap(cx, gy, size, state) {
    const w = TRAP.sizes[size];
    const sp = Math.round(w * 0.9); // how far each spring sticks out
    const px = (c, x, y, ww = 1, hh = 1) => { b.fillStyle = c; b.fillRect(Math.round(x), Math.round(y), ww, hh); };
    cx = Math.round(cx);
    const steel = "#b4bac3", shade = "#7d838d", dark = "#2b2d33", tooth = "#ffffff";
    const base = gy - 1;
    // chain off the right spring, to a stake
    const links = size === 2 ? 5 : 3, chainX = cx + w + sp + 2;
    for (let k = 0; k < links; k++) px(k % 2 ? steel : shade, chainX + k, base - (k % 2));
    px(dark, chainX + links, base - 3, 1, 4);
    px("#8a5a3c", chainX + links, base - 4);
    // the leaf springs: long thin V's lying sideways, a loop at the far end
    for (const side of [-1, 1]) {
      const x0 = cx + side * (w + 1), x1 = cx + side * (w + sp);
      const spread = state === "shut" ? Math.round(w * 0.6) : 0; // snapped: the spring has sprung open
      for (let i = 0; i <= sp; i++) {
        const f = 1 - i / sp; // 1 at the jaw, 0 at the loop
        px(dark, x0 + side * i, base);
        if (spread) px(shade, x0 + side * i, base - 1 - Math.round(spread * f));
      }
      px(dark, x1 + side, base - (spread ? 2 : 1), 1, spread ? 3 : 2);
      if (spread) px(steel, x1 + side * 2, base - 1);
    }
    if (state === "open") {
      // jaws lying flat: a thin ring, teeth poking up here and there, the pan in the middle
      px(dark, cx - w, base, 2 * w + 1, 1);
      px(shade, cx - w, base - 1, 2 * w + 1, 1);
      for (let dx = -w + 1; dx < w; dx += 2) if (Math.abs(dx) > 1) px(tooth, cx + dx, base - 2);
      px(dark, cx - w - 1, base - 1);
      px(dark, cx + w + 1, base - 1);
      px(size === 2 ? "#d1403a" : "#9a6a44", cx - 1, base - 1, 3, 1); // red pan on the deadly large one
    } else {
      // snapped: both jaws stood up and slammed together into one arch, teeth meshed in a zigzag along the top
      const h = Math.round(w * 1.05);
      for (let dx = -w; dx <= w; dx++) {
        const k = Math.sqrt(Math.max(0, 1 - (dx / (w + 0.4)) ** 2));
        const top = base - Math.round(h * k);
        px(dark, cx + dx, top - 1);
        px(dx < 0 ? steel : shade, cx + dx, top);
        px(shade, cx + dx, top + 1);
        if (Math.abs(dx) >= w - 1) px(dx < 0 ? steel : shade, cx + dx, top, 1, base - top);
        if (k > 0.3) px((dx + 64) % 2 ? tooth : dark, cx + dx, top - 2 + ((dx + 64) % 2));
      }
      px(dark, cx - w - 1, base - 2, 1, 3);
      px(dark, cx + w + 1, base - 2, 1, 3);
      px(dark, cx - w + 1, base, 2 * w - 1, 1);
      px(size === 2 ? "#d1403a" : "#9a6a44", cx - 2, base - 1, 5, 1);
    }
  }

  // Bushes: torn ones (a trap went off inside) are drawn behind the runners, whole ones in front
  function drawBushes(level, camX, torn) {
    for (const bush of level.bushes) {
      if (bush.torn !== torn) continue;
      const sx = Math.round(bush.x0 - camX);
      if (sx > VIEW_W + 20 || sx + bush.w < -20) continue;
      if (!bush.sprite) bush.sprite = makeBushSprites(bush);
      const top = bush.gy - bush.h;
      if (!torn) {
        b.drawImage(bush.sprite.whole, sx, top);
        continue;
      }
      b.drawImage(bush.sprite.stump, sx, top - 2);
      // the top that got knocked off: flies up and tumbles away, fading out
      const t = level.time - (bush.tornAt ?? -9);
      if (t < 0.7) {
        const f = t / 0.7;
        b.globalAlpha = 1 - f * f;
        b.drawImage(bush.sprite.top, Math.round(sx + 14 * f), Math.round(top - 22 * f + 26 * f * f));
        b.globalAlpha = 1;
        b.fillStyle = "#63c74d";
        for (let k = 0; k < 6; k++) {
          const dir = k % 2 ? 1 : -1, sp = 6 + hash(k, bush.seed) * 10;
          b.fillRect(Math.round(sx + bush.w / 2 + dir * sp * f * 1.5), Math.round(top + 2 - 18 * f + (14 + k * 3) * f * f), 1, 1);
        }
      }
    }
  }

  // A whole bush (a rounded, lumpy dome of leaves, lit from the top-left), and once a trap has
  // gone off in it: the top that flies off, and the ruffled stump that's left
  function makeBushSprites(bush) {
    const { w, h, seed } = bush;
    const inside = bushShape(w, h, seed);
    const rnd = (a, k) => { const s = Math.sin(a * 127.1 + k * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
    const leafColor = (x, y) => {
      const nx = (x - w / 2) / (w / 2), ny = 1 - y / h;
      const lx = x % 3, ly = (y + (Math.floor(x / 3) % 2)) % 3;
      const leaf = rnd(Math.floor(x / 3), Math.floor((y + (Math.floor(x / 3) % 2)) / 3));
      if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1)) return "#1d4a33";           // outline
      if (!inside(x, y - 2) && nx < 0.5) return "#7ad35f";                                          // sunlit rim
      if (ny < 0.22) return lx === 0 && leaf < 0.5 ? "#3e8948" : "#265c42";                         // shade near the ground
      if (lx === 0 && ly === 0 && leaf < 0.45) return nx - ny < -0.2 ? "#7ad35f" : "#63c74d";       // a few leaf highlights
      if (lx === 2 && ly === 2 && leaf > 0.8) return "#265c42";                                     // the odd gap under a leaf
      return nx + (1 - ny) > 1.1 ? "#357a42" : "#3e8948";                                          // darker on the right
    };
    const canvas = (cw, ch) => { const c = document.createElement("canvas"); c.width = cw; c.height = ch; return [c, c.getContext("2d")]; };
    const dot = (g, col, x, y) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
    // where the top breaks off: a ragged line a bit below half way
    const cut = (x) => Math.round(h * 0.5 + (rnd(x, 3) - 0.5) * 3 + Math.sin(x * 0.9 + seed) * 1.2);
    const [whole, gw] = canvas(w, h), [top, gt] = canvas(w, h), [stump, gs] = canvas(w, h + 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!inside(x, y)) continue;
        const col = leafColor(x, y);
        dot(gw, col, x, y);
        if (y < cut(x)) dot(gt, col, x, y);
        else dot(gs, y <= cut(x) + 1 ? (rnd(x, y) < 0.5 ? "#265c42" : "#357a42") : col, x, y + 2); // the broken edge is darker inside
      }
    }
    if (bush.berries) {
      for (let k = 0; k < Math.max(2, Math.floor(w / 7)); k++) {
        const bx = 2 + Math.floor(rnd(k, 9) * (w - 4)), by = 3 + Math.floor(rnd(k, 4) * (h - 7));
        if (inside(bx, by) && inside(bx, by - 2) && inside(bx - 1, by) && inside(bx + 1, by)) {
          for (const [g, oy, keep] of [[gw, 0, true], [gt, 0, by < cut(bx)], [gs, 2, by >= cut(bx) + 2]]) {
            if (!keep) continue;
            dot(g, "#e43b44", bx, by + oy);
            dot(g, "#ff9aa0", bx, by + oy - 1);
          }
        }
      }
    }
    // ruffled: leaves sticking up out of the broken top at odd angles, and a few down on the grass
    for (let x = 1; x < w - 1; x++) {
      if (!inside(x, cut(x)) || rnd(x, 11) > 0.45) continue;
      const len = 1 + Math.floor(rnd(x, 12) * 3), lean = rnd(x, 13) < 0.5 ? -1 : 1;
      for (let i = 1; i <= len; i++) dot(gs, i === len ? "#63c74d" : "#3e8948", x + (i === len && rnd(x, 14) < 0.6 ? lean : 0), cut(x) + 2 - i);
    }
    for (let k = 0; k < 5; k++) dot(gs, k % 2 ? "#63c74d" : "#3e8948", Math.floor(rnd(k, 21) * w), h + 1 - (k % 2));
    return { whole, top, stump };
  }

  // ---- Saw blades ----

  function sawOnScreen(s, camX) {
    if (s.loose) return s.loose.x + s.r + 4 > camX && s.loose.x - s.r - 4 < camX + VIEW_W;
    return Math.max(s.x0, s.x1) + s.r + 4 > camX && Math.min(s.x0, s.x1) - s.r - 4 < camX + VIEW_W;
  }

  // The slots and rails the saws run along (behind the runners)
  function drawSawTracks(level, camX) {
    for (const s of level.saws) {
      if (!sawOnScreen(s, camX)) continue;
      const x0 = Math.round(s.x0 - camX);
      const forest = forestAt(level, s.x0);
      const broken = s.loose || s.gone;
      if (s.kind === "slot") {
        drawSawSlot(x0 - s.r + 1, Math.round(s.x1 - camX) + s.r - 1, s.gy, forest);
      } else if (broken) {
        // its pole snapped: just a jagged stump left
        const base = s.kind === "pit" ? VIEW_H : s.gy;
        drawSawRail(x0, base - 9, base, forest);
        b.fillStyle = forest ? "#2c1640" : "#3a3d44";
        b.fillRect(x0 - 2, base - 10, 2, 2);
        b.fillRect(x0 + 1, base - 11, 1, 2);
        if (s.kind === "rail") drawSawSlot(x0 - s.r + 1, x0 + s.r - 1, s.gy, forest);
      } else {
        drawSawRail(x0, Math.round(s.y1) - s.r - 3, s.kind === "pit" ? VIEW_H : s.gy, forest);
        if (s.kind === "rail") drawSawSlot(x0 - s.r + 1, x0 + s.r - 1, s.gy, forest);
      }
    }
  }

  function drawSaws(level, camX, time) {
    for (const s of level.saws) {
      if (!sawOnScreen(s, camX)) continue;
      if (s.gone) continue;
      const look = forestAt(level, s.x0) ? SAW_LOOK.forest : SAW_LOOK.steel;
      if (s.loose) { drawLooseSaw(s, level, camX, time, look); continue; }
      const c = level.sawPos(s, time);
      const shaking = s.breakAt !== undefined && time > s.breakAt - FOREST.sawWarn; // about to break loose: shaking hard
      const cx = Math.round(c.x - camX) + (shaking ? (Math.floor(time * 40) % 2 ? 2 : -2) : 0);
      if (shaking) drawGlowAt("thorn", 2, cx, c.y, Math.min(0.7, (time - (s.breakAt - FOREST.sawWarn)) / FOREST.sawWarn * 0.7)); // the forest waking it up
      const angle = s.spinDir * time * SAW.spin;
      if (s.kind === "pit") {
        drawSawBlade(cx, c.y, s.r, angle, look);
        continue;
      }
      // Sunk into the ground: only the part above it shows, with sparks where it cuts in
      b.save();
      b.beginPath();
      b.rect(cx - s.r - 2, c.y - s.r - 2, 2 * s.r + 4, Math.max(0, s.gy - (c.y - s.r - 2)));
      b.clip();
      drawSawBlade(cx, c.y, s.r, angle, look);
      b.restore();
      if (c.y + s.r > s.gy + 2) {
        const half = Math.round(Math.sqrt(Math.max(0, s.r * s.r - (s.gy - c.y) ** 2)));
        const k = Math.floor(time * 30) % 3;
        const side = s.spinDir > 0 ? -1 : 1; // sparks fly off the way the teeth come up out of the ground
        b.fillStyle = look.spark;
        b.fillRect(cx + side * (half + 1 + k), s.gy - 1 - (k % 2), 1, 1);
        b.fillStyle = look.spark2;
        b.fillRect(cx + side * (half + 2 + (k % 2)), s.gy - 2 - k, 1, 1);
      }
    }
  }

  // A forest saw that broke loose: rolling along half sunk in the ground (sparks flying where it cuts in),
  // or falling
  // The magic trailing behind a loose saw: wisps that wobble as they drift up, fading and shrinking
  function drawWisps(world, camX) {
    for (const w of world.wisps) {
      const x = w.x - camX + Math.sin(w.t * 9 + w.ph) * 1.5;
      if (x < -6 || x > VIEW_W + 6) continue;
      const left = w.t / w.max, faint = w.faint ? 0.5 : 1; // (the magic breaking a saw off is fainter still)
      drawGlowAt(w.pink ? "pink" : "thorn", left > 0.5 && !w.faint ? 1 : 0, x, w.y, left * 0.6 * faint);
      b.globalAlpha = Math.min(1, left * 1.5) * faint;
      b.fillStyle = left > 0.6 ? "#ffe0f8" : w.pink ? "#ff7ae0" : "#c070f0";
      b.fillRect(Math.round(x), Math.round(w.y), 1, 1);
      b.globalAlpha = 1;
    }
  }

  function drawLooseSaw(s, level, camX, time, look) {
    const L = s.loose, cx = Math.round(L.x - camX);
    drawGlowAt("thorn", 2, cx, L.y - (L.rolling ? s.r * 0.4 : 0), 0.45 + 0.15 * Math.sin(time * 12)); // a dark-magic aura
    if (!L.rolling) { drawSawBlade(cx, L.y, s.r, L.angle, look); return; }
    b.save();
    b.beginPath();
    b.rect(cx - s.r - 2, L.y - s.r - 2, 2 * s.r + 4, s.r + 2);
    b.clip();
    drawSawBlade(cx, L.y, s.r, L.angle, look);
    b.restore();
    const k = Math.floor(time * 30) % 3, back = -L.dir; // sparks thrown out behind it
    b.fillStyle = look.spark;
    b.fillRect(cx + back * (s.r + 1 + k), L.y - 1 - (k % 2), 1, 1);
    b.fillStyle = look.spark2;
    b.fillRect(cx + back * (s.r + 2 + (k % 2)), L.y - 2 - k, 1, 1);
  }

  // A steel disc with raked teeth, turned by `angle`
  function drawSawBlade(cx, cy, r, angle, look = SAW_LOOK.steel) {
    const n = r <= 6 ? 8 : r <= 9 ? 10 : 12;
    const seg = (Math.PI * 2) / n;
    const depth = r <= 6 ? 2.2 : 3; // how deep the teeth are cut
    const shape = (x, y) => {
      const d = Math.hypot(x, y);
      if (d <= r - depth) return 1; // the disc
      let t = (Math.atan2(y, x) - angle) % seg;
      if (t < 0) t += seg;
      return d <= r - depth * (t / seg) + 0.3 ? 2 : 0; // a tooth: rises slowly, drops sharply
    };
    const ox = Math.round(cx);
    const oy = Math.round(cy);
    for (let y = -r - 1; y <= r + 1; y++) {
      for (let x = -r - 1; x <= r + 1; x++) {
        const k = shape(x, y);
        if (!k) continue;
        const edge = !shape(x + 1, y) || !shape(x - 1, y) || !shape(x, y + 1) || !shape(x, y - 1);
        const d = Math.hypot(x, y);
        const lit = x + y < 0;
        if (edge) b.fillStyle = look.edge;
        else if (k === 2) b.fillStyle = lit ? look.tooth : look.toothDark; // sharp teeth
        else if (d < Math.max(1.6, r * 0.25)) b.fillStyle = d < 0.8 ? look.bolt : look.edge; // bolt in the middle
        else if (Math.abs(d - r * 0.62) < 0.5) b.fillStyle = look.groove; // a groove ring
        else b.fillStyle = lit ? look.lit : look.body;
        b.fillRect(ox + x, oy + y, 1, 1);
      }
    }
    // three holes that turn with the blade (medium and large), so you can see it spin
    if (r > 6) {
      b.fillStyle = look.holes;
      for (let k = 0; k < 3; k++) {
        const a = angle + (k * Math.PI * 2) / 3;
        const size = r > 9 ? 2 : 1;
        b.fillRect(Math.round(cx + Math.cos(a) * r * 0.45), Math.round(cy + Math.sin(a) * r * 0.45), size, size);
      }
    }
  }

  // A groove cut into the ground, with metal caps at each end
  // (in the forest: caps of dark purple wood)
  function drawSawSlot(x0, x1, gy, forest) {
    b.fillStyle = forest ? "#14081c" : "#1c1b22";
    b.fillRect(x0, gy, x1 - x0, 2);
    b.fillStyle = forest ? "#4a2468" : "#8a8f99";
    b.fillRect(x0 - 1, gy - 1, 2, 3);
    b.fillRect(x1 - 1, gy - 1, 2, 3);
    b.fillStyle = forest ? "#8a5ab0" : "#cfd4dc";
    b.fillRect(x0 - 1, gy - 1, 1, 1);
    b.fillRect(x1 - 1, gy - 1, 1, 1);
  }

  // An upright metal rail from y0 (top) down to y1 (in the forest: a pole of dark purple wood wound with a vine)
  function drawSawRail(x, y0, y1, forest) {
    b.fillStyle = forest ? "#2c1640" : "#3a3d44";
    b.fillRect(x - 1, y0, 3, y1 - y0);
    b.fillStyle = forest ? "#5a2e7e" : "#8a8f99";
    b.fillRect(x, y0, 1, y1 - y0);
    if (forest) {
      b.fillStyle = "#4f8a3f";
      for (let y = y0 + 2; y < y1; y += 4) b.fillRect(x - 1 + ((y >> 2) % 2) * 2, y, 1, 2);
    }
    b.fillStyle = forest ? "#36194e" : "#5c616b";
    b.fillRect(x - 2, y0 - 1, 5, 2); // bracket at the top
    b.fillStyle = forest ? "#8a5ab0" : "#cfd4dc";
    b.fillRect(x - 1, y0 - 1, 1, 1);
  }

  function drawMaces(level, camX, time) {
    for (const m of level.maces) {
      const sx = m.x - camX, lx = m.loose ? m.loose.x - camX : sx; // (a loose one can be well away from its branch)
      if (Math.max(sx, lx) < -m.length - 10 || Math.min(sx, lx) > VIEW_W + m.length + 10) continue;
      const now = level.macePoints(m, time);
      const forest = forestAt(level, m.x);
      const look = forest ? MACE_LOOK.forest : MACE_LOOK.steel;

      if (forest) {
        // In the forest it hangs on a vine from a gnarled branch: a thorny seed pod
        b.fillStyle = "#2c1640";
        b.fillRect(Math.round(sx) - 7, m.y - 5, 15, 3);
        b.fillRect(Math.round(sx) - 2, m.y - 3, 5, 3);
        b.fillStyle = "#6a3a9a";
        b.fillRect(Math.round(sx) - 7, m.y - 6, 3, 1);
        b.fillRect(Math.round(sx) + 5, m.y - 6, 3, 1);
      } else {
        // Bolt in the sky the chain hangs from
        b.fillStyle = "#3a3d44";
        b.fillRect(Math.round(sx) - 3, m.y - 5, 7, 5);
        b.fillStyle = "#8a8f99";
        b.fillRect(Math.round(sx) - 2, m.y - 4, 5, 3);
        b.fillStyle = "#cfd4dc";
        b.fillRect(Math.round(sx) - 1, m.y - 4, 2, 1);
      }

      // Chain: alternating light and dark links (a vine, with a leaf now and then, in the forest).
      // A forest vine about to snap glows and flickers, a crack of light where it'll break; once it has,
      // only a stub of it is left swinging.
      const snapping = m.breakAt !== undefined && !m.loose, flick = Math.floor(time * 16) % 2, crack = Math.floor(now.links.length * 0.45);
      (now.stub ? now.links : now.links.slice(0, -1)).forEach((p, i) => {
        const glow = snapping && (i === crack || i === crack - 1 ? true : flick === i % 2);
        b.fillStyle = glow ? (i === crack ? "#ffd0f4" : "#c080ff") : forest ? (i % 2 ? "#2f6a2f" : "#4f8a3f") : i % 2 ? "#5c616b" : "#9aa0aa";
        b.fillRect(Math.round(p.x - camX) - 1, Math.round(p.y) - 1, 2, 2);
        if (snapping && i === crack) drawGlowAt("lilac", 0, p.x - camX, p.y, 0.6 + 0.3 * flick);
        if (forest && i % 4 === 2) {
          b.fillStyle = "#7ac25a";
          b.fillRect(Math.round(p.x - camX) + 1, Math.round(p.y) - 2, 2, 1);
        }
      });

      // Faint after-images when it's swinging fast, so the swing reads as motion
      if (now.speed > 0.5) {
        for (const [delay, alpha] of [[0.06, 0.18], [0.03, 0.3]]) {
          const ghost = level.macePoints(m, time - delay);
          b.globalAlpha = alpha * now.speed;
          drawMaceBall(ghost.ball.x - camX, ghost.ball.y, ghost.spin, look);
        }
        b.globalAlpha = 1;
      }
      if (forest) { const down = m.loose && m.loose.landed; drawGlowAt("thorn", down ? 2 : 1, now.ball.x - camX, now.ball.y, down ? 0.75 : 0.5); } // (brighter lying on the dark moss)
      drawMaceBall(now.ball.x - camX, now.ball.y, now.spin, look);
    }
  }

  // A grey ball covered in spikes, rotated by `spin` (look: its colors)
  function drawMaceBall(cx, cy, spin, look = MACE_LOOK.steel) {
    const x0 = Math.round(cx);
    const y0 = Math.round(cy);

    // Spikes all the way around, drawn first so the ball sits on top of their bases
    for (let k = 0; k < 8; k++) {
      const a = spin + (k * Math.PI * 2) / 8;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      // Wide dark base, narrowing to a bright point
      b.fillStyle = look.edge;
      b.fillRect(Math.round(x0 + dx * 4.5 - 1), Math.round(y0 + dy * 4.5 - 1), 2, 2);
      b.fillStyle = look.spike;
      b.fillRect(Math.round(x0 + dx * 5.6), Math.round(y0 + dy * 5.6), 1, 1);
      b.fillRect(Math.round(x0 + dx * 6.4), Math.round(y0 + dy * 6.4), 1, 1);
      b.fillStyle = look.tip;
      b.fillRect(Math.round(x0 + dx * 7.3), Math.round(y0 + dy * 7.3), 1, 1);
    }

    // The ball: outline, body, light from the top-left, shadow bottom-right
    for (let y = -4; y <= 4; y++) {
      for (let x = -4; x <= 4; x++) {
        const d = x * x + y * y;
        if (d > 19) continue;
        if (d > 13) b.fillStyle = look.edge;
        else if (x + y <= -3) b.fillStyle = look.lit;
        else if (x + y >= 3) b.fillStyle = look.shade;
        else b.fillStyle = look.body;
        b.fillRect(x0 + x, y0 + y, 1, 1);
      }
    }
    // Studs on the ball's face that turn with the spin, so you can see it rotating
    b.fillStyle = look.studs;
    for (let k = 0; k < 3; k++) {
      const a = spin * 1.0 + (k * Math.PI * 2) / 3;
      b.fillRect(Math.round(x0 + Math.cos(a) * 2), Math.round(y0 + Math.sin(a) * 2), 1, 1);
    }
  }

  function drawRunner(p, camX) {
    const frames = sprites.runners[p.palette.name];
    let frame = frames.idle;
    if (!p.onGround) frame = frames.jump;
    else if (Math.abs(p.vx) > 10) frame = [frames.run1, frames.idle, frames.run2, frames.idle][Math.floor(p.animDist / 6) % 4];

    const shake = p.dashHold > 0 ? Math.round(Math.sin(p.dashHold * 90)) : 0; // trembling before a dash
    const x = Math.round(p.x - camX) - 1 + shake;
    const y = Math.round(p.y) - 1;
    if (p.mineFly) { // thrown back by a landmine: tumbling head over heels through the air
      b.save(); b.translate(x + 4, y + 6); b.rotate(-p.mineFly.t * 14); b.drawImage(frames.jump, -4, -6); b.restore();
      return;
    }
    if (p.lying || (p.dream && p.dream.kind === "sleep")) { // asleep, or just woken up: lying on your back
      // dozing off you tip over backwards (over 0.25 s); waking up, the same in reverse at the very end: you sit back up
      const d = p.dream, S = SLEEP_SHROOM;
      let tilt = 1;
      if (d && d.kind === "sleep" && !d.moved) tilt = Math.min(1, d.t / 0.25);
      else if (d && d.moved) tilt = Math.max(0, Math.min(1, ((d.kind === "fireflies" ? S.fireflies : 0) + S.sleep + S.wake - d.t) / 0.25));
      b.save();
      b.translate(x + 4, y + 12);
      b.rotate(-Math.PI / 2 * tilt);
      b.drawImage(frame, -4, -12);
      b.restore();
      return;
    }
    if (p.dream && p.dream.kind === "fireflies") { // fading away inside the swarm
      const fade = b.globalAlpha;
      b.globalAlpha = fade * Math.max(0, 1 - p.dream.t / (SLEEP_SHROOM.fireflies * 0.8));
      b.drawImage(p.facing < 0 ? sprites.runners[p.palette.name].idle : frame, x, y);
      b.globalAlpha = fade;
      return;
    }
    if (p.warp) { // going into a portal, or coming out of one: shrinking or growing, and turning
      if (p.warp.scale <= 0.05) return;
      b.save();
      b.translate(x + 4, y + 6);
      b.rotate((1 - p.warp.scale) * 4);
      b.scale(p.warp.scale, p.warp.scale);
      b.drawImage(frame, -4, -6);
      b.restore();
      return;
    }
    // Swung by a hand, or tumbling backwards after being thrown
    const spin = p.held || p.spinning ? p.spin : p.stun > 0 && !p.onGround ? -(HAND.stun - p.stun) * 14 : 0; // (or spinning after a super bounce)
    if (spin) {
      b.save();
      b.translate(x + 4, y + 6);
      b.rotate(spin);
      if (p.facing < 0) b.scale(-1, 1);
      b.drawImage(frame, -4, -6);
      b.restore();
    } else if (p.facing < 0) {
      b.save();
      b.translate(x + 8, y);
      b.scale(-1, 1);
      b.drawImage(frame, 0, 0);
      b.restore();
    } else {
      b.drawImage(frame, x, y);
    }
  }

  function drawParticles(p, camX) {
    for (const q of p.particles) {
      b.fillStyle = q.color;
      b.fillRect(Math.round(q.x - camX), Math.round(q.y), q.size, q.size);
    }
  }

  // The wall of fire, with wavy flickering flames along its front edge
  function drawFire(fire, player, camX, time) {
    const front = fire.x - camX;
    const gap = player.trackX - fire.x;

    // Red glow at the left edge when the fire is close behind
    if (gap < 140) {
      const strength = 1 - Math.max(0, gap) / 140;
      for (let i = 0; i < 6; i++) {
        b.fillStyle = `rgba(230, 60, 20, ${0.08 * strength})`;
        b.fillRect(0, 0, 8 + i * 6, VIEW_H);
      }
    }
    if (front < -12) return;

    for (let y = 0; y < VIEW_H; y += 2) {
      const wave = Math.sin(y * 0.3 + time * 9) * 3 + Math.sin(y * 0.11 - time * 5) * 4;
      const edge = Math.round(front + wave);
      b.fillStyle = "#7a1a12";
      b.fillRect(0, y, edge - 12, 2);
      b.fillStyle = "#d1361e";
      b.fillRect(edge - 12, y, 6, 2);
      b.fillStyle = "#f77f00";
      b.fillRect(edge - 6, y, 4, 2);
      b.fillStyle = "#fcbf49";
      b.fillRect(edge - 2, y, 2, 2);
    }
    // Embers floating ahead of the flames
    b.fillStyle = "#ffd166";
    for (let k = 0; k < 14; k++) {
      const ex = front + ((k * 13) % 18) + Math.sin(time * 4 + k) * 3;
      const ey = VIEW_H - ((time * 35 + k * 29) % VIEW_H);
      b.fillRect(Math.round(ex), Math.round(ey), 1, 1);
    }
  }

  // ---- Text, drawn at full size ----

  function text(ctx, str, x, y, color, size, align = "left") {
    ctx.font = `${size}px ${PIXEL_FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    ctx.fillText(str, x + 2, y + 2);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawText(ctx, world, L) {
    const W = VIEW_W * SCALE;
    const viewH = VIEW_H * SCALE;

    world.players.forEach((p, i) => {
      const top = L.views[i].y * SCALE, left = L.views[i].x * SCALE; // (this runner's view)
      ctx.save();
      ctx.translate(left, 0);
      const meters = Math.max(0, Math.floor(p.trackX / TILE));
      const gap = Math.max(0, Math.floor((p.trackX - world.fire.x) / TILE));
      const gapColor = gap < 10 ? "#ff4d3d" : gap < 25 ? "#ffb347" : "#ffffff";
      text(ctx, `${p.name} ${meters}m`, 12, top + 16, p.palette.c, 12);
      text(ctx, `FIRE ${gap}m`, W - 12, top + 16, gapColor, 12, "right");
      if (world.wild) text(ctx, "WILD", W - 12, top + 36, "#ff6b3d", 10, "right");
      if (p.realm && p.realm.biome === "camp" && p.realm.realmEnd !== undefined && !p.gun) { // in the camp: what you've collected so far
        text(ctx, world.solo ? `GAS ${p.gas}` : `AMMO ${p.ammo}`, 12, top + 36, world.solo ? "#ff7a5a" : "#e8c060", 10);
      } else if (p.gun) { // the camp's gun: what's in the magazine, the rest, reloading, or empty (throw it)
        const g = p.gun, key = ["S", "DOWN", "G", "K"][i], name = g.kind === "m16" ? "M16" : "PISTOL";
        const line = g.reload > 0 ? `${name} RELOADING...` : g.mag > 0 || g.reserve > 0 ? `${name} ${g.mag}/${g.cap} +${g.reserve}  press ${key}` : `${name} EMPTY: ${key} to throw`;
        text(ctx, line, 12, top + 36, g.mag > 0 ? "#e8c060" : "#d8c89a", 10);
      } else if (p.power) {
        const key = world.solo ? "S/DOWN" : ["S", "DOWN", "G", "K"][i];
        const arrow = p.facing > 0 ? ">>" : "<<"; // follows the way you're facing
        const label = { laser: "LASER GUN", mushroom: "MUSHROOM", zap: "ZAP", hand: "HAND", wind: "WIND DASH", drone: "DRONE", firehawk: "FIREHAWK", snowball: "SNOWBALL", monkey: "MONKEY", portalgun: "PORTAL GUN", grapple: "GRAPPLE", roots: "ROOTS" }[p.power] || p.power.toUpperCase();
        const color = { laser: "#7af0d8", mushroom: "#ff6a7a", zap: "#fff27a", hand: "#c9a3ff", wind: "#ffffff", drone: "#4fc0ff", firehawk: "#ff7a1a", snowball: "#e8f8ff", monkey: "#e8c090", portalgun: "#d9a3ff", grapple: "#d9a3ff", roots: "#a898b8" }[p.power] || "#ffffff";
        text(ctx, `${label} ${arrow} press ${key}${p.rootsBack ? "  +ROOTS NEXT" : ""}`, 12, top + 36, color, 10);
      }
      // Spore mushroom effects, with the seconds left on each
      const effects = [["red", "FAST"], ["blue", "HIGH JUMP"], ["pink", "FLOAT"]].filter(([k]) => p.spores[k] > 0);
      if (p.poison > 0 && (p.poisonMax === SPORES.time || p.poisonLethal)) effects.push(["green", "POISON"]); // (a spore's, or a Lobber's deadly one)
      if (p.rootGuard) effects.unshift(["roots", "ROOTS"]);       // (alone: the roots guarding you from the fire, till they're used)
      if (p.rad) effects.unshift(["rad", p.rad.slow > 0 ? "DIZZY" : "RADIATED"]); // (nuked: for the rest of the race)
      if (p.iceWalker) effects.unshift(["ice", "SKATES"]); // (won a snowstorm: for good, till someone wins one from you)
      if (p.magicFeet) effects.unshift(["magic", "MAGIC FEET"]); // (the enchanted forest's gift: for good, so no countdown)
      if (p.aurora) effects.unshift(["aurora", p.aurora.back > 0 ? `AURORA ${Math.ceil(p.aurora.back)}` : "AURORA"]); // (the ruins' gift)
      const ruinsOf = p.realm && (p.realm.biome === "ruins" ? p.realm : p.realm.parent && p.realm.parent.realmEnd !== undefined ? p.realm.parent : null); // (a biome portal's stretch: its ruins' clock still runs)
      if (ruinsOf && !p.caught) { // the ruins' clock (red near the end) and how far the exit is
        const R = ruinsOf, left = Math.max(0, Game.ruinsLeft(R, p)), red = left <= RUINS.collapse[2];
        const pulse = red ? 0.6 + 0.4 * Math.abs(Math.sin(world.time * 6)) : 1;
        ctx.globalAlpha = pulse;
        text(ctx, String(Math.ceil(left)), W / 2, top + 30, red ? "#ff5a4a" : "#7af0d8", 22, "center");
        ctx.globalAlpha = 1;
        const end = R.exitPortal ? R.exitPortal.x : R.realmEnd + 8 * TILE, u = Math.max(0, Math.min(1, (p.x - R.startX) / (end - R.startX)));
        ctx.fillStyle = "#0b1a1e"; ctx.fillRect(W / 2 - 100, top + 40, 200, 6);
        ctx.fillStyle = red ? "#ff5a4a" : "#3fbfa8"; ctx.fillRect(W / 2 - 100, top + 40, Math.round(200 * u), 6);
        ctx.fillStyle = "#7af0d8"; ctx.fillRect(W / 2 + 100, top + 37, 4, 12);
      }
      let ex = 12;
      for (const [k, name] of effects) {
        const left = k === "green" ? p.poison : p.spores[k];
        const label = k === "magic" || k === "roots" || k === "aurora" || k === "ice" || k === "rad" ? name : `${name} ${Math.ceil(left)}`;
        text(ctx, label, ex, top + (p.power || p.gun ? 52 : 36), k === "rad" ? "#8aff6a" : k === "magic" ? "#e2a6ff" : k === "roots" ? "#a898b8" : k === "aurora" ? "#7af0d8" : k === "ice" ? "#a8e0ff" : SPORE_COLORS[k].spore, 10);
        ex += (label.length + 2) * 10;
      }
      if (p.flash > 0) {
        ctx.fillStyle = `rgba(220, 245, 255, ${Math.min(1, p.flash) * 0.45})`;
        ctx.fillRect(0, top, W, viewH);
      }

      // Entering a new biome: its name, fading out
      if (p.biomeBanner > 0) {
        ctx.globalAlpha = Math.min(1, p.biomeBanner * 2);
        const name = (BIOME_NAMES[p.biome] || p.biome).toUpperCase();
        const color = { snow: "#e8f6ff", desert: "#ffcc66", jungle: "#5fe07a", forest: "#e2a6ff", ruins: "#7af0d8", camp: "#d8c89a" }[p.biome] || "#8be070";
        text(ctx, name, W / 2, top + 64, color, 18, "center");
        ctx.globalAlpha = 1;
      }

      const mid = top + viewH / 2;
      if (p.caught) text(ctx, "CAUGHT!", W / 2, mid, "#ff4d3d", 24, "center");
      else if (p.hitTextTime > 0) text(ctx, p.hitText, W / 2, mid, p.hitColor, 24, "center");
      else if (p.frozen > FREEZE_TIME - 0.8) text(ctx, "FROZEN!", W / 2, mid, "#a6e1ff", 24, "center");
      else if (p.dashHold > 0 || p.dashTime > 0) text(ctx, "DASH!", W / 2, mid, "#ffd23f", 24, "center");
      else if (world.swapFlash > 0) text(ctx, "SWAP!", W / 2, mid, "#ffd23f", 24, "center");
      ctx.restore();
    });

    // The whole canvas: one view in 1-player mode, two above each other, or (3 and 4 players) a grid
    const fullH = L.h * SCALE, fullW = L.w * SCALE;
    if (world.swapFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${world.swapFlash * 0.5})`;
      ctx.fillRect(0, 0, fullW, fullH);
    }

    const center = fullH / 2;
    if (world.state === "countdown") {
      text(ctx, String(Math.ceil(world.countdown)), fullW / 2, center, "#ffffff", 40, "center");
    } else if (world.state === "playing" && world.time < 0.6) {
      text(ctx, "GO!", fullW / 2, center, "#ffffff", 40, "center");
    } else if (world.state === "paused") {
      ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
      ctx.fillRect(0, 0, fullW, fullH);
      text(ctx, "PAUSED", fullW / 2, center, "#ffffff", 28, "center");
    }
  }

  return { init, render, resetCameras, swapCameras, layout, camera: (i) => cams[i] };
})();
