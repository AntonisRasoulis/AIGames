// The game's version, shown left of the logo. The first number goes up for big updates (a new biome, a new
// secret world...), the second for smaller additions and fixes (back to 0 with each big update): 6.16 means
// the 6th big update (the enchanted forest), 16 small ones since. (7: the arcane ruins.)
const GAME_VERSION = "8.42";

// Tunable numbers for the game. Change these to adjust how it feels.
// Distances are in game pixels; one tile is 8 pixels (about "1 meter").

const TILE = 8;                 // size of one tile
const VIEW_W = 400;             // width of each player's view
const VIEW_H = 120;             // height of each player's view (15 tiles)
const ROWS = VIEW_H / TILE;     // tiles from top to bottom of the level
const DIVIDER = 2;              // gap between the top and bottom views
const SCALE = 2;                // how much the pixel art is enlarged on screen

const PHYSICS = {
  gravity: 900,
  maxFall: 320,
  runSpeed: 96,
  groundAccel: 900,
  airAccel: 650,
  friction: 1100,
  jumpSpeed: 265,
  jumpCut: 0.45,     // letting go of jump early cuts the jump short
  coyoteTime: 0.08,  // can still jump this long after running off a ledge
  jumpBuffer: 0.1,   // a jump pressed this long before landing still counts
};

// The multipliers on the start screen (top right), set for each race by Game.start: how fast you run, how high you jump,
// and how fast the wall of fire comes. 1 is the normal game.
const TUNING = {
  speed: 1,          // your running speed x this (1 to 2, in steps of 0.2)
  jump: 1,           // your jump's height x this (1 to 2, in steps of 0.2)
  fire: 1,           // the fire's speed x this (0.5 to 1.5, in steps of 0.1)
  easy: false,       // Easy mode (v8.12): set by Game.start
};

// Easy mode (v8.12, picked with the Mode button): none of the special dangers (missiles, bears, vultures, jaguars and panthers,
// flytraps and the jungle's turrets, alive trees, Leave, Mushroom Lobbers, the ruins' mortar and storm engines); just the
// course's own obstacles and biomes' ground. And a little more wiggle room. No best distance is saved.
const EASY = {
  fire: 0.88,        // the fire's speed x this
  respawnDelay: 0.8, // seconds before you come back after a danger gets you (Normal 1)
  noSections: ["flytrap", "turret", "lobber", "aliveTree", "storm"], // the special dangers' sections, never built
};

const FIRE = {
  startOffset: 120,  // how far behind the start the fire begins
  startSpeed: 35,    // pixels per second at the start
  speedGain: 0.9,    // added to its speed every second (players run at 96)
};

const DEATH = {
  respawnDelay: 1.0, // seconds before you come back
  respawnBehind: 40, // how far behind the death spot you come back (5 tiles)
};

const FREEZE_TIME = 3;   // seconds a freeze orb holds you in place
const FREEZE_CHANCE = 0.5; // share of orbs that freeze instead of swap

const DASH = {
  chance: 0.185, // share of orbs that are dash orbs
  hold: 1.0,    // seconds you hang in the air before launching
  speed: 480,   // launch speed (normal running is 96)
  time: 0.65,   // seconds the launch lasts: about 310px, plus your fall afterwards
};

const ZAP = {
  chance: 0.152, // share of orbs that are lightning orbs
  speed: 320,   // how fast a bolt travels (normal running is 96)
  length: 48,   // bolt length: 6 tiles, short enough to jump over
  height: 5,    // how high above the ground the bolt runs
  range: 2400,  // how far a bolt travels before fizzling out
};

// Orb shares: wind 25%, dash 18.5%, lightning 15.2%, hand 15.2%, drone 15.2%, and the
// rest (10.9%) split between swap and freeze by FREEZE_CHANCE (5.45% each). In the desert, snow and
// jungle, 30% of the orbs are that biome's own two instead. With about 3 orbs per biome (ORBS),
// that's about 8 orbs every 1000 m.

// The rescue drone (an ability orb). Used by the player behind, it flies to the leader,
// grabs them and drops them a little in front of you. Used by the leader (or in 1-player
// mode), it follows you and saves you once if you fall into a pit.
const DRONE = {
  chance: 0.152,     // share of orbs that are drone orbs (same as lightning and hand)
  flySpeed: 330,     // how fast it flies to the leader (normal running is 96)
  carrySpeed: 360,   // how fast it carries someone
  dropAhead: 24,     // how far in front of the player behind it drops the leader
};

// The desert's own two orbs (only found in the desert): about 15% of its orbs each.
// Sandstorm (gold): works at once. For 10 seconds sand blows across everyone's screen (a little
// harder to see) and slowly pushes everyone left; whoever grabbed it is pushed 10% less.
const SANDSTORM = {
  chance: 0.15,
  time: 10,          // seconds it blows
  push: 34,          // how hard it pushes left (pixels per second; running is 96)
  ownPush: 0.9,      // the one who grabbed it is pushed this much as hard
  fade: 1,           // seconds it takes to blow up, and to die down at the end
  // it blows action orbs along with it: they come in from the right of the leader's screen, blow left (a bit faster than
  // you run), bobbing in the wind, and anyone who touches one gets it. One shared set, over the course itself.
  orbs: [3, 6],      // how many blow through in one sandstorm (as many as fit: they come one at a time)...
  orbsFrom: 0.6,     // ...coming between this many seconds in...
  orbsTo: 9.6,       // ...and this many
  orbGap: [0.1, 0.35],// one at a time: the next one comes this long after the last one is grabbed or has blown past the leader
  orbSpeed: 125,     // how fast they blow left over the ground (pixels a second; running is 96)
  orbLow: 2,         // how high they fly (the orb's bottom edge): between this far above the leader's ground (you grab
                     // it running: you're 11 px tall)...
  orbHigh: 38,       // ...and this far (a jump: you reach 50)
  bob: 4,            // how far they bob up and down in the wind (pixels)
  behind: 2,         // with the other player off the leader's screen, this many fly past the leader too high to grab...
  tooHigh: 60,       // ...this far above the ground (their bottom edge: a jump reaches 50)...
  sinkTo: 3,         // ...and once past the leader sinking slowly to this far, by the time they reach the player behind
};
// Firehawk (light blue, S / Down): it flies out over the other player and drops a burning stick
// where they'll be. The stick kills if it hits, and the ground it lands on burns for 10 seconds
// (touch the flames and you die; jump over them). Alone, it circles you instead, and the first
// animal that comes for you (a vulture, bear or jaguar), or missile, it dives on and burns.
const FIREHAWK = {
  chance: 0.15,
  speed: 300,        // flying out to the other player (normal running is 96)
  height: 48,        // how high above the ground it drops the stick from
  gravity: 520,      // how fast the stick falls
  fireTime: 10,      // seconds the ground burns where the stick lands
  fireHalf: 16,      // the flames reach this far each side of it (4 tiles across: a running jump clears it)
  fireTall: 8,       // ...and burn you below this height
  spread: 0.4,       // seconds the fire takes to spread out
  guardRadius: 26,   // alone: it circles you this far out...
  guardSense: 150,   // ...and dives on an animal coming for you once it's this close
  missileSense: 230, // ...or on a missile locked on to you, from further out (it locks on from up to 195 px away)
  diveSpeed: 420,
};

// The jungle's own two orbs (only found in the jungle): about 15% of its orbs each.
// Monsoon (gold): works at once. Pouring rain, and a fast river rises up out of the ground over
// everything, above the tallest obstacle, for 10 seconds. Nothing can hurt you while it's flooded:
// just stay on the logs drifting along it. Fall in and the current sweeps you back, fast, until you
// catch a log again. When it drains, the log you're on carries you down onto safe ground.
const MONSOON = {
  chance: 0.15,
  time: 10,          // seconds it lasts (rising and draining included)
  rise: 1.2,         // seconds the water takes to rise...
  drain: 1.2,        // ...and to drain away at the end
  surface: 30,       // how high it rises (the water's surface, pixels from the top: above every obstacle)
  logSpeed: 42,      // the logs drift left this fast (twice a jungle river's speed)
  logWidths: [32, 40],
  gap: [24, 32],     // water between one log and the next (3-4 tiles: an easy hop)
  sweep: 240,        // fall in and the current carries you left this fast (running is 96)...
  sweepFor: 0.8,     // ...for at least this long, then you grab the first log you come to
};
// Monkey (light blue, S / Down): it swings in fast from the top of the screen on a vine, sweeping
// through the other player. If it catches them it carries them up and flings them a little back;
// either way it then jumps off its vine after them (at running speed) and once it gets them it sits
// on their head and covers their eyes with two big hands for 4 seconds. Jump the swing to dodge it.
// Alone, it swings you forward to the next safe spot instead.
const MONKEY = {
  chance: 0.15,
  radius: 100,       // its vine: the swing's radius (the vine hangs from above the top of the screen)
  swing: 0.7,        // seconds for the whole swing (fastest at the bottom, where it sweeps through you)
  carry: 0.18,       // caught: swept up off your feet for this long...
  fling: [70, 160],  // ...then flung back (and up): about 6 tiles in all
  chaseSpeed: 96,    // jumping off its vine, it chases at running speed
  giveUp: 8,         // ...for this long at most
  blind: 4,          // seconds it covers your eyes
  ferry: 0.9,        // alone: seconds to swing you to the next safe spot
  ferryAhead: 8,     // ...at least this many tiles ahead
};

// The snow's own two orbs (only found in the snow): about 15% of its orbs each.
// Snowstorm (gold): works at once. For 10 seconds a blizzard whites out everyone's screen, and
// anyone who isn't holding left or right (jumping doesn't count) freezes solid within half a second,
// in a block of ice like thin ice: jump 3 times to break out.
// With 2 players, whoever gets further during the snowstorm (from when the orb was grabbed to when the storm ends: just
// that, not the race so far or the fire) gets skates for good (the ones from 1-player mode: faster on ice),
// until another snowstorm where the other one gets further and takes it.
const SNOWSTORM = {
  chance: 0.15,
  time: 10,          // seconds it blows
  fade: 1,           // seconds it takes to blow up, and to die down at the end
  freezeAfter: 0.5,  // seconds of not moving before you freeze solid
  jumpsToBreak: 3,   // frozen: jumps it takes to break out
};
// The forest's reverse orb (gold, works at once): everyone on that course, whoever grabbed it too, has their controls
// turned round for a while: left runs right, right runs left, and jump and the action button swap (up is down). A purple
// swirl round you and a hypnosis spiral spinning over your head while it lasts. Found where the forest is the main course and in the
// dream forest, alone too (it floats a jump up: you can run under it).
const REVERSE = {
  chance: 0.15,      // on a course where the forest is the main biome: share of orbs that are reverse orbs
  dreamChance: 0.35, // ...and in the dream forest (the rest are mushroom orbs)
  time: 8,           // seconds your controls are reversed
};

// The forest's mushroom orb (light blue, S / Down): you throw a mushroom straight up and it always lands back on your
// head, giving you whichever spore mushroom it turned out to be (you see its colour on the way). Red, blue, green or
// pink, a 1 in 4 chance each, with the spore mushrooms' own effects (see SPORES: faster, higher jumps, poison screen,
// float up), which stack with any you already have. It only ever affects you. It's the one power you can use in the
// enchanted forest you fall asleep into, where it's the only orb you find.
const MUSHROOM_ORB = {
  chance: 0.3,       // on a course where the forest is the main biome: share of orbs that are mushroom orbs
  flight: 1,         // seconds it's up in the air before it lands on you
  height: 42,        // how high you throw it (pixels: about 5 tiles)
};
// The ruins' laser gun orb (light blue, S / Down): a rune blaster. Fire it and a dotted aim line flashes along your
// line for a moment, then a teal laser (the ruins' own kind) shoots straight out the way you're facing, at chest height, through
// everything, forever: anyone it touches is vaporized (the aurora's shield still saves you). One shot. Alone, there's
// nobody to shoot: fired backwards (facing left) it pushes the fire back a little; facing right it does nothing and you
// keep it. Found where the ruins are the main course, and it's the only orb (and usable power) inside a ruins trip.
const LASER_GUN = {
  chance: 0.3,       // on a course where the ruins are the main biome: share of orbs that are laser guns
  charge: 0.3,       // seconds of aim line before it fires (time to jump it or duck under)
  beam: 0.5,         // seconds the laser is there...
  deadly: 0.25,      // ...deadly for the first this-many of them, then a harmless afterglow (so a jump made any time during
                     // the aim line clears it: tested; deadly for longer and the earliest jumps come down into it)
  chest: 4,          // the beam's height: this far down from the top of the shooter (pixels)
  thick: 3,          // how thick the deadly part is (pixels)
  push: 48,          // alone, fired at the fire: it's pushed back this far (pixels: 6 tiles)
};
// The ruins' blackout orb (gold, works at once): the power in the ruins shuts off. The lights flicker and die and
// everyone on that course is left in pitch black, each with a small circle of light round them (whoever grabbed it, a
// bigger one), for a few seconds; then the lights flicker back on. Everything keeps working in the dark, but only the
// lasers and the ruins' teal and blue lights glow (lighting a little patch round them). Found where the ruins are the
// main course and inside a ruins trip, alone too.
const BLACKOUT = {
  chance: 0.15,      // on a course where the ruins are the main biome: share of orbs that are blackout orbs
  tripChance: 0.35,  // ...and in a ruins trip (the rest are laser guns)
  time: 8,           // seconds of darkness (v7.43; it was 5)
  flicker: 0.6,      // ...the lights flickering off (and back on at the end) over this long
  light: 16,         // the circle of light round each runner (radius, pixels: 4 tiles across)...
  ownLight: 28,      // ...and round whoever grabbed it (7 tiles across)
  glow: 0.9,         // how much a glowing teal or blue light lights up round it
};
// Snowball (light blue, S / Down): thrown the way you're facing, in a short low arc. It's small and
// hard to hit, but if it hits the other player they're frozen for 7 seconds, with no way out.
// Alone, it gives you skates instead: 20 seconds of running faster on ice.
const SNOWBALL = {
  chance: 0.15,
  vx: 160,           // how fast it's thrown (it lands about 7 tiles away)
  vy: 70,            // ...and how high (a low lob: it can hit you anywhere along the way)
  gravity: 600,
  size: 3,           // the part of it that hits (pixels: it's tiny)
  freeze: 7,         // seconds a hit freezes you (no escape)
  skate: 20,         // alone: seconds of skating
  skateSpeed: 1.5,   // ...running this much faster on ice
  skateAccel: 4,     // ...and speeding up / turning this much quicker on it
};

// How often orbs come: never closer than `gap` tiles apart, and each section after that has this
// chance weight of being an orb (each biome has its own, as each has a different mix of sections):
// about 3 orbs per biome
const ORBS = {
  gap: 30,
  weight: { prairie: 11, snow: 17, desert: 13, jungle: 16, forest: 12, ruins: 12, camp: 12 },
};

// How far round an orb you can grab it (v8.36): orbs float 24-32 px up and a jump lifts your feet 39, so a jump whose top was
// right over one went just over it. This reaches up past a full jump's top
const ORB_REACH = {
  up: 12,             // pixels above the orb
  down: 2,            // ...below it
  side: 2,            // ...and either side
};

// Purple catch-up orbs: they appear for a runner who has fallen off the leader's screen (alone: when
// the fire is on your screen), ahead of them but out of sight of both. Further behind, they come more often.
const CATCHUP = {
  every: [9, 3],      // seconds behind before your orb comes: just off the screen ... `far` or more behind (one per player per race)
  far: 1200,          // (pixels behind the leader's screen; alone: how close the fire is, see fireNear)
  fireNear: 140,      // alone: the fire within this many pixels of you counts as falling behind
  margin: 24,         // how far outside both screens it has to be
  maxWaiting: 2,      // never more than this many waiting ahead of you
  kinds: { portalgun: 1, grapple: 1, vine: 1 }, // (alone, no grapple: there's nobody to pull)
};

const PORTAL_GUN = {
  passes: 3,          // alone with biomes off (no next biome to go to): you come out past this many obstacles (big ones: a
                      // single spike doesn't count). With others: halfway to the leader (v7.62, see firePortalGun)
  bigRun: 3,          // a run of spikes or quicksand counts once it's this many tiles long
  merge: 4,           // dangers closer than this many tiles count as one obstacle
  inTime: 0.4,        // seconds being pulled into the portal
  outTime: 0.35,      // ...and coming out of the other one
};

const GRAPPLE = {
  speed: 1400,        // how fast the hook flies to the leader
  reel: 700,          // how fast it reels them back
  arc: 30,            // how high they're swung while reeled in
  wave: 5,            // the rope's sine wave while it flies out
};

const VINE = {
  distance: [1300, 1600], // alone (or in the lead): how far forward it flings you. Otherwise it lands you where the other player is
  drop: 0.25,         // seconds for the vine to come down to you
  swing: 0.35,        // ...to swing you up
  fly: 1.4,           // ...and flying through the air (at least)
  topSpeed: 1100,     // ...never faster than this (pixels a second), so the camera keeps up
  peak: -40,          // the top of the flight (above the top of the screen)
};

const WIND = {
  chance: 0.25, // share of orbs that are wind dash orbs (the most common)
  speed: 420,   // dash speed (normal running is 96)
  time: 0.23,   // seconds the dash lasts: about 12 tiles
};

const HAND = {
  chance: 0.152,    // share of orbs that are hand orbs
  speed: 300,       // how fast the hand flies (normal running is 96)
  range: 128,       // how far it flies before fading out (16 tiles)
  size: 10,         // the part of the hand that catches someone (pixels)
  throwX: 400,      // throw speed backwards: about 27 tiles (30 with the suplex swing)
  throwUp: 250,     // how high the throw goes: about 4 tiles at the top
  stun: 0.5,        // seconds the thrown player can't control themselves
  suplexRadius: 10, // how wide the grab swings the player up and over
  grabTime: 0.45,   // grab: close the fist, then swing up and over
  swatTime: 0.24,   // backhand: wind up, then swat
};

// When each biome's special dangers can start showing up (meters run by the leader).
// Base: black missile, brown & black bear, brown vulture. Special: red-striped missile, polar bear, black vulture.
const THREATS = {
  baseAt: 400,
  specialAt: 500,
};

const MISSILE = {
  startAt: THREATS.baseAt,      // meters before the first black missile can come
  stripedAt: THREATS.specialAt, // meters before red-striped missiles can come too
  perBiome: { 1: 15, 2: 75, 3: 10 }, // how many come in each prairie biome (in %): usually 2
  stretch: 350,      // with biomes off, every this many meters counts as one prairie "biome"
  approach: 1.4,   // seconds zooming in from far away in the background
  lock: 0.6,       // seconds aiming (red target + aim line) before it fires
  speed: 340,      // how fast it flies once fired (normal running is 96)
  blast: 9,        // explosion radius: about a tile around the hit
  blastTime: 0.3,  // how long the explosion shows
  lethalTime: 0.15, // the explosion can kill during this first part
  range: 700,      // how far it flies before giving up
};

// Biomes: the course changes scenery (and some rules) as you go.
// The first race after opening the website always starts in the prairie;
// after that a race can start in any biome.
const BIOMES = ["prairie", "snow", "desert", "jungle"];
// Hidden biomes: never in the normal rotation (you'll only get there through a magic portal)
const SECRET_BIOMES = ["forest", "ruins", "camp"];
// Secret biomes still being made (v8.10): locked behind a password on the start screen, and off every time the page opens
// (the lock opens for that visit). The password is kept as a hash (FNV-1a) of what you type: it's a lock, not security.
const DEV_BIOMES = ["camp"];
const DEV_LOCK = 3110768046;
const BIOME_NAMES = { forest: "enchanted forest", snow: "taiga", ruins: "arcane ruins", camp: "military camp" }; // what players see (the rest are shown as they are)
const BIOME_LENGTH = [250, 450]; // random length of each biome, in tiles (meters): about 350 on average

const SNOW = {
  iceSections: 0.55,   // share of snow sections that have icy ground (in front of, under and after the danger)
  iceAccel: 100,       // how quickly you speed up or turn on ice (normal ground is 900, and turning is 2x faster there)
  iceFriction: 45,     // how quickly you stop on ice when you let go (normal ground is 1100): slides about 12 tiles
  icicleTrigger: 60,   // an icicle starts shaking when you're this close (pixels) to running under it
  icicleShake: 0.4,    // seconds it shakes before it drops
  icicleGravity: 400,  // how fast it falls
  snowballSpeed: 80,   // how fast snowballs roll towards you
  snowballGrow: 18,    // a snowball gets 1 pixel bigger (radius) every this many pixels it rolls
  snowballMaxR: 8,     // biggest a snowball gets (17 pixels across: always jumpable, even from standing still)
  snowballAhead: 230,  // a snowball starts rolling when you're this far from where it starts
};

// Wild mode: the hard mode. These change from normal while it's on.
const WILD = {
  missileEvery: [0, 0], // prairie: the next missile comes as soon as the last one is gone (normal: about 2 per biome)
  vultureGap: 0.6,      // desert: the next group comes this soon after the last one is gone
  bearGap: 0.5,         // snow: the next bear charges in this soon after one gives up
  sinkTime: 1.6,        // quicksand: seconds to sink all the way (normal 3): mash jump!
  struggleFade: 3.2,    // ...and your presses wear off faster (normal 2.4)
  speedUp: 0.85,        // saws, maces and shooters: their swings / volleys take this much of the normal time
  bigOdds: { 0: 1, 1: 1, 2: 2 }, // traps, sinkholes and flytraps: small / medium / large odds (normal: all even)
  flytrapWindup: 0.28,  // flytraps snap quicker (normal 0.35)...
  flytrapChewNothing: 0.9, // ...and get over a miss quicker (normal 1.2)
  jaguarGap: 0.6,       // jungle: the next jaguar comes this soon after the last one gives up
  turretShots: 3,       // jungle: turrets fire 3 arrows before they sink back (normal 1-2)...
  turretAim: { regular: 0.3, low: 0.14 }, // ...with less warning (normal 0.45 and 0.2)...
  turretReload: 0.45,   // ...and less time between them (normal 0.7)
};

// The jungle's spikes come in two kinds: thin bamboo stakes, very tall (a jump lifts your feet
// about 38 pixels), and low thorn bushes, really wide
const JUNGLE = {
  bambooHeights: [20, 24, 28, 32], // pixels (prairie spikes are 5, cactuses 14-18)
  thornWidths: [2, 5],             // tiles: 5 is about the widest a full-speed jump clears
  backBushes: [[26, 13], [32, 15], [38, 17], [30, 12]], // the low bushes in the background: [width, height]
};

// Jungle rivers: too wide to jump, with logs drifting along them. The current runs left (back the
// way you came): logs bob up at the far bank, drift left and sink at the near bank. They're evenly
// spaced, so the hop from one log to the next is always the same easy gap.
const RIVER = {
  widths: { small: [8, 12], medium: [13, 19], big: [20, 28] }, // tiles of water
  logTiles: [3, 5],  // how long each log is
  gap: [2, 3],       // tiles of water between one log and the next
  speed: [16, 26],   // how fast the logs drift left (pixels per second; normal running is 96)
  rise: 0.5,         // seconds a new log takes to bob up at the far bank
  sink: 0.9,         // seconds a log takes to sink at the near bank (you can still stand on it for the first half)
  sweep: 110,        // fall in, and the current carries you back to the near bank this fast
  surface: 3,        // the water is this many pixels below the banks
  hop: 4,            // tiles: the longest hop a river ever asks for (a full-speed jump is about 7)
};

// Jungle palm trees, all hung with coconuts. Most never fall, but about one palm in five has one
// that does when you run towards it: it wobbles (its shadow shows where it'll land), then drops.
// Like the icicles, each player gets their own coconuts.
const COCONUT = {
  every: [8, 22],     // tiles between palm trees (they're common)
  dropChance: 0.6,    // share of palms with a coconut that falls (where it's safe to: about a third of them)
  trigger: 72,        // it starts wobbling when you're this close (pixels) to running under it
  shake: 0.35,        // seconds it wobbles before it drops
  gravity: 600,       // how fast it falls
  stun: 1,            // seconds you're dizzy (can't move) if it bonks you
};
// The 5 kinds of palm tree: how far (pixels) its crown is from the foot of its trunk, and how tall it
// is (times its height): classic, leaning, royal, fan, windswept
const PALMS = [{ lean: 4, tall: 1 }, { lean: -9, tall: 0.95 }, { lean: 0, tall: 1.15 }, { lean: 2, tall: 0.62 }, { lean: 7, tall: 0.95 }];

// The jungle's trap: a giant flytrap. It never closes on its own: get close and it rears back,
// then snaps at everything in its bite (even high in the air: you can't jump it). Fake it out:
// step into its range and back off, and it snaps on nothing and chews air for a moment. Run past then.
// If it gets you, it chews you for a bit, then the small (green) one spits you back; the big
// (purple) one, only after 400 m, swallows you.
const FLYTRAP = {
  windup: 0.35,       // seconds it rears back before it snaps (Wild: WILD.flytrapWindup)
  reach: [12, 16],    // its bite: this far each side of its middle (small, big), in pixels
  lunge: 44,          // ...and this high up (higher than any jump)
  chew: 1.5,          // seconds it chews someone it caught
  chewNothing: 1.2,   // seconds it chews on nothing after a miss (Wild: WILD.flytrapChewNothing)
  open: 0.35,         // seconds it takes to open up again
  spit: [120, 170],   // the small one spits you back this fast (sideways, up): about 5 tiles
  spitStun: 0.8,      // ...and you're dazed this long
};

// The jungle's ancient turret: a stone idol head buried under the course, with no sign of it at all.
// Come close and the ground rumbles, it rises and shoots arrows along the ground: low ones at your
// feet, or regular ones at body height (it rises a little higher for those). A jump clears either.
// Some rise up ahead of you and shoot back at you; some wait until you've run over them and rise up
// behind you. Just before each shot, the arrow's tip (and the idol's eyes) glow its color. Before
// 400 m it only shoots plain arrows. It's shared: its arrows hit anyone in the way.
const TURRET = {
  sense: 260,          // one ahead of you rumbles when someone coming towards it is this close (pixels)
  behind: [16, 40],    // one behind you rumbles once someone has run this far past it
  rumble: 0.45,        // seconds the ground rumbles before it rises
  // A low shot comes out quicker, with less warning, and flies faster than a regular one:
  rise: { regular: 0.35, low: 0.2 },   // seconds it takes to come up
  aim: { regular: 0.45, low: 0.2 },    // seconds the tip glows in its mouth before each shot (Wild: WILD.turretAim)
  speed: { regular: 420, low: 520 },   // how fast its arrows fly (normal running is 96)
  drop: 28,            // gravity on its arrows: a regular one lands about 270 pixels away, a low one about 200
  stuck: 1.5,          // seconds an arrow stays stuck in the ground before it fades away
  reload: 0.7,         // seconds between shots (Wild: WILD.turretReload)
  closest: 60,         // it only fires again at someone who'll still be this far (pixels) from its mouth when it shoots
  shots: [1, 2],       // shots before it sinks back into the ground for good (Wild: WILD.turretShots)
  sink: 0.5,           // seconds it takes to sink back
  heights: { low: 16, regular: 20 }, // how far it rises for each kind of shot (its mouth is 13-15 pixels below its top)
  kinds: { arrow: 1, poison: 1, sleep: 1, blunt: 1 }, // after 400 m: how likely each arrow is
  poison: 6,           // seconds a poison dart messes with your screen (worse and worse, then it clears)
  sleep: 3,            // seconds a sleep dart sends you to sleep on the spot
  bluntDizzy: 0.8,     // a blunt arrow knocks you back as far as the hand's backhand, and you're dizzy this long
};

// The jungle's special danger: once or twice per jungle biome a jaguar (or, from 500 m, a black
// panther) comes for the player in the lead. Its eyes fade in, glowing, in a bush ahead, narrow, and it
// leaps out at you, following you through the air, and lunges low right through you: jump it. Then it
// runs at you and attacks again: crouched flat, it pounces low AT you (jump!); rear and tail up, it
// leaps OVER you (keep going, don't jump). A jaguar attacks 3 times, a panther once but faster.
const JAGUAR = {
  // leap: its first leap out of the trees (seconds); crouch: how long it shows you which attack is
  // coming; over / pounce: how long a leap over you and a low pounce at you take
  // lunge: the end of that leap, low along the ground straight through where you are (jump it!)
  jaguar: { leap: 0.6, lunge: 0.3, attacks: 3, run: 140, crouch: 0.4, over: 0.5, pounce: 0.32 },
  panther: { leap: 0.45, lunge: 0.24, attacks: 1, run: 170, crouch: 0.32, over: 0.42, pounce: 0.28 },
  eyes: 1.8,          // seconds from when its eyes start to fade in (in a bush ahead) to when it leaps (narrowed for the last 0.5)
  fadeIn: 0.8,        // ...they take this long to fade in
  decoys: [4, 10],    // harmless eyes blink in some bush every 4-10 seconds while you're in the jungle (they never narrow)
  ahead: [170, 210],  // how far ahead of the leader its eyes appear (pixels)
  strike: 46,         // it crouches to attack when it's this close to you
  room: 36,           // ...but never closer than this when it springs (if you're running at it, it backs off first)
  overshoot: 34,      // an attack carries it this far past you
  over: 17,           // leaping over you, its feet clear the ground under you by this much (you're 11 tall)
  waitAhead: 70,      // if you die, it waits this far in front of where you'll come back
};

const DESERT = {
  sinkTime: 3,        // seconds to sink all the way into quicksand if you do nothing
  jumpsToEscape: 6,   // this many jump presses pull you out (each one also lifts you up a little)
  struggleFade: 2.4,  // presses "wear off" this fast (per second), so you have to press quickly
  wadeSpeed: 6,       // how slowly you can push through quicksand (normal running is 96)
  cactusHeights: [14, 16, 18], // cactuses are the tallest spikes (prairie 5, ice 8)
  tumbleSpeed: 90,    // tumbleweeds roll towards you (snowballs: 80)
  tumbleR: 5,         // 11 pixels across (the biggest snowball is 15)
  tumbleBounce: [7, 15], // how high each tumbleweed bounces (random for each one)
  tumbleAhead: 240,   // a tumbleweed starts rolling when you're this far from where it starts
};

// The desert's special danger: vultures come for the player in the lead, in groups of 1-3,
// about as often as the prairie's missiles. They skim the ground at your feet: jump over them.
const VULTURE = {
  every: [160, 240],   // random meters run (by the leader) between groups
  groupSizes: { 1: 3, 2: 2, 3: 1 }, // how likely each group size is
  stagger: 0.8,        // seconds between the vultures in a group
  brown: { circle: 2, dive: 0.6, skim: 140 }, // circles above you first; grabs you and carries you back
  black: { dive: 0.45, skim: 230 },           // faster, straight in for the kill
  carryTime: 0.8,      // how long a brown vulture carries you backwards
  carrySpeed: 140,     // ...and how fast (about 14 tiles back in all)
};

// The snow biome's special danger: once per snow biome a bear comes charging in from
// the left after the player in the lead. Keep running right and you stay just ahead.
const BEAR = {
  startBehind: 150, // how far behind the player its nose starts (just off the left of their screen)
  waitBehind: 60,   // the closest it waits behind someone it's chasing who died and is coming back
  polar: { speed: 124, chase: 5 },  // deadliest: slow down at all and it gets you
  brown: { speed: 102, chase: 10 }, // you can afford a short stop now and then
  black: { speed: 100, chase: 15 }, // slowest: it doesn't kill, it covers you in honey
  honeyTime: 4,     // seconds a honey-covered player is slowed down
  honeySpeed: 0.5,  // how fast you can run while covered in honey (compared to normal)
  swipeTime: 0.35,  // the swipe when it catches you
  approachSpeed: 170, // charging through the player behind's screen to get to the leader
  tramplePop: 370,  // how hard it launches a player it runs over (that it isn't chasing) straight up
};

// The giant sleep mushroom: the way into the enchanted forest. It stands on the main course (from 400 m
// on, about once per biome), and now and then lets a slow, light rain of sleep spores fall: one touches you
// and you fall asleep, and wake up in the forest. When it's resting you can slip past.
const SLEEP_SHROOM = {
  from: 400,           // not before this many meters
  puff: [3, 10],       // it puffs for a random 3 to 10 seconds...
  rest: 10,            // ...then rests this long, then picks again
  warn: 0.8,           // its cap starts to glow this long before it puffs
  capW: 42,            // like the spore mushrooms, a bit bigger: its cap's width...
  height: 48,          // ...how tall it is...
  stem: 32,            // ...how high the cap's underside is...
  lean: 9,             // ...and how far over its stem winds
  rate: 12,            // while it puffs, spores drop from under its cap (this many a second)...
  fall: 14,            // ...and float slowly down (pixels a second)...
  drift: 9,            // ...drifting off to one side (left or right, each puff its own way)
  forest: [156, 216],  // the forest is this many tiles long (13-18 s of running at 12 tiles a second: the shortest as long as a ruins trip; v7.42, it was 100-250, then 180-264)
  sleep: 0.75,         // falling asleep: seconds to fade to dark (with Zs)...
  wake: 0.75,          // ...then waking up in the forest, lying down at first
  fireflies: 1.3,      // the way out: fireflies swarm round you until there's nothing left but them...
};

// The enchanted forest's twists on the usual obstacles
const FOREST = {
  // How often each kind of section comes in the forest (it replaces the main course's mix there). Balanced so
  // everything has its turn: about 1.2 each of its own dangers per forest, a little less of the usual ones,
  // but no forest is promised anything (measured over 500 forests: see the README)
  mix: {
    aliveTree: 12, lobber: 12, bouncy: 13, sporeShroom: 12, // its own dangers
    saw: 8, mace: 8, shooter: 5, shooterStack: 4,           // the usual dangers, forest style
    falling: 7, gap: 4, spikes: 4, floating: 3, moving: 3, step: 3, portal: 2, flat: 1,
  },
  gap: 1,                // flat tiles between its sections: 0 to this (the main course has 1-3)
  treeRoom: [6, 7],      // flat tiles before and after an alive tree (it notices you 5 tiles out)
  lobberRoom: [3, 4],    // ...and a Mushroom Lobber
  sawBreaks: 0.2,        // share of its saws that break loose...
  sawDelay: [0.8, 3],    // ...a while (seconds) after someone first comes near
  sawWarn: 0.6,          // seconds it shakes and creaks first
  sawSpeed: 140,         // then it rolls at you, half in the ground (you run at 96: jump it!)
  sawGravity: 600,       // (falling off its pole, or out of its pit, first)
  sawJolt: { slot: 170, rail: 120, pit: 230 }, // how hard it jerks up as it breaks (pixels a second, upwards)
  sawClear: 96,          // it only breaks once it would land on ground with at least this far to roll (never straight into a pit)
  sawRollFor: 1400,      // pixels it rolls before it's gone, if no pit stops it first
  maceBreaks: 0.2,       // share of its maces whose vine snaps (the same as the saws)...
  maceSense: 150,        // ...once someone is this close (pixels, either way)...
  maceWarn: 0.6,         // ...after its vine glows and cracks for this long (seconds)...
  maceFlight: [0.55, 0.95], // ...and it's flung at where they are, landing this long later (seconds: it picks
                         // the time whose throw lines up best with its swing, so it looks like the swing threw it)
  maceAhead: 0.5,        // chance it's thrown at where you're going to be (your speed times its flight) instead of where you are
  maceGravity: 420,      // how fast it falls (pixels a second, each second)
  maceWait: 1.5,         // if its swing never lines up, it snaps anyway after this long (seconds)
  floatAmp: [2, 10],     // tiles each way a floating shooter drifts
  floatSpeed: 36,        // its top speed (pixels a second)
  stack: [2, 3],         // shooters in a stack
  branchHold: 0.175,      // its rotten branches (the crumbling platforms) don't fall: stand on one this long in all
                         // (stepping off doesn't reset it) and it snaps in two, and you drop straight down
  branchCreak: 0.075,    // ...it starts creaking and shaking this long before it snaps (cracks spread all the while)
};

// ---- The military camp (the third secret world, v8.0: a first version; its own dangers, challenge and gift to come) ----

// A daytime army camp: tents, sandbags, a watchtower, barbed wire, olive drab. The way in is a twin-rotor helicopter that
// flies in from the right once per race, a rope with a loop hanging down: jump and grab it. The way back is a jet that
// flies in from the left, carpet-bombing the course, and drops you off by parachute.
const CAMP = {
  from: 400,           // the helicopter comes once per race, somewhere after this many meters (like the sleep mushroom)
  length: [156, 216],  // tiles of camp (13-18 s of running, like the forest)
  arrive: 12,          // calm tiles where you come in
};
const HELI = {
  speed: 70,           // it flies in from the right this fast (pixels a second, leftwards: back toward the fire)
  accel: 200,          // how quickly it speeds up or slows down (pixels a second, each second)
  y: 30,               // its middle, this far down from the top of the screen (it rides up and down with the ground below)
  ropeLow: 18,         // the rope's loop hangs this far above the ground (you jump 39: jump and grab it)
  loop: [8, 8],        // the loop's grab box (pixels wide, high)
  carry: 5,            // after the first grab it carries on this long (anyone else can still grab on)...
  rise: 1.2,           // ...then climbs away with everyone on the rope (seconds), and they're in the camp
  // If the fire is on a rider's screen while it's carrying them (or about to be: within `warn` seconds of it), it won't take
  // them in: it pulls away at once (flying backwards as it turns round) and flies them off at twice the fire's speed until
  // they're this far ahead of it, where the prairie's missile shoots it down (the crash kills them; they come back to life there)
  warn: 0.8,           // seconds: how soon before the fire would come onto their screen it turns back (a fast fire needs the head start)
  rescue: 100,         // meters ahead of the fire
  rescueSpeed: 2,      // times the fire's speed
  escapeAccel: 1200,    // how hard it pulls away (pixels a second, each second)
  turn: 1.4,           // seconds a turn takes (it swings round smoothly, seen narrower and darker mid-turn)
  missile: 0.9,        // seconds the missile takes to reach it (it's the missile that brings it down: it crashes, and the
                       // wreck stays where it came down, smoking)
  reel: 0.8,           // seconds it takes to reel its riders up into it, hovering, before it climbs away
  ropeDamp: 2.2,       // how quickly the rope's swing dies down (it swings as the helicopter speeds up and slows down)
  gone: 1.2,           // a missed helicopter flies off: this far past the last runner's screen (screens), and it's gone for good
};
// The camp's crates and guns (v8.13, owner's design): crates all over the camp; land on one to smash it open for 1-3 bullets.
// Half are wooden crates every runner can open for themselves, half steel ammo cans: first come, first served. Whoever
// escapes first (the jet) gets an M16 with twice the bullets they collected (12 to a magazine, full auto); everyone after
// (the helicopter) a pistol with theirs (6 to a magazine). Shoot with your power key the way you face: a bullet kills
// ("SHOT!"), flies a screen, then starts to drop. Out of bullets, the next press throws the gun: whoever it hits is stunned
// 1 s, like a coconut. Alone there's no one to shoot: the crates are gas cans, and the jet takes you further for each.
// The camp's big red button (v8.15, owner's design; look R2: a control desk behind sandbags, the button under a glass cover
// you smash to press it). Once per camp, in its middle: press it with your power key and a nuke falls on whoever's furthest on
// out on the main course (nobody out there: on the camp itself, throwing everyone in it back to the main course). It can't
// be dodged: a siren and a red target circle for 1.5 s, then the blast, and they're out for 3 s. Where it lands: a small
// glowing crater, fallout drifting down. Whoever it hits is radiated for the rest of the race: every 15-25 s a Geiger counter
// crackles, then everything goes foggy and they run slowly for 2 s. And the helicopter taking everyone else back from the
// camp is shot down by a missile: it crashes, its wreck stays, everyone in it dies (they come back by the wreck). Alone:
// it nukes the fire, 30 m back.
const NUKE = {
  near: 14,            // stand this close to the desk to press it (pixels from its middle)
  warn: 1.5,           // seconds of siren and red target before the nuke lands (it follows you: no getting away)
  slam: 0.08,          // pressing it: a fist slams down on the glass this long after the press, smashing it
  hatch: 44,           // the silo's hatch, in the ground this far right of the desk: it slides open and the missile launches
  campShow: 2.2,       // the camp itself nuked: everyone in it sees the blast this long before they're thrown back out to the main course
  launch: 1.3,         // seconds from the press until the missile's up out of the camp's sky (then the target's warning starts)
  out: 3,              // seconds before whoever it hit comes back
  plunge: 0.35,        // the warhead plunges in for the last this many seconds of the warning (very fast)
  cloud: 6,            // seconds the blast lasts: fireball, shockwave, the mushroom cloud towering up, fading
  flash: 0.9,          // seconds of blinding white flash...
  reach: 2.5,          // ...on every screen within this many screens of it (they shake too)
  shake: 2.5,          // seconds the screens shake...
  shakeAmp: 7,         // ...this hard at first (pixels)
  fallout: 50,         // fallout drifts down this far either side of the crater (pixels)
  dizzyEvery: [15, 25], // radiated: a dizzy spell every this many seconds (picked at random each time)...
  geiger: 1,           // ...a Geiger counter crackling this long first...
  dizzy: 2,            // ...then this long of blurry vision and running slowly...
  blur: 3.2,           // (how blurry: pixels)
  double: 6,           // (and a doubled image swaying this far beside it)
  slow: 0.5,           // ...at this much of your speed
  soloFire: 30,        // alone: it nukes the fire this many meters back
  shootAt: 260,        // the helicopter coming back is fired on when it's this close to where it'd drop you (pixels)
  missile: 0.9,        // seconds the missile takes to reach it
  hoverLow: 4,         // nobody pressed it: the helicopter comes down to hover this far over the ground (its wheels) while you hop out
};

// The camp's towers (v8.19, owner's design: "a lot of towers", each holding a threat). Always one in sight, spread out; some
// stand on the course (you run between their legs), some behind the fence. Three looks (chosen T1 wooden watchtower, T3 steel
// lattice, T4 concrete), any of them holding any threat: a soldier with terrible aim, a grenade thrower, a sniper, a
// searchlight that calls a truck of soldiers, tear gas
// The camp at war (v8.26, owner: "much more chaotic, like an army base going to war ... closer than usual backgrounds"): a
// busy layer just behind the course, in front of the fence: buildings with soldiers running in and out, soldiers running,
// carrying crates, saluting, diving into trenches; jeeps, trucks, tanks and forklifts; helicopters, jets and parachutes
// overhead; explosions, smoke and tracers on the horizon, searchlights in the sky, sirens, flags, a spinning radar. Calm
// where the camp begins, frantic soon after. Muted and hazy so the course and its dangers stand out. Just for show
const CAMP_CHAOS = {
  depth: 0.7,          // how fast it scrolls by compared to the course (the hills: 0.15-0.3, the fence 0.55)
  ground: 88,          // its ground line (a tile above the course's usual ground, so more of the action shows over it)
  slot: 110,           // one building or yard every this many pixels of it
  ramp: 260,           // pixels into the camp until it's at full chaos (about 2.7 s of running)
  calm: 0.3,           // ...how busy it is at the very start (0-1)
  haze: 0.38,          // how much it's washed out with the sky's colour, so it never fights the course for attention
  boomEvery: 0.7,      // seconds between explosions on the horizon at full chaos
  sound: [0.25, 0.9],  // seconds between faint far-off sounds (gunfire, booms, engines, shouts) at full chaos
};

// Is this slot of the busy background a sniper's watchtower? (shared by the game and the drawing)
function chaosWatchtower(s) { return hash(s, 560) < BG_SNIPER.watch && hash(s - 1, 560) >= BG_SNIPER.watch; }

// Where a tower's soldier stands (his feet) and where its searchlight's lamp sits: the game and the drawing share these.
// Wood: on the floor behind the rail; steel and concrete: inside the hut, seen from the waist up through its window
function towerFeet(tw) { return tw.gy - tw.h + (tw.kind === "wood" ? 6 : tw.kind === "steel" ? 9 : 12); }
function towerLamp(tw) { return tw.gy - tw.h - (tw.kind === "wood" ? 19 : tw.kind === "steel" ? 13 : 11); }
const TOWERS_THREATS = ["soldier", "grenade", "light", "gas"]; // (v8.38: the sniper moved into the scenery's watchtowers, see BG_SNIPER) // what a tower can hold (picked at random)
// The sniper (v8.38, owner: "the snipers with the glare only in the towers IN the background"): he sits in a tall wooden
// watchtower in the camp's busy background (CAMP_CHAOS), just his scope's glint in its hut. Each runner has their own:
// while that tower's on your screen, now and then the glint grows for 1 s, flashes 0.4 s with his aim set where you'll be, then
// a shot only you can be hit by (and only you see): stop when it flashes
const BG_SNIPER = {
  watch: 0.22,        // the share of the busy background's slots that are a watchtower (never two side by side)
  height: 54,         // how tall they stand (their hut over the buildings' roofs)
  every: [2, 4],      // seconds between shots while the tower's in view
  glint: 1,           // the glint growing...
  hold: 0.4,          // ...then flashing, his aim set: stop now
  speed: 700,         // the shot (px/s)
};

const TOWERS = {
  every: [34, 44],     // tiles from one tower to the next (a screen is 50: always one in sight, never two crowded)
  wildEvery: [17, 22], // ...in Wild mode (twice as many). Easy: none
  calm: 14,            // none in the first tiles of a camp
  front: 0.5,          // the chance a tower stands on the course (where the ground under it is flat), not behind the fence (snipers: always behind)
  backBase: 88,        // towers behind the fence stand on this line, the same as the camp's tents (the background's ground, behind the course)
  wake: 230,           // a tower acts while a runner is this close to it (pixels, either side)
  grace: 1.5,          // just back to life, the towers and the truck's soldiers leave you be this long (no aiming at you, their shots pass through)
  shot: 210,           // the soldiers' bullets fly this fast (px/s)...
  soldier: { every: 2, raise: 0.4, burst: 3, gap: 0.12, spread: 0.2, miss: [30, 90] }, // a burst of 3 every 2 s, rifle raised 0.4 s first; terrible aim: each burst aimed 30-90 px to one side of you (all 3 shots), each shot up to 0.2 rad further off
  grenade: { every: 3.4, flight: 0.9, fuse: 2, roll: 55, blast: 22, high: 14, gravity: 320, ahead: 70 }, // thrown to land 70 px ahead of where you'll be, bounces, rolls at you, blows 2 s after the throw (22 px; a jump clears it)
  sniper: { cool: 2.6, glint: 1, hold: 0.4, speed: 700 },    // the glint grows for 1 s; at full (a ping, flashing white) his aim is set on where you'll be if you keep going, and 0.4 s later he fires: stop then. 2.6 s to the next
  // v8.37 (owner): just one searchlight a camp, looking left AND right: its beam sweeps 170 px either side of the tower (5 s there
  // and back); on you 0.5 s out of cover (jumping or not): the truck comes; then it rests 7 s. Cover 60 and 125 px each side
  light: { sweep: 5, far: 170, spot: 12, lock: 0.5, rest: 7, covers: [125, 60, -60, -125], once: 260 }, // (once: tiles before another can come, on a main course that's camp)
  truck: { speed: 280, from: 300, stop: 150, stay: 4, men: 3, every: 1.5 }, // drives in fast from just off the right of the screen (300 px ahead), stops 150 px ahead of whoever was seen, 3 soldiers jump out and shoot for 4 s (a burst each every 1.5 s), then it drives off
  gas: { every: 4.5, flight: 0.9, ahead: 40, life: 4, width: 34, drift: 16, slow: 0.6, blur: 2.6 }, // a canister lobbed at you: a cloud 34 px wide drifting back 16 px/s for 4 s; in it you run at 0.6x and your eyes blur
};

// The camp's tripwires (v8.40, owner's design: "if tripped a flare flies out and a plane flies super fast above and drops a
// barrage of missiles"): a thin wire between two short stakes, low over the ground. Jump it and you're fine; run into it and it
// snaps, a red flare shoots up, and a moment later a jet streaks over dropping missiles along the stretch round you, each
// marking where it'll land first (jump or stop). Each runner trips their own (like the mines); the missiles hit anyone there
const TRIPWIRE = {
  every: 20,           // at least this many tiles between wires...
  chance: 0.021,       // ...and a wire on this many of the spots that fit (v8.42: was 0.08 before the camp went flat: more spots fit now)
  width: 16,           // the wire's length between its stakes (pixels)
  height: 5,           // ...and how high it is: run into it and it trips you, a jump clears it
  flare: 1.1,          // seconds from the snap until the jet arrives
  speed: 700,          // the jet's speed (px/s): super fast
  y: 14,               // how high it flies (from the top of the view)
  missiles: 7,         // missiles in the barrage...
  spread: [-60, 300],  // ...spread along this stretch round where the wire was tripped (pixels, mostly ahead)
  fall: 0.55,          // each one's fall from the jet to the ground (its red mark shows all that time)
  blast: 12,           // the blast catches you this close to where it lands (pixels from its middle)...
  high: 10,            // ...with your feet this low over the ground (a jump clears it)
};

// The camp's landmines (v8.18, owner's design): a small bump in the dirt, a red light blinking on it. Step on one: CLICK, and
// 0.3 s later it blows (jump off it in time, or jump right over it). Caught in the blast, you're thrown about 20 tiles back
// through the air, and the landing kills you. Each runner faces every mine for themselves (like the bear traps)
const MINES = {
  every: 12,           // at least this many tiles between mines...
  chance: 0.032,       // ...and a mine on this many of the spots that fit (about 7 in a camp; v8.42: was 0.12 before the camp went flat)
  fuse: 0.3,           // seconds from the click to the blast
  blast: 36,           // the blast catches you this close to it (pixels from its middle, sideways)...
  high: 14,            // ...with your feet this low over the ground (a jump clears it)
  throwBack: 20,       // you're thrown this many tiles back...
  flight: 1.1,         // ...through the air for this long...
  arc: 50,             // ...this high at the top of the throw (pixels)
};

const CAMP_GUNS = {
  crateEvery: 9,       // at least this many tiles between crates...
  crateChance: 0.16,   // ...and a crate on this many of the spots that fit (about 12 in a camp)
  bullets: [1, 3],     // bullets in a crate
  firstChance: 0.5,    // the share of crates that are steel ammo cans (first come, first served); the rest are shared
  bounce: 150,         // you bounce up off a crate you smash this fast (pixels a second)
  m16: { mag: 12, rate: 8, reload: 1, times: 2 }, // the first one out: 12 to a magazine, 8 shots a second held down, 1 s to reload, 2x the bullets
  pistol: { mag: 6, cool: 0.18, reload: 0.7 },    // everyone after: 6 to a magazine, one shot a press, 0.7 s to reload
  speed: 400,          // bullets fly this fast (pixels a second)...
  dropAfter: 400,      // ...this far (a screen) straight, then start to drop...
  gravity: 300,        // ...this hard (pixels a second, each second)
  life: 3,             // seconds before a bullet that hits nothing is gone
  throwVx: 260,        // the thrown gun: this fast forward...
  throwVy: -60,        // ...and a little up (a flat throw at chest height: it lands about 80 px on)...
  throwGravity: 500,   // ...falling back this hard; whoever it hits is stunned (COCONUT.stun)
  gasMeters: 10,       // alone: each gas can takes the jet this many meters further...
  soloFar: 100,        // ...and it always sets you down at least this many meters ahead of the fire
};

const CAMP_JET = {     // the way back out of the camp for the first one there: a jet parked just past its end, its canopy open
  at: 3,               // its tail is this many tiles past the camp's end (its cockpit 4 tiles further on): jump into the cockpit
  close: 0.4,          // seconds the canopy takes to shut over you...
  pause: 0.3,          // ...then this long before it rolls
  accel: 320,          // it speeds up along the ground this hard (pixels a second, each second)...
  rotate: 170,         // ...lifts its nose at this speed (pixels a second)...
  climb: 0.45,         // ...and climbs away tipped up this far (radians): over the helicopter (it clears its rotors by ~10 px)
  takeoff: 0.5,        // seconds after it leaves the ground your screen fades and you're flown home (see JET)
  fall: 0.4,           // seconds its boarding ladder takes to topple over once it rolls away (it lies there after)
};
const CAMP_HELI = {    // the other way back out of the camp: only the first one to its end gets the jet; the rest take the helicopter
  past: 36,            // it stands this many tiles past the camp's end, on the ground, rotors idling (far enough past the jet
                       // that the jet clears it as it takes off)
  door: 0.5,           // seconds its two doors in the middle take to slide open (or shut)...
  near: 140,           // ...opening when someone in the camp comes this close (pixels; they board once they're open)
  wait: 5,             // you sit in its door; it waits this long for anyone else (from the last one in), then takes off
                       // (v8.14: if nobody else is left in the camp or on the way in, it takes off at once)
  lift: 1.4,           // seconds it climbs away (its doors sliding shut first; then you're flown back to the main course)
  again: 3,            // if anyone's still in the camp, it comes back this long after leaving...
  land: 2,             // ...and lands again (seconds), doors shut, to wait for them: just ahead of the one furthest on
  landAhead: 80,       // (where they'll be when it touches down, if they keep running, and this many pixels more)
  back: 560,           // back on the main course it flies in from this far behind where you'll come out (pixels)...
  speed: 240,          // ...this fast, then hovers while you jump out of the door
  accel: 320,          // (v8.17, smoother) how quickly it speeds up and slows down (pixels a second, each second)...
  brake: 2.2,          // ...slowing as it nears where it drops you (its speed: at most this x the pixels left to go)...
  leave: 220,          // ...and the speed it flies off at, afterwards
  climb: 70,           // at the camp's end: how quickly it speeds up climbing away (pixels a second, each second)
};
const JET = {          // the way back out of the camp
  back: 640,           // it comes in from this far behind where you'll come out (pixels)...
  speed: 320,          // ...flying right this fast...
  height: 18,          // ...this far down from the top of the screen...
  bombEvery: 0.09,     // ...dropping a bomb this often (each marks the ground where it'll land, about half a second ahead)
  blast: 7,            // a bomb blows up anyone whose middle is this close to where it lands (pixels, sideways)...
  blastHigh: 8,        // ...and whose feet are this low over the ground (jump and it misses you)
  chute: 1.4,          // then you parachute down (seconds)
};

// ---- The arcane ruins (the second secret world) ----
// A portal on the main course (one per race): run over the button under it and it bursts on, the aurora pulling
// in anyone close by. Inside, everyone has 60 seconds (one clock, from when it opened) to reach the exit
// portal at the far end; the ruins crumble as time runs out. Escape: the aurora's preservation for good.
// The ruins' electric slabs (v8.5): every platform there is a stone slab with a carved rune post at each end. In a group (2-4
// over one pit) every other slab is live, an arc jumping between its posts, and they all swap together; a slab on its own
// (the sliding one, the high ledge) switches on and off by itself. Standing on a live one: "ZAPPED!" (you die). The ruins'
// crumbling slabs are electric ones instead.
const ELEC = {
  period: 1.5,         // seconds each slab is live, then safe (they swap every 1.5 s)
  warn: 0.4,           // the last this many seconds before a swap: the posts of a safe slab light up, a live one's arc flickers
  // The sliding slab keeps its own time, with its slide (one there-and-back is its period, 2.2-3.2 s):
  movePeriod: 1.6,     // the ruins' sliding slabs are quick (v8.7): there and back in this many seconds (elsewhere 2.2-3.2), so a ride
                       // across takes 0.8 s, before it goes live or the mortar's bomb comes down
  moveLead: 0.15,      // it turns safe this much of a period before it reaches your side of the pit...
  moveSafe: 0.5,       // ...and stays safe this much of a period: all the way across; it goes live as it starts back (hop off)
};

const RUINS = {
  from: 400,           // meters before the portal can turn up (like the sleep mushroom)
  grab: 40,            // turning it on pulls in anyone within this many pixels of it
  floatUp: 9,          // once on, it floats this much higher: you have to jump into it
  ringR: 16,           // the portal ring's radius (pixels)
  gateUp: 33,          // the ruins' clean gateways: how high their ring's middle is above the ground
  hole: 11,            // ...and the swirl's: you go in by touching it
  optUp: 32,           // an optional biome portal (the small floating ring) floats this high above the ground (its middle):
                       // its rocks clear your head by 10 px, so only a jump takes you in (v7.44; it was 22: you ran into it)
  optHole: 8,          // ...and you go in by touching its swirl (this radius), not its ring of rocks
  time: 20,            // seconds to reach the exit portal (from when the portal opened)
  length: 133,         // tiles from where you arrive to the exit portal, with its two biome portals on the way (sized so you can die once and still make it, but not twice: about 17 s clean)
  arrive: 12,          // calm tiles where you arrive
  failBack: 80,        // time's up: thrown back out this many pixels behind where you'd got to
  pullTime: 0.8,       // seconds the aurora takes to pull you in (and the screen to fade)
  buildTime: 1.0,      // seconds the bricks take to build the portal you come out of...
  outTime: 0.35,       // ...you coming out of it...
  breakTime: 0.9,      // ...and it falling apart again
  collapse: [12, 7, 4], // seconds left when the crumbling gets worse (and in the last of these, stones fall and the clock turns red)
  stoneEvery: 0.7,     // last 4 s: a stone falls near each runner about this often (seconds)
  stoneWarn: 0.6,      // ...its shadow grows on the ground this long first
  stoneFall: 0.35,     // ...then it drops this fast (seconds from the top to the ground)
  mix: { flat: 1, step: 3, spikes: 7, gap: 4, moving: 7, laserSword: 3, shooter: 5, gearLaser: 5, storm: 3, laserGate: 7, runeTile: 4 }, // the ruins' sections (v8.7: its only platforms are the sliding slabs, owner's ask; spikes are its fire turrets, shooters its laser eye-stones, saws its laser gates: v7.51; maces its laser swords: v7.52)
  gap: 1,              // flat tiles between its sections: 0 to this
  // biome portals: each visit has two, one on the path (forced: a clean gateway you run through) and one optional
  // (a small floating ring of stones you jump into), each sending you through a short, packed stretch of a biome
  legLength: [20, 25], // tiles of biome in a stretch
  timeBonus: 2,        // an optional one: make it back out of its stretch and your clock gets this many seconds more
  forcedChance: 0.5,   // v7.63: a visit only has the forced one half the time (the optional one always comes)...
  forcedAt: [4, 10],   // ...tiles after the calm arrival from which the forced one comes next (it waits for the section in hand: usually 10-35 in)
  optionalAfter: [2, 6], // ...and the optional one, this many tiles after you're back from the forced one's stretch...
  optionalAlone: [30, 70], // ...or with no forced one, this many tiles after the calm arrival
                       // (a race that's all ruins: each forced one on the main course comes half the time too)
  legGap: 1,           // flat tiles between a stretch's sections (packed closer than usual, 1-3, but always somewhere to stand)
  legSqueeze: { default: 2, gap: 4, shooter: 3, flytrap: 11, sinkhole: 5, snowball: 4, quicksand: 3, tumbleweed: 8 }, // ...each section's run-up and landing cut to this many tiles (flytraps need room to bait them, sinkholes and snowballs a little to read them)
  legWild: true,       // a stretch is built the Wild way: its dangers faster and nastier (v7.17: much harder)
  legMix: {            // what a stretch is made of: mostly that biome's own dangers, plus compact traps, so it's packed (v7.19)
    prairie: { trap: 6, spikes: 4, mace: 3, saw: 3, shooter: 3, gap: 3 },
    snow: { icicles: 6, snowball: 4, ice: 4, spikes: 4, gap: 3, mace: 1, saw: 1 },
    desert: { quicksand: 6, spikes: 5, tumbleweed: 3, gap: 4, saw: 2, sinkhole: 1 },
    jungle: { spikes: 7, gap: 4, saw: 3, mace: 3, shooter: 2, flytrap: 1 }, // (flytraps and sinkholes need lots of calm ground round them, so they're rare in here)
  },
};

// The ruins' fire turrets (in place of spikes): stone vents in the ground with a teal flame running along the
// row one turret at a time, left to right and back. Low flames you jump; tall ones you follow behind (the flame
// rests a moment at each end, so you can get off the row); some switch between the two as they go.
const FIRE_ROW = {
  speed: [6, 10],      // turrets a second the flame runs along the row (you run 12: slow ones half your speed, fast ones a little slower than you)
  fast: 2 / 3,         // the top third of that range counts as fast (a fast row's second flame is always low)
  rest: 0.55,          // seconds it rests (out) at each end before running back
  low: 11,             // a low flame's height (pixels): jump it
  tall: 46,            // a tall one's (higher than a jump: slip through behind it)
  kinds: { low: 4, tall: 3, switch: 3 }, // how likely each kind is (switch: tall and low on alternate turrets). A flame
                       // is only ever tall while running right (the way you run, so you follow it); coming back it's low
  second: 6,           // rows this long or longer, with a low flame, can have a second flame: low on a fast row, low
                       // or switching on a slow one (tall and switching rows never get a second flame)
  single: [0.8, 0.9],  // a row of one: flame on this long, then off this long (seconds)
};

// The ruins' laser eye-stones (in place of spike shooters): the eye opens, its corners glow and aim lines show
// where its four diagonal beams will go; then they're there at once, all the way to whatever they hit
const EYE = {
  warn: 0.4,           // seconds of warning (eye open, aim lines)
  beam: 0.5,           // seconds the beams stay on
  reach: 420,          // the furthest a beam goes (pixels), if nothing stops it
};

// The ruins' gear lasers: a carved post with a big gear on top carrying a laser. It turns, clicks into place
// pointing somewhere downwards (picked at random), warns, fires, and turns again. Faster ones
// sometimes click into place and turn on without firing (a fake-out).
const GEAR_LASER = {
  turn: 0.6,           // seconds turning (fast ones: turnFast)
  turnFast: 0.38,
  hold: 0.25,          // after the click, before the warning starts
  warn: 0.4,           // seconds of warning (energy up the barrel, the lens glowing, an aim line)
  beam: 0.5,           // seconds the beam stays on
  fastChance: 0.35,    // share of gear lasers that are fast
  fakeChance: 0.3,     // a fast one's chance, each time, of not firing
  heights: [5, 10],    // tiles from the ground up to its gear (6 sizes; the tallest ones step the ground down to fit)
  below: [40, 50, 60, 70], // where it can point: always some way down, this many degrees below flat, to the left or
                       // the right (on a circle: 220-250 and 290-320 degrees; never straight down along its own post)
  minTurn: 30,         // degrees: a new aim closer than this to the last one spins it right round instead
  backChance: 0.5,     // each turn: the chance it turns anticlockwise instead of clockwise
};

// The ruins' storm engine: a carved stone engine with a cog in its window and a gyroscope of two stone rings on an iron
// yoke. On its own timer it spins the rings up and fires a ball of lightning that drifts after the nearest runner,
// pulsing and growing more unstable, until it blows up. Touching the ball zaps you; the blast catches anyone near.
const STORM = {
  period: [3.2, 4.2],  // seconds between balls (each engine its own; balls can overlap)
  charge: 1.2,         // ...the last this-many of them spinning up (the cog, pipes and rings show it)
  life: 3,             // a ball lasts this long, then blows up
  warn: 0.6,           // ...the blast line showing for its last this-many seconds
  blast: 40,           // the blast reaches this far from the ball (pixels: 5 tiles)
  speed: 48,           // a ball drifts after the nearest runner at this speed (half yours)...
  launch: 140,         // ...after a burst out of the engine, straight at where they were, starting this fast...
  boost: 1,            // ...and easing down over this long
  turn: 2.4,           // how fast it can turn towards its runner (radians a second)
  touch: 5,            // touching it (within this many pixels of the ball's middle) zaps you
  rise: 50,            // where the ball forms: this high above the ground
  sense: 300,          // it only fires with a runner this close (so balls don't pile up with no one near)
  boom: 0.35,          // the explosion lasts this long
};

// The ruins' laser sword (v7.52, in place of the mace there): a laser blade hanging from a gear under a stone arch,
// swinging like a mace. It stretches as it swings, so its tip always touches the ground: you can't jump it or slip under
// it. Each time it swings through the middle it switches off for a moment: that's when you go. Just before it lights
// again its outline flickers back faintly.
const LASER_SWORD = {
  period: [2, 3.5],    // seconds for one swing there and back (each sword its own)
  swing: 25,           // how far it swings each way (degrees from straight down)
  up: 60,              // its pivot (the gear's hub) this high above the ground
  off: 0.4,            // seconds it's off around the middle of each swing
  ghost: 0.2,          // ...its outline flickering back for the last this-many of them
  thick: 3,            // how thick the blade is (pixels)
};

// The ruins' rune tiles: ground tiles like any other (grass on top), with a crack of blue light in them. Set one off and
// it bursts, throwing whoever's close away from it: which way depends on where you are when it goes, so each kind has its
// own timing. It never hurts you itself (where you land is up to you), and it only goes off once, for everyone.
const RUNE_TILE = {
  kinds: {           // trigger: "step" (someone stands on it), "over" (someone's middle is over it) or "near" (someone comes
                     // within `near`); delay: then it bursts
    small: { trigger: "step", delay: 0.3 },  // a small crack: running on, you're past it when it goes: thrown forward
    medium: { trigger: "over", delay: 0 },   // a medium crack: goes off right under you: thrown up
    large: { trigger: "near", delay: 0.05 }, // very cracked: bursts as you come near: thrown back
  },
  near: 26,          // "near": someone's middle within this far of its middle (pixels)
  reach: 30,         // the burst throws anyone whose middle is within this far of its middle
  under: 5,          // ...straight up if they're within this far either side of its middle...
  up: 375,           // ...this fast (twice a jump's height)
  side: 110,         // ...otherwise away from it this fast (about 7 tiles in all)...
  lift: 220,         // ...with this much lift
  stun: 0.5,         // no control for this long while you're thrown
  boom: 0.5,         // the burst's light and flying chips last this long
};

// The ruins' lightning mortar: a rune cannon on a turntable, just one at a time (one per trip into the ruins; in a race
// that's all ruins, one per stretch of the course). Every few seconds it turns to face whichever runner is farthest from
// it, however far, and lobs a heavy iron bomb with lightning glowing in its lens just behind where they'll be if they keep going: its blast only
// just misses them (slow down, stop or turn back, and it's on you).
// There's no mark on the ground: watch the sky. It blows up the moment it lands, a real explosion that catches anyone
// close. Touching the bomb itself doesn't hurt.
const MORTAR = {
  period: 4,           // seconds between shots
  turn: 0.5,           // it turns to face its runner over this long...
  charge: 0.8,         // ...then its coils light up for this long, then it fires
  rise: 0.9,           // a bomb climbs to the top of the screen for this long, slowing as it goes up...
  glide: 384,          // ...a far shot then glides along the top of the screen, crossing the ground this fast (4x your
                       // speed: any slower and a shot chasing someone running away takes ages)...
  fall: 0.5,           // ...and at the end it drops straight down onto its spot like a stone, faster and faster: it's
                       // heavy. A shot up to rise x glide away takes just rise + fall (1.4 s)
  top: 12,             // the top of its flight: this far below the top of the screen (pixels)
  stretch: [250, 450], // a race that's all ruins: one mortar per stretch of this many tiles (only that one fires)
  blast: 40,           // the explosion catches anyone this close (pixels: 5 tiles)
  miss: 3,             // v7.53: it lands just behind where you'll be if you keep going, its blast's edge this far short of you
  boom: 1.6,           // the explosion (fireball, shards, smoke) lasts this long; its scorch mark a little longer
  slabClear: 16,       // (v8.7) it holds its shot when you, or where its bomb would land, are at a sliding slab's pit (or this close)
};

// The ruins' laser gate: two chain lifts (carved posts with cogs, the emitters hanging on chains, counterweights) with a laser strung between them that
// slides up and down the whole time and blinks on and off. Time it, and jump it or run under it.
const LASER_GATE = {
  width: [5, 12],      // tiles between the two emitters (v7.51; it was 4-12)
  on: 0.25,            // seconds each shot lasts. It shoots just twice per trip down and back up: once on the way up,
                       // once on the way down (each gate at its own point, somewhere through the middle of the slide)
  shotAt: [0.25, 0.75],// ...how far through the slide (0: one end, 1: the other)
  off: 1.2,            // (unused since v7.39)
  rhythm: [0.85, 1.2], // (unused since v7.39)
  warn: 1,             // a dotted line shows where it is for the last this-many seconds before each shot
  low: 4,              // the beam slides between this high above the ground (at your feet)...
  high: 46,            // ...and this high (above any jump)
  sway: [2.2, 3.6],    // seconds for one trip down and back up (each gate its own)
  thick: 3,            // how thick the beam is (pixels)
  vertical: 0.5,       // share of gates that are vertical (v7.51): an arch over the course, the laser in a gear on a chain
                       // under it, its beam straight down to the ground, sliding left and right (same shots and warning)
  archUp: 66,          // ...the arch's chain this high above the ground (the beam starts lower, at the lens: you can't jump it)
  edge: 12,            // ...the gear runs between this far in from each pillar
};

// The ruins' gift: the aurora's preservation. Aurora lights circle round you: they block one death (anything
// but the fire or a pit), then fade and come back after `recharge`. (Just a shield: v7.16 took its push away.)
const AURORA = {
  recharge: 5,         // seconds until the lights are back
  grace: 0.8,          // after blocking a death, nothing can hurt you for this long (to get clear)
};

// The enchanted forest's gift: whoever makes it out has magic feet for the rest of the race. Magic holds
// them up over every hole: a glowing bridge fades in across a pit or a river as they come near it (and
// anyone, the other player too, can use it while it's there). Quicksand, sinkholes and thin ice still go
// off under them (the sand swirls, the sinkhole spins open, the ice breaks), but a bridge catches them.
const MAGIC_FEET = {
  near: 48,          // a bridge fades in over a pit or river once you're this close to it (pixels)
  fadeIn: 0.3,       // seconds it takes to fade in (it holds you up straight away)
  stay: 2,           // once you've left it, it stays this long (for whoever's behind you)...
  fade: 1,           // ...then flickers and fades away over this long (never while someone's standing on it)
  maxTiles: 60,      // the longest a bridge gets (tiles)
  reach: 16,         // its magic shows in a little stretch under whoever's on it: this far each side of them (pixels)
};

// The enchanted forest's other gift: coming out of it, you're holding its roots (a power for S / Down; it
// replaces whatever you held). Use it and roots of dark wood burst out of the ground round the other
// player, wherever they are, and grab them: one coils round them tight while four more take turns
// stabbing them. Mashing jump tears them free sooner. Then the roots fling them back onto safe ground, and
// just before they land one last root shoots up out of it and impales them.
// Alone (there's nobody to grab): once the fire gets close, the roots burst up and hold the fire back.
const ROOTS = {
  hold: 5,           // seconds they're held and stabbed...
  minHold: 2.5,      // ...but mashing jump tears them free sooner, down to this
  tear: 0.4,         // ...each jump press takes this much off
  rise: 0.25,        // seconds the roots take to burst up and coil round them
  stabEvery: 0.3,    // the stabbing roots take turns: a stab this often
  throwBack: 24,     // then they're flung back about this far (pixels: 3 tiles), or as far as it takes to reach safe ground
  throwTime: 0.6,    // ...taking this long...
  throwArc: 22,      // ...this high
  impaleAt: 0.85,    // the last root shoots up once the throw is this far along (they're just above the ground)...
  impaleRise: 0.08,  // ...taking this long to reach them
  linger: 0.8,       // then it stays a moment before sinking back
  fireNear: 110,     // alone: the roots go off by themselves once the fire is this close (pixels)...
  wallTime: 5,       // ...and hold it back for this long, then sink back into the ground
};

// The enchanted forest's bouncy mushrooms: now and then a wide gap has 2-4 giant orange mushrooms growing up
// out of it on long twisting stems. Land on one and it bounces you: the faster you land, the higher you go
// (and you can always bounce on the spot while you wait). Press jump just as you land for a super bounce:
// much higher, but you spin round and round and can't steer until you land on solid ground. Some sway
// left and right; some are rotten and pop after one bounce (each player has their own, like the crumbling
// platforms, and they come back when you respawn).
const BOUNCY = {
  count: [2, 4],       // mushrooms in a gap
  spacing: [36, 46],   // pixels from one cap's middle to the next (an ordinary bounce carries you about 50)
  heights: [10, 26],   // how far above the banks their caps are (pixels)
  edge: [22, 30],      // from the edge of a bank to the middle of the nearest cap (pixels)
  capW: 22,            // a cap's width (pixels)
  bounce: 240,         // the gentlest bounce sends you up this fast (a jump is 265)...
  keep: 0.9,           // ...landing faster bounces you up at this share of the speed you came down at...
  maxBounce: 330,      // ...up to this
  superBounce: 1.35,   // press jump just as you land (PHYSICS.jumpBuffer): this much higher, and you spin
  spin: 14,            // ...this fast (turns a second, in radians), with no steering until you're on solid ground
  swayChance: 0.7,     // chance one sways left and right (never two in a row, nor right after a rotten one)...
  swayAmp: [10, 16],   // ...this far each way (pixels)...
  swayPeriod: [2.6, 3.4], // ...taking this long to swing there and back
  swayReach: 0.5,      // it only has to come in reach as it swings your way (you can bounce on the spot and wait):
                       // for at least this much of its swing
  rotChance: 0.25,     // share that are rotten...
  rotWobble: 0.3,      // ...wobbling this long after your bounce, then gone (for you)
  squash: 0.25,        // seconds a cap squashes and springs back after a bounce
};

// The enchanted forest's Mushroom Lobbers: a lumpy lilac puffball on a short stem, with a purple pore on its
// upper front. It always leans toward the nearest runner within range and squashes down to lob a little
// glowing mushroom at them, up and over in an arc: where they are, where they'll be, or just behind them.
// Red kills you; green poisons you (your screen goes wild) and kills you a few seconds later; pink floats you
// away up off the top of the screen; blue wakes you up, back on the main course with no gifts.
const LOBBER = {
  range: 260,          // it lobs at the nearest runner within this far of it (pixels)
  every: 1,            // seconds between lobs
  squash: 0.2,         // seconds it stays squashed down as it spits
  speed: 200,          // its lobs cross the ground about this fast (pixels a second; running is 96)...
  flight: [0.95, 1.15], // ...taking between these many seconds in the air: high lobs, 60-85 pixels up, near or far
  gravity: 520,        // how hard they fall
  behind: 26,          // a lob "just behind you" lands this far behind (pixels)
  aims: { at: 1, ahead: 1, behind: 1 }, // how likely each aim is: where you are, where you'll be, just behind you
  kinds: { red: 3, green: 3, pink: 3, blue: 1 }, // how likely each mushroom is (blue is rare)
  poison: 3,           // green: seconds until the poison kills you
  float: 110,          // pink: you float up this fast (pixels a second)...
  floatMax: 2.5,       // ...and once you're off the top of the screen (or after this long, stuck under something) you die
  hit: 2,              // a lob's hit box: this far each way from its middle (pixels)
  // The Spore Lobber (v7.56): a darker one that only grows from Leave's seeds (one alive at a time on a course). As
  // soon as it's grown it lobs a quick burst at the nearest runner in range, then withers away into the ground
  dark: {
    chance: 0.5,       // a seed attack makes one (in place of one of its seeds) this often, if none is alive
    shots: 10,         // it lobs this many...
    squash: 0.05,      // ...squashing down this long for each one (then back up before the next)...
    every: 0.1,        // ...one every this many seconds (aimed like a Lobber's: where you are, where you'll be, just behind you)...
    kinds: { red: 3, green: 3, pink: 3 }, // ...never a blue one
    wither: 1,         // ...then swells up and bursts in a puff of dark spores (v7.59), gone for good after this long
  },
};

// The enchanted forest's alive trees: they look just like the trees in the background (only swaying a little,
// a branch twitching now and then). Come close and the ground cracks where you'll be, and a sharp root shoots
// up there, higher than any jump: stop short (like baiting a flytrap), then run past while it pulls its root
// back in. Each tree's first attack is a grab instead: wider and quicker, and it pulls you down under the
// ground, and you wake up back on the main course (like a blue Lobber mushroom).
const ALIVE_TREE = {
  windup: 0.4,         // the ground at its trunk cracks this long before the root comes up there...
  grabWindup: 0.32,    // ...a little quicker for its first attack, the grab
  // (it notices you from just far enough that running straight in, you reach its trunk as the root comes up)
  reach: 4,            // the root hits this far each side of its trunk (pixels)...
  grabReach: 12,       // ...the grabbing root, further
  tall: 42,            // how high the root reaches (higher than any jump)
  rise: 0.08,          // seconds it takes to shoot up...
  hold: 0.35,          // ...stays up...
  sink: 0.4,           // ...and takes to pull back in
  rest: 1.2,           // after that, seconds before it can strike again: time to run past
  burst: 0.15,         // seconds the mound takes to burst apart as the root comes out (just for show)...
  close: 0.9,          // ...and the hole it struck from to fill back in (the loose earth pushed back in, the grass regrowing)
  fling: 30,           // a grab: it flings you this high (pixels)...
  flingTime: 0.16,     // ...this fast...
  wrapTime: 0.2,       // ...coils round you up there this long...
  yankTime: 0.14,      // ...and yanks you down into the dirt this fast (then you wake up on the main course)
};

// Leave, the enchanted forest's walking tree: it looks just like the trees in the background, but bare, and walks on
// its roots, slamming them down one at a time. It stands near the start of 1 in 3 forest stretches on the main course
// (from 400 m) and just behind where you wake in 1 in 5 dream forests, and wakes once someone is past it. Then it follows
// for the rest of that forest (it never leaves it): at the left edge of the screen of whoever is furthest behind,
// hurrying to keep up, and otherwise creeping at you at a third of your speed. Every few seconds it stands still and
// attacks: its roots (a spike bursting up where you'll be), its leaves (three bursts: jump the low ones, stay down under
// the high ones) or its seeds (Lobbers and spore mushrooms sprouting round whoever is in the lead). Touch it and it
// grabs you, throws you forward and spikes you.
const LEAVE = {
  chance: 1 / 3,       // a forest stretch on the main course (a forest biome, or each stretch of a race that's all forest) has one this often...
  dreamChance: 1 / 5,  // ...and a dream forest (asleep under the sleep mushroom), this often
  startIn: 2,          // on the main course it stands this many tiles past the forest's sign (or at 400 m, if that's later)...
  wakeBehind: 90,      // ...and in a dream forest, this far behind where you wake (pixels)
  endRoom: 24,         // it stops this far before its forest ends (pixels), and stays there for good
  edge: 40,            // where it keeps up: this far in from the left edge of the screen of whoever is furthest behind (pixels)
  catchUp: 170,        // how fast it hurries to get back there (pixels a second; you run 96)...
  creep: 32,           // ...and creeps at you otherwise (a third of your speed)
  stride: 0.4,         // seconds a step takes at a creep (a root lifted, swung forward and slammed down; quicker when hurrying)
  body: [-12, 14],     // touching it: this far either side of its trunk (pixels, its roots included)...
  bodyUp: 70,          // ...up to this high (you can't jump over it)
  firstAttack: 2,      // seconds after it wakes before its first attack
  every: [3, 4],       // seconds from one attack starting to the next...
  rest: 1,             // ...but at least this long after one is done (while it attacks it keeps creeping, but never hurries)
  // Roots: its front roots (one, or two if both of you can see it: one each) curl up beside it and slam down into the
  // ground in front of it; a glow races underground to where you'll be, the ground cracks there, and a spike bursts up
  rootRise: 0.6,       // seconds its roots take to rise...
  rootHold: 0.4,       // ...held up...
  rootSlam: 0.1,       // ...and slammed down
  aim: 0.7,            // it aims where you'll be this long after the slam (running on; standing still or walking back: right at you)
  glow: 0.1,           // the glow takes this long to race there underground...
  crack: 0.6,          // ...then the ground cracks and glows for this long before the spike
  spikeReach: 4,       // the spike hits this far each side of its middle (pixels)...
  spikeTall: 42,       // ...this high (higher than any jump: stop short of the crack)
  spikeRise: 0.08,     // seconds it takes to burst up...
  spikeHold: 0.35,     // ...stays up...
  spikeSink: 0.4,      // ...and sinks back in
  rootsOut: 0.4,       // then it pulls its roots back out of the ground (seconds)
  // Leaves: it grows a canopy, then three bursts, each tearing a third of its leaves off: all low (skimming the
  // ground: jump them) or all high (at jump height: stay down), 50/50 each
  grow: 0.8,           // seconds its leaves take to grow...
  volleys: [1.3, 2.3, 3.3], // ...and when each burst comes (seconds from the start)
  perVolley: 24,       // leaves in a burst (a third of its canopy)
  gather: 0.3,         // seconds they take to swoop down from its branches into a bunch in front of it...
  ahead: 24,           // ...this far in front of its trunk (pixels)
  jitter: 8,           // the bunch: this far either way (pixels)...
  spread: 0.06,        // ...and the last leaf leaves this long after the first (seconds)
  leafSpeed: [272, 288], // then they fly at you this fast (pixels a second): the bunch passes a runner in about a third
                       // of a second, and a jump stays over a low burst for half a second (see the README)
  low: [3, 9],         // a low burst: leaves this high above the ground (pixels)...
  high: [18, 31],      // ...and a high one (you're 11 tall: standing, it goes over you)
  leafRange: 640,      // pixels they fly before they're spent
  regrow: 15,          // seconds after a leaf attack before it can grow leaves again
  // Seeds: it shakes its branches and flings 3-5 seeds in high arcs, landing round the runner in the lead
  seeds: [3, 5],
  shake: 0.5,          // seconds it shakes its branches first
  seedEvery: 0.08,     // seconds between seeds
  seedFlight: 1.2,     // seconds a seed is in the air
  seedSpots: [-30, 90], // where they land: from this far behind the leader to this far ahead (pixels, where the leader will be as they land)
  seedGap: 22,         // at least this far apart, and from other mushrooms (pixels; a spore mushroom needs more room)
  sprout: 1,           // seconds a seed lies glowing on the ground before it sprouts...
  growUp: 0.8,         // ...and the mushroom takes to grow (it stays for good)
  kinds: { lobber: 6, red: 1, blue: 1, green: 1, pink: 1 }, // what grows: 60% a Lobber, 10% each spore mushroom
  // Touch it: a root grabs you, lifts you, throws you forward, and a spike comes up where you land
  grabLift: 0.35,      // seconds it takes to lift you...
  throwTime: 0.6,      // ...throw you...
  throwDist: 80,       // ...this far forward (pixels: or further, to safe ground)...
  throwArc: 34,        // ...this high
  clear: 40,           // you never come back to life closer than this in front of it (pixels, from its front)
};

// The forest's spore mushrooms: spores drift down from under the cap all the time, and running
// under one you'll most likely catch one on your head (about 9 times in 10). Each color does something different (they stack).
const SPORES = {
  kinds: ["red", "blue", "green", "pink"],
  time: 10,            // seconds red, blue and green last...
  floatTime: 5,        // ...and pink
  speed: 1.4,          // red: you run this much faster
  jump: 1.5,           // blue: you jump this much higher
  floatRise: 14,       // pink: you drift up this fast (pixels a second), still moving left and right
  count: 5,            // spores falling under a cap at once
  fall: 2.2,           // seconds a spore takes to fall from the cap to the ground
  capW: 34,            // the cap's width (pixels)
  stem: 27,            // how high the cap's underside is
  height: 40,          // how tall it is
  lean: 9,             // how far over its curved stem leans (the cap is this far to one side of its foot)
};

const SHOOTER = {
  speed: 80,    // how fast its spikes fly
  range: 160,   // how far a spike flies before it's gone
  warn: 0.45,   // seconds the shooter glows and shakes before each volley
};

// Prairie: bear traps lying in the grass, and bushes to hide in (some with a trap inside)
const TRAP = {
  sizes: [4, 6, 8],  // jaw radius in pixels: small, medium, large
  wiggles: [4, 8],   // small / medium: wiggles (left, right, left...) to get free (a large one kills)
  inBush: 0.18,      // chance to try hiding a trap in a bush (some have no room for one: about 10% end up with one)
};
const SCATTER = {   // traps and bushes sprinkled all over the prairie, not just in their own sections
  trap: 0.028,      // chance per column to try a trap there (most spots don't fit)
  bush: 0.03,       // ...and a bush
  sink: 0.05,       // desert: chance per column to try a sinkhole there
  pond: 0.04,       // snow: ...and thin ice
  flytrap: 0.02,    // jungle: ...and a flytrap
  behind: 24,       // done this many tiles behind the newest section, once its neighbours are built
};
// Desert: little holes in the sand. Step too close and it spins open and pulls you in.
const SINK = {
  hole: [3, 5, 7],          // half width of the little hole you can see: small, medium, large
  catch: [8, 11, 12],       // step (on the ground) this close to its middle and it gets you
  funnel: [[11, 9], [16, 13]], // [half width, depth] of the hole a small / medium one opens into
  gap: 2,                   // a large one caves in to a gap this many tiles either side (5 wide)
  period: 0.9,              // stuck inside: the sand pours in, but stops every this many seconds...
  calm: 0.2,                // ...for this long: jump then to get out
  pull: 0.3,                // seconds to slide down to the bottom
  slip: 0.5,                // jump at the wrong moment and you slide back: no getting out for this long
};
// Snow: patches of thin ice over a frozen pond. Walk on it and it holds; jump on (or off) it,
// or both stand on it at once, and it breaks: you're frozen in the icy water.
const THIN_ICE = {
  widths: [7, 12],   // how many tiles long a patch is (random in this range)
  perBiome: [2, 3],  // every snow biome gets at least this many patches (random in this range)
  crackGrow: 0.6,    // seconds a fresh crack takes to spread out
  breakTime: 0.8,    // seconds the ice takes to crack all over and break up when it gives way
  jumpsToBreak: 3,   // frozen in: jumps it takes to break out of the block of ice
  sink: 4,           // how far into the water you sink (pixels)
};
const BUSH = {
  sizes: [[16, 14], [22, 15], [30, 17], [40, 20]], // [width, height] in pixels
};

const SAW = {
  sizes: [6, 9, 12], // blade radius in pixels: small, medium, large
  spin: 14,          // how fast the blades spin (radians per second)
};

const MACE_RADIUS = 5;   // how close a mace's ball can get before it hits you

const FALLING = {
  shakeTime: 0.5,    // seconds a crumbling platform shakes before it drops
  gravity: 600,
};
