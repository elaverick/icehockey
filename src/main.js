import {
  PERIOD_SECONDS, CLOCK_RATE, WORLD, GOAL_LINE_LEFT_X, GOAL_LINE_RIGHT_X, GOAL_HALF_WIDTH, NET_DEPTH,
  clamp, normalize, directionIndex, formatClock, shotVelocity, isGoalLineCrossing,
  isIcingAttempt, resolveBoardBounce, accelerate,
  FACEOFF_DURATION_SECONDS, updateFaceoffAdvantage, faceoffWinProbability, resolveFaceoffWinner
} from './game-core.js';

const VIEW = { width: 1280, height: 720 };
const ICE = { left: WORLD.left, right: WORLD.right, top: WORLD.top, bottom: WORLD.bottom, centreX: WORLD.centreX, centreY: WORLD.centreY };
const GOAL_Y = WORLD.centreY;
const GOAL_HALF = GOAL_HALF_WIDTH;
const PUCK_DRAW_WIDTH = 18;
const PUCK_DRAW_HEIGHT = 17;
const CROWD_HEIGHT = 120;
const GLASS_HEIGHT = 60;
const BOARD_HEIGHT = 80;
const TEAMS = [
  { index: 0, name: 'Portland Pioneers', short: 'PIONEERS', direction: 1, primary: '#e94750', secondary: '#fff1d1', trim: '#b52b45', score: 0, penaltyTime: 0, penaltyPlayer: null },
  { index: 1, name: 'Oslo Icebreakers', short: 'ICEBREAKERS', direction: -1, primary: '#233fb1', secondary: '#ffd15c', trim: '#121f68', score: 0, penaltyTime: 0, penaltyPlayer: null }
];
const ROLE_LAYOUT = [
  { role: 'C', x: -80, y: 0 },
  { role: 'LW', x: -205, y: -205 },
  { role: 'RW', x: -205, y: 205 },
  { role: 'LD', x: -380, y: -105 },
  { role: 'RD', x: -380, y: 105 }
];
const $ = (id) => document.getElementById(id);
const ui = {
  homeScore: $('home-score'), awayScore: $('away-score'), clock: $('clock'), period: $('period-label'),
  status: $('game-status'), bottomStatus: $('bottom-status'), pause: $('pause-button'),
  pauseOverlay: $('pause-overlay'), periodOverlay: $('period-overlay'), callout: $('center-callout'),
  calloutTitle: $('callout-title'), calloutSubtitle: $('callout-subtitle'), toast: $('toast'),
  intermissionKicker: $('intermission-kicker'), intermissionTitle: $('intermission-title'),
  intermissionSubtitle: $('intermission-subtitle'),
  faceoffOverlay: $('faceoff-overlay'), faceoffTimer: $('faceoff-timer'),
  faceoffPrompt: $('faceoff-prompt'), faceoffHint: $('faceoff-hint'),
  faceoffMeter: $('faceoff-meter'), faceoffFill: $('faceoff-progress-fill'),
  faceoffMarker: $('faceoff-marker'),
  selectedPlayerName: $('selected-player-name'),
  selectedPlayerDetail: $('selected-player-detail'),
  selectedPlayerHealthValue: $('selected-player-health-value'),
  selectedPlayerHealthTrack: $('selected-player-health-track'),
  selectedPlayerHealthFill: $('selected-player-health-fill'),
  homeRosterList: $('home-roster-list')
};

const canvas = $('game-canvas');
let renderCanvas = canvas;
let context = canvas.getContext('2d', { alpha: false });
let pixiTexture = null;
let rendererName = 'Canvas fallback';
let pixiApplication = null;
let pixiDisplay = null;
let audioContext = null;
let spriteSheet = new Image();
spriteSheet.src = './assets/players.png';
let spritesReady = false;
spriteSheet.addEventListener('load', () => { spritesReady = true; });
let puckSprite = new Image();
puckSprite.src = './assets/puck.png';
let puckSpriteReady = false;
puckSprite.addEventListener('load', () => { puckSpriteReady = true; });

// Arena art is generated from the concept artwork and kept as separate
// world-space layers so the scrolling camera reveals the stands and glass.
const arenaArt = {
  ice: new Image(), crowd: new Image(), boards: new Image(),
  iceReady: false, crowdReady: false, boardsReady: false,
  icePattern: null, patternContext: null
};
arenaArt.ice.src = './assets/arena/ice-tile.png';
arenaArt.crowd.src = './assets/arena/crowd-strip.png';
arenaArt.boards.src = './assets/arena/boards-strip.png';
arenaArt.ice.addEventListener('load', () => { arenaArt.iceReady = true; });
arenaArt.crowd.addEventListener('load', () => { arenaArt.crowdReady = true; });
arenaArt.boards.addEventListener('load', () => { arenaArt.boardsReady = true; });

const keys = new Set();
const pressed = new Set();
const released = new Set();
const gamepads = new Map();
let previousContextualHeld = false;
let previousActionHeld = false;
let contextualInputMode = null; // pass | switch
let contextualActorId = null;
let manualSelectionCycleActive = false;
let currentInput = { passHeld: false, actionHeld: false };
let lastGamepadButtons = [];
let lastFrame = performance.now();
let hudAccumulator = 0;
let toastTimer = 0;
let calloutTimer = 3.8;
let faceoffCountdown = 0;
const faceoff = {
  active: false, phase: 'idle', timeRemaining: 0, setupRemaining: 0,
  dropRemaining: 0, homeStickJabTimer: 0, awayStickJabTimer: 0, progress: 0,
  taps: 0, winnerTeam: null, resultTimer: 0
};
let manualSelectTimer = 0;
let checkCooldown = 0;
let successfulChecks = 0;
let checkAttempts = 0;
let passCount = 0;
let lastPassActorId = null;
let actionReleaseCount = 0;
let lastActionRelease = null;
let lastCheckAttempt = null;
let intermissionTimer = 0;
let previousState = 'live';
let lastSelected = null;
let selectedPlayerId = null;
let camera = { x: WORLD.centreX, y: WORLD.centreY };
let goalFlash = 0;
let goalBanner = '';
let particles = [];
let state = 'live'; // live | paused | intermission | complete
let gameSeconds = PERIOD_SECONDS;
let period = 1;
let homeDirection = 1;
let matchElapsed = 0;
let activeRulesMessage = '';
let icingLaunch = null;

const puck = { x: WORLD.centreX, y: WORLD.centreY, vx: 0, vy: 0, owner: null, lastTouchTeam: null, lastShot: null, trail: [] };
const teams = TEAMS.map((team) => ({ ...team, players: [] }));

const PLAYER_HEALTH_MAX = 100;
const PLAYER_SPEED_DEFAULT = 100;
const PLAYER_FEISTINESS_DEFAULT = 50;
const CHECK_HEALTH_DAMAGE = 18;
const SPRINT_HEALTH_DRAIN_PER_SECOND = 2.4;
const OFF_PUCK_HEALTH_REGEN_PER_SECOND = 1.2;
const SPRINT_SPEED_MULTIPLIER = 1.28;
const BASE_AGGRESSION_GAIN = 8;
const RESERVE_LINES = [2, 3];
const PLAYER_NAMES = [
  [
    'Mason Rourke', 'Caleb Mercer', 'Owen Pike', 'Luca Hayes',
    'Finn Callahan', 'Theo Bennett', 'Graham Voss', 'Eli Navarro',
    'Jack Rowan', 'Miles Carter', 'Asher Quinn', 'Noah Bishop',
    'Remy Clarke', 'Cole Dawson', 'Ellis Ward', 'Jude Sullivan'
  ],
  [
    'Soren Vik', 'Erik Lund', 'Mikkel Dahl', 'Jonas Berg',
    'Anders Nygaard', 'Leif Solberg', 'Kasper Moen', 'Emil Strand',
    'Nils Hauge', 'Oskar Velde', 'Tobias Aasen', 'Magnus Eide',
    'Henrik Foss', 'Elias Ronning', 'Victor Lunde', 'Aksel Berg'
  ]
];

function player(teamIndex, number, role, x, y, goalie = false, line = 1, active = true) {
  return {
    id: `${teamIndex}-${number}`, team: teamIndex, number,
    name: PLAYER_NAMES[teamIndex][number - 1] ?? `Player ${number}`, role, goalie, line,
    x, y, vx: 0, vy: 0, aimX: teamIndex === 0 ? 1 : -1, aimY: 0,
    active, inPenaltyBox: false, injured: false,
    health: PLAYER_HEALTH_MAX, speed: PLAYER_SPEED_DEFAULT,
    aggression: [], feistiness: PLAYER_FEISTINESS_DEFAULT,
    knockdownRecovery: 0, sprinting: false, puckPickupCooldown: 0,
    aiCooldown: Math.random() * 0.8,
    aiCheckCooldown: 2.5 + Math.random() * 1.5,
    checkWindup: 0, animation: Math.random() * 6,
    facing: teamIndex === 0 ? 2 : 6,
    animationState: 'skate', animationTimer: 0
  };
}

function setPlayerAnimationState(p, animationState, duration) {
  p.animationState = animationState;
  p.animationTimer = duration;
}

function setupTeams() {
  for (let teamIndex = 0; teamIndex < 2; teamIndex += 1) {
    const team = teams[teamIndex];
    const direction = teamIndex === 0 ? homeDirection : -homeDirection;

    // Build one starting five plus two reserve lines once. Face-offs reposition
    // the active line but deliberately preserve health, speed and aggression.
    if (team.players.length === 0) {
      const goalX = direction > 0 ? GOAL_LINE_LEFT_X : GOAL_LINE_RIGHT_X;
      team.players.push(player(teamIndex, 1, 'G', goalX, GOAL_Y, true, 1, true));
      ROLE_LAYOUT.forEach((slot, index) => {
        team.players.push(player(teamIndex, index + 2, slot.role, WORLD.centreX, GOAL_Y, false, 1, true));
      });
      for (const line of RESERVE_LINES) {
        ROLE_LAYOUT.forEach((slot, index) => {
          const number = index + 2 + (line - 1) * ROLE_LAYOUT.length;
          team.players.push(player(teamIndex, number, slot.role, WORLD.centreX, GOAL_Y, false, line, false));
        });
      }
    }

    const goalie = team.players.find((p) => p.goalie);
    if (goalie?.active) {
      goalie.x = direction > 0 ? GOAL_LINE_LEFT_X : GOAL_LINE_RIGHT_X;
      goalie.y = GOAL_Y;
      goalie.vx = 0;
      goalie.vy = 0;
    }

    ROLE_LAYOUT.forEach((slot) => {
      const skater = team.players.find((p) => p.role === slot.role && !p.goalie && p.active && !p.inPenaltyBox);
      if (!skater) return;
      skater.x = WORLD.centreX + slot.x * direction;
      skater.y = GOAL_Y + slot.y;
      skater.vx = 0;
      skater.vy = 0;
      skater.animationState = 'skate';
      skater.animationTimer = 0;
      skater.knockdownRecovery = 0;
      skater.sprinting = false;
    });
  }

  // Every skater tracks a separate attitude value towards each opponent.
  for (const team of teams) {
    const opponents = teams[otherTeam(team.index)].players;
    for (const skater of team.players) {
      if (skater.aggression.length === 0) {
        skater.aggression = opponents.map((opponent) => ({ playerId: opponent.id, value: 0 }));
      }
    }
  }

  const homeSkaters = teams[0].players.filter((p) => !p.goalie && p.active);
  selectedPlayerId = homeSkaters.find((p) => p.role === 'C')?.id ?? homeSkaters[0]?.id ?? null;
  manualSelectTimer = 0;
  manualSelectionCycleActive = false;
  contextualInputMode = null;
  contextualActorId = null;
}

function allPlayers() { return teams.flatMap((team) => team.players); }
function findPlayer(id) { return allPlayers().find((p) => p.id === id); }
function controlledPlayer() { return findPlayer(selectedPlayerId) ?? teams[0].players[1]; }
function ownerPlayer() { return puck.owner ? findPlayer(puck.owner) : null; }
function otherTeam(index) { return index === 0 ? 1 : 0; }
function attackGoalX(teamIndex) { return teams[teamIndex].direction > 0 ? GOAL_LINE_RIGHT_X : GOAL_LINE_LEFT_X; }
function ownGoalX(teamIndex) { return teams[teamIndex].direction > 0 ? GOAL_LINE_LEFT_X : GOAL_LINE_RIGHT_X; }
function ordinal(number) { return number === 1 ? '1ST' : number === 2 ? '2ND' : '3RD'; }

function flashCallout(title, subtitle, duration = 2.2) {
  ui.calloutTitle.textContent = title;
  ui.calloutSubtitle.textContent = subtitle;
  ui.callout.classList.remove('fade');
  calloutTimer = duration;
}

function showToast(message, duration = 1.9) {
  ui.toast.textContent = message;
  ui.toast.classList.add('show');
  toastTimer = duration;
}

function showRulesMessage(message) {
  activeRulesMessage = message;
  ui.status.textContent = message.toUpperCase();
  ui.bottomStatus.textContent = message.toUpperCase();
}

function resetPuck() {
  puck.x = WORLD.centreX;
  puck.y = WORLD.centreY;
  puck.vx = 0;
  puck.vy = 0;
  puck.owner = null;
  puck.lastTouchTeam = null;
  puck.lastShot = null;
  puck.trail.length = 0;
  icingLaunch = null;
}

function resetFaceoff(celebrate = false) {
  setupTeams();
  resetPuck();
  faceoff.active = true;
  faceoff.phase = 'setup';
  faceoff.setupRemaining = 2 + Math.random() * 0.6;
  faceoff.dropRemaining = 0;
  faceoff.homeStickJabTimer = 0;
  faceoff.awayStickJabTimer = 0;
  faceoff.timeRemaining = FACEOFF_DURATION_SECONDS;
  faceoff.progress = 0;
  faceoff.taps = 0;
  faceoff.winnerTeam = null;
  faceoff.resultTimer = 0;
  faceoffCountdown = faceoff.setupRemaining + 0.28 + FACEOFF_DURATION_SECONDS;
  camera.x = WORLD.centreX;
  camera.y = WORLD.centreY;
  ui.faceoffOverlay.classList.remove('hidden');
  ui.faceoffOverlay.dataset.phase = 'setup';
  ui.faceoffOverlay.classList.remove('faceoff-stick-jab-home', 'faceoff-stick-jab-away');
  ui.callout.classList.add('fade');
  syncFaceoffUI();
  if (celebrate) {
    goalFlash = 1.6;
    makeGoalParticles(WORLD.centreX, WORLD.centreY);
  }
}

function syncFaceoffUI() {
  const progress = clamp(faceoff.progress, -1, 1);
  const marker = 50 + progress * 48;
  ui.faceoffMarker.style.left = `${marker}%`;
  ui.faceoffFill.style.left = progress < 0 ? `${50 + progress * 50}%` : '50%';
  ui.faceoffFill.style.width = `${Math.abs(progress) * 50}%`;
  ui.faceoffFill.dataset.team = progress < 0 ? 'away' : 'home';
  ui.faceoffMeter.setAttribute('aria-valuenow', String(Math.round((progress + 1) * 50)));
  ui.faceoffMeter.setAttribute('aria-valuetext',
    progress > 0.02 ? `Portland pushing ${Math.round(progress * 100)} percent` :
    progress < -0.02 ? `Oslo pushing ${Math.round(-progress * 100)} percent` : 'Evenly contested');
  ui.faceoffTimer.textContent = faceoff.phase === 'active'
    ? `${Math.max(0, faceoff.timeRemaining).toFixed(1)}s`
    : faceoff.phase === 'result' ? 'DRAW' : faceoff.phase === 'drop' ? 'DROP' : 'READY';
  if (faceoff.phase === 'result' && faceoff.winnerTeam !== null) {
    ui.faceoffPrompt.textContent = faceoff.winnerTeam === 0 ? 'PIONEERS WIN THE DRAW!' : 'ICEBREAKERS WIN THE DRAW!';
    ui.faceoffHint.textContent = 'PUCK DROP...';
  } else if (faceoff.phase === 'setup') {
    ui.faceoffPrompt.textContent = 'GET READY...';
    ui.faceoffHint.textContent = 'WAIT FOR THE PUCK DROP';
  } else if (faceoff.phase === 'drop') {
    ui.faceoffPrompt.textContent = 'PUCK DROP!';
    ui.faceoffHint.textContent = 'NOW — MASH SPACE OR ENTER';
  } else {
    ui.faceoffPrompt.textContent = 'FACEOFF — MASH TO WIN';
    ui.faceoffHint.textContent = 'MASH SPACE OR ENTER';
  }
  ui.faceoffOverlay.dataset.phase = faceoff.phase;
}

function finishFaceoff() {
  if (!faceoff.active || faceoff.phase !== 'active') return;
  faceoff.winnerTeam = resolveFaceoffWinner(faceoff.progress);
  faceoff.phase = 'result';
  faceoff.resultTimer = 0.72;
  faceoffCountdown = 0;
  syncFaceoffUI();
}

function completeFaceoff() {
  const winnerIndex = faceoff.winnerTeam ?? 0;
  const winner = teams[winnerIndex];
  const centre = winner.players.find((p) => p.role === 'C' && p.active) ?? winner.players.find((p) => !p.goalie && p.active);
  if (centre) {
    const opponentCentre = teams[otherTeam(winnerIndex)].players.find((p) => p.role === 'C' && p.active);
    centre.x = WORLD.centreX - winner.direction * 28;
    centre.y = WORLD.centreY;
    centre.vx = 0; centre.vy = 0;
    centre.aimX = winner.direction; centre.aimY = 0;
    if (opponentCentre) {
      opponentCentre.x = WORLD.centreX + winner.direction * 28;
      opponentCentre.y = WORLD.centreY;
      opponentCentre.vx = 0; opponentCentre.vy = 0;
      opponentCentre.aimX = -winner.direction; opponentCentre.aimY = 0;
    }
    puck.owner = centre.id;
    puck.x = centre.x + centre.aimX * 34;
    puck.y = centre.y;
    puck.vx = 0; puck.vy = 0;
    puck.lastTouchTeam = winnerIndex;
    puck.lastShot = null;
    if (winnerIndex === 0) selectedPlayerId = centre.id;
  }
  manualSelectionCycleActive = false;
  manualSelectTimer = 1.25;
  faceoff.active = false;
  faceoff.phase = 'idle';
  faceoffCountdown = 0;
  ui.faceoffOverlay.classList.add('hidden');
  ui.callout.classList.add('fade');
  showRulesMessage(winnerIndex === 0 ? 'FACEOFF WON' : 'FACEOFF LOST');
  syncHud(true);
}

function triggerFaceoffStickJab(homePressed, awayPressed) {
  if (!homePressed && !awayPressed) return;

  // Each side owns its timer and CSS class. A fast opposite-side tap must not
  // cancel the first stick: both can jab together when the players clash.
  if (homePressed) {
    faceoff.homeStickJabTimer = 0.60;
    ui.faceoffOverlay.classList.remove('faceoff-stick-jab-home');
  }
  if (awayPressed) {
    faceoff.awayStickJabTimer = 0.60;
    ui.faceoffOverlay.classList.remove('faceoff-stick-jab-away');
  }
  void ui.faceoffOverlay.offsetWidth;
  if (homePressed) ui.faceoffOverlay.classList.add('faceoff-stick-jab-home');
  if (awayPressed) ui.faceoffOverlay.classList.add('faceoff-stick-jab-away');
}

function updateFaceoff(dt, input) {
  const buttonPressed = Boolean(input.actionPressed || input.contextualPressed);
  if (faceoff.homeStickJabTimer > 0) {
    faceoff.homeStickJabTimer = Math.max(0, faceoff.homeStickJabTimer - dt);
    if (faceoff.homeStickJabTimer === 0) ui.faceoffOverlay.classList.remove('faceoff-stick-jab-home');
  }
  if (faceoff.awayStickJabTimer > 0) {
    faceoff.awayStickJabTimer = Math.max(0, faceoff.awayStickJabTimer - dt);
    if (faceoff.awayStickJabTimer === 0) ui.faceoffOverlay.classList.remove('faceoff-stick-jab-away');
  }

  if (faceoff.phase === 'setup') {
    if (buttonPressed) triggerFaceoffStickJab(Boolean(input.actionPressed), Boolean(input.contextualPressed));
    faceoff.setupRemaining = Math.max(0, faceoff.setupRemaining - dt);
    faceoffCountdown = faceoff.setupRemaining + faceoff.dropRemaining + faceoff.timeRemaining;
    if (faceoff.setupRemaining <= 0) {
      faceoff.phase = 'drop';
      faceoff.dropRemaining = 0.28;
      faceoff.homeStickJabTimer = 0;
      faceoff.awayStickJabTimer = 0;
      ui.faceoffOverlay.classList.remove('faceoff-stick-jab-home', 'faceoff-stick-jab-away');
    }
  } else if (faceoff.phase === 'drop') {
    faceoff.dropRemaining = Math.max(0, faceoff.dropRemaining - dt);
    faceoffCountdown = faceoff.dropRemaining + faceoff.timeRemaining;
    if (faceoff.dropRemaining <= 0) {
      faceoff.phase = 'active';
      faceoffCountdown = faceoff.timeRemaining;
    }
  } else if (faceoff.phase === 'active') {
    if (buttonPressed) {
      faceoff.taps += 1;
      triggerFaceoffStickJab(Boolean(input.actionPressed), Boolean(input.contextualPressed));
    }
    faceoff.progress = updateFaceoffAdvantage(faceoff.progress, dt, buttonPressed);
    faceoff.timeRemaining = Math.max(0, faceoff.timeRemaining - dt);
    faceoffCountdown = faceoff.timeRemaining;
    if (faceoff.progress >= 1 || faceoff.progress <= -1 || faceoff.timeRemaining <= 0) finishFaceoff();
  } else if (faceoff.phase === 'result') {
    faceoff.resultTimer = Math.max(0, faceoff.resultTimer - dt);
    if (faceoff.resultTimer <= 0) completeFaceoff();
  }
  syncFaceoffUI();
}

function makeGoalParticles(x, y) {
  const palette = ['#fff2cc', '#ffcd55', '#e94d5a', '#4e77ed', '#72e2c1'];
  for (let i = 0; i < 55; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 110 + Math.random() * 300;
    particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1.3 + Math.random() * 1.5, maxLife: 2.8, size: 3 + Math.random() * 5, color: palette[Math.floor(Math.random() * palette.length)] });
  }
}

function updatePeriodClock(dt) {
  gameSeconds = Math.max(0, gameSeconds - dt * CLOCK_RATE);
  if (gameSeconds <= 0) {
    if (period < 3) {
      state = 'intermission';
      intermissionTimer = 3.7;
      ui.periodOverlay.classList.remove('hidden');
      ui.intermissionKicker.textContent = 'INTERMISSION';
      ui.intermissionTitle.textContent = `${ordinal(period)} PERIOD OVER`;
      ui.intermissionSubtitle.textContent = 'Change ends, catch your breath.';
      showRulesMessage('INTERMISSION');
    } else {
      state = 'complete';
      ui.periodOverlay.classList.remove('hidden');
      ui.intermissionKicker.textContent = 'FINAL HORN';
      ui.intermissionTitle.textContent = teams[0].score === teams[1].score ? 'IT’S A TIE!' : teams[0].score > teams[1].score ? 'PIONEERS WIN!' : 'ICEBREAKERS WIN!';
      ui.intermissionSubtitle.textContent = `${teams[0].score} — ${teams[1].score} · Press R to play again`;
      flashCallout('FINAL HORN', 'Press R to start another match.', 999);
      showRulesMessage('FINAL');
    }
  }
}

function startNextPeriod() {
  period += 1;
  homeDirection *= -1;
  teams[0].direction = homeDirection;
  teams[1].direction = -homeDirection;
  gameSeconds = PERIOD_SECONDS;
  state = 'live';
  ui.periodOverlay.classList.add('hidden');
  resetFaceoff(false);
  flashCallout(`${ordinal(period)} PERIOD`, 'New ends. Same game. Let’s go!', 2.0);
  showRulesMessage('FACEOFF');
}

function restartMatch() {
  period = 1;
  gameSeconds = PERIOD_SECONDS;
  homeDirection = 1;
  matchElapsed = 0;
  for (const team of teams) {
    team.score = 0;
    team.penaltyTime = 0;
    team.penaltyPlayer = null;
    team.direction = team.index === 0 ? 1 : -1;
    team.players = [];
  }
  state = 'live';
  ui.periodOverlay.classList.add('hidden');
  ui.pauseOverlay.classList.add('hidden');
  resetFaceoff(false);
  flashCallout('LET’S PLAY HOCKEY!', 'The puck is down. You’re up.', 2.8);
  syncHud(true);
}

function scoreGoal(scoringTeam) {
  if (state !== 'live') return;
  teams[scoringTeam].score += 1;
  goalBanner = scoringTeam === 0 ? 'PIONEERS SCORE!' : 'ICEBREAKERS SCORE!';
  playSfx('goal');
  const scorer = ownerPlayer();
  const scorerName = scorer ? `#${scorer.number} ${scorer.role}` : 'WHAT A FINISH';
  flashCallout(goalBanner, scorerName, 2.0);
  showRulesMessage('GOAL!');
  state = 'intermission';
  intermissionTimer = 2.2;
  goalFlash = 1.7;
  makeGoalParticles(puck.x, puck.y);
  resetPuck();
  syncHud(true);
}

function resumeAfterGoal() {
  state = 'live';
  resetFaceoff(true);
  showRulesMessage('FACEOFF');
}

function callIcing(teamIndex) {
  goalBanner = 'ICING!';
  showToast('ICING — FACE-OFF BACK IN YOUR ZONE');
  playSfx('whistle');
  showRulesMessage('ICING');
  state = 'intermission';
  intermissionTimer = 1.2;
  icingLaunch = null;
  resetPuck();
  // The restart is intentionally quick; this is an arcade interpretation of icing.
  if (teamIndex === 0) selectedPlayerId = teams[0].players[1].id;
}

function assignPenalty(teamIndex, reason = 'TRIPPING') {
  const team = teams[teamIndex];
  if (team.penaltyTime > 0) return;
  const candidates = team.players.filter((p) => !p.goalie && p.active);
  const penalized = candidates.sort((a, b) => distance(b, puck) - distance(a, puck))[0];
  if (!penalized) return;
  penalized.inPenaltyBox = true;
  penalized.active = false;
  team.penaltyPlayer = penalized.id;
  team.penaltyTime = 120;
  showToast(`${reason} — 2 MINUTE PENALTY`);
  playSfx('whistle');
  flashCallout('POWER PLAY!', teamIndex === 0 ? 'Pioneers down a skater.' : 'Icebreakers down a skater.', 2.2);
  showRulesMessage('PENALTY');
}

function updatePenaltyClock(dt) {
  for (const team of teams) {
    if (team.penaltyTime <= 0) continue;
    team.penaltyTime = Math.max(0, team.penaltyTime - dt * CLOCK_RATE);
    if (team.penaltyTime === 0 && team.penaltyPlayer) {
      const released = findPlayer(team.penaltyPlayer);
      if (released) { released.active = true; released.inPenaltyBox = false; released.vx = 0; released.vy = 0; }
      team.penaltyPlayer = null;
      showToast('FULL STRENGTH RESTORED');
    }
  }
}

function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function angleDot(ax, ay, bx, by) { const a = normalize(ax, ay); const b = normalize(bx, by); return a.x * b.x + a.y * b.y; }

function availablePlayersByPuckDistance() {
  return teams[0].players
    .filter((p) => !p.goalie && p.active)
    .sort((a, b) => distance(a, puck) - distance(b, puck) || a.number - b.number);
}

function selectPlayer(manual = false) {
  const available = availablePlayersByPuckDistance();
  if (!available.length) return;

  if (manual) {
    // Re-sort against the puck on every press. Resolve the previous selection
    // against this fresh ranking so players naturally move through the cycle
    // as the puck and skaters change position.
    const currentIndex = available.findIndex((p) => p.id === selectedPlayerId);
    const target = !manualSelectionCycleActive || currentIndex < 0
      ? available[0]
      : available[(currentIndex + 1) % available.length];

    selectedPlayerId = target.id;
    manualSelectionCycleActive = true;
    manualSelectTimer = 2.5;

    const rank = available.findIndex((p) => p.id === target.id) + 1;
    showToast(`CONTROL: ${target.role} · ${rank}/${available.length}`, 0.9);
    return;
  }

  manualSelectionCycleActive = false;
  const carrier = ownerPlayer();
  if (carrier && carrier.team === 0 && !carrier.goalie) {
    selectedPlayerId = carrier.id;
    return;
  }
  selectedPlayerId = available[0].id;
}

function readInput() {
  const x = (keys.has('ArrowRight') || keys.has('d') || keys.has('D') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') || keys.has('A') ? 1 : 0);
  const y = (keys.has('ArrowDown') || keys.has('s') || keys.has('S') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') || keys.has('W') ? 1 : 0);
  let move = normalize(x, y);
  let gamepadContextualHeld = false;
  let gamepadContextualPressed = false;
  let gamepadActionHeld = false;
  let gamepadActionPressed = false;
  let gamepadSprintHeld = false;
  let pause = pressed.has('Escape');
  const gamepad = navigator.getGamepads ? Array.from(navigator.getGamepads()).find(Boolean) : null;
  if (gamepad) {
    const axes = gamepad.axes ?? [];
    const gx = Math.abs(axes[0] ?? 0) > 0.18 ? axes[0] : ((gamepad.buttons?.[15]?.pressed ? 1 : 0) - (gamepad.buttons?.[14]?.pressed ? 1 : 0));
    const gy = Math.abs(axes[1] ?? 0) > 0.18 ? axes[1] : ((gamepad.buttons?.[13]?.pressed ? 1 : 0) - (gamepad.buttons?.[12]?.pressed ? 1 : 0));
    if (Math.hypot(gx, gy) > 0.18) move = normalize(gx, gy);
    const buttonStates = (gamepad.buttons ?? []).map((button) => Boolean(button.pressed));
    const buttonPressed = (index) => Boolean(buttonStates[index] && !lastGamepadButtons[index]);
    // A / Cross and Y / Triangle share the contextual pass / player-select action.
    // X / Square or the right trigger remains shoot / check.
    gamepadContextualHeld = Boolean(buttonStates[0] || buttonStates[3]);
    gamepadContextualPressed = buttonPressed(0) || buttonPressed(3);
    gamepadActionHeld = Boolean(buttonStates[2] || buttonStates[7]);
    gamepadActionPressed = buttonPressed(2) || buttonPressed(7);
    gamepadSprintHeld = Boolean(buttonStates[4]); // Left shoulder.
    pause ||= buttonPressed(9);
    lastGamepadButtons = buttonStates;
  } else {
    lastGamepadButtons = [];
  }

  const contextualHeld = keys.has('Enter') || gamepadContextualHeld;
  const contextualPressed = pressed.has('Enter') || gamepadContextualPressed || (contextualHeld && !previousContextualHeld);
  const contextualReleased = (previousContextualHeld && !contextualHeld) || (released.has('Enter') && !gamepadContextualHeld);
  const passHeld = contextualHeld && (
    contextualInputMode === 'pass' ||
    (contextualInputMode === null && puck.owner === selectedPlayerId)
  );
  const actionHeld = keys.has(' ') || gamepadActionHeld;
  const actionPressed = pressed.has(' ') || gamepadActionPressed || (actionHeld && !previousActionHeld);
  const actionReleased = (previousActionHeld && !actionHeld) || (released.has(' ') && !gamepadActionHeld);
  previousContextualHeld = contextualHeld;
  previousActionHeld = actionHeld;
  const sprintHeld = keys.has('Shift') || gamepadSprintHeld;
  return { move, passHeld, contextualPressed, contextualReleased, actionHeld, actionPressed, actionReleased, sprintHeld, pause };
}

function handleActionInput(input) {
  if (input.pause) { togglePause(); return; }
  if (faceoff.active) return;

  if (input.contextualPressed && state === 'live') {
    const active = controlledPlayer();
    if (active?.active) {
      contextualActorId = active.id;
      if (puck.owner === active.id) {
        contextualInputMode = 'pass';
      } else {
        contextualInputMode = 'switch';
        selectPlayer(true);
      }
    }
  }

  if (input.contextualReleased) {
    const actor = findPlayer(contextualActorId);
    if (contextualInputMode === 'pass' && actor?.active && puck.owner === actor.id &&
        state === 'live' && faceoffCountdown <= 0) passPuck(actor);
    contextualInputMode = null;
    contextualActorId = null;
  }

  if (state !== 'live' || faceoffCountdown > 0) return;
  const active = controlledPlayer();
  if (!active || !active.active) return;

  // Space shoots or checks on release; Enter passes on release when the
  // controlled skater had possession when the button was first pressed.
  if (input.actionReleased) {
    actionReleaseCount += 1;
    if (puck.owner === active.id) {
      lastActionRelease = { actorId: active.id, action: 'shoot' };
      shootPuck(active);
    } else if (checkCooldown <= 0) {
      lastActionRelease = { actorId: active.id, action: 'check' };
      attemptCheck(active);
    } else {
      lastActionRelease = { actorId: active.id, action: 'cooldown' };
    }
  }
}

function playSfx(kind) {
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    audioContext ??= new Audio();
    if (audioContext.state === 'suspended') audioContext.resume();
    const now = audioContext.currentTime;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const presets = { shot: [250, 570, 0.13], pass: [420, 260, 0.10], check: [100, 55, 0.16], goal: [380, 880, 0.45], whistle: [1050, 1320, 0.22] };
    const [start, end, duration] = presets[kind] ?? presets.pass;
    oscillator.type = kind === 'check' ? 'sawtooth' : 'square';
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(kind === 'goal' ? 0.12 : 0.055, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain); gain.connect(audioContext.destination);
    oscillator.start(now); oscillator.stop(now + duration + 0.02);
  } catch { /* Sound is an optional enhancement; gameplay must never depend on audio. */ }
}

function shootPuck(actor) {
  if (puck.owner !== actor.id) return;
  const direction = normalize(actor.aimX, actor.aimY);
  const velocity = shotVelocity(direction.x, direction.y, 1.05, 760);
  setPlayerAnimationState(actor, 'shoot', 0.34);
  releasePuck(actor, velocity, 'shot');
  playSfx('shot');
  actor.aiCooldown = 0.55;
}

function passPuck(actor) {
  if (puck.owner !== actor.id) return;
  const direction = normalize(actor.aimX, actor.aimY);
  const velocity = shotVelocity(direction.x, direction.y, 0.94, 560);
  setPlayerAnimationState(actor, 'shoot', 0.28);
  releasePuck(actor, velocity, 'pass');
  passCount += 1;
  lastPassActorId = actor.id;
  playSfx('pass');
}

function releasePuck(actor, velocity, type) {
  puck.owner = null;
  puck.x = actor.x + actor.aimX * 34;
  puck.y = actor.y + actor.aimY * 28;
  puck.vx = velocity.x + actor.vx * 0.34;
  puck.vy = velocity.y + actor.vy * 0.34;
  puck.lastTouchTeam = actor.team;
  puck.lastShot = { teamIndex: actor.team, launchX: actor.x, attackDirection: teams[actor.team].direction, crossedRedLine: false, touchedAfterLaunch: false, type };
  showRulesMessage(type === 'shot' ? 'SHOT ON GOAL' : 'PASS');
}

function increaseAggression(target, checker) {
  const attitude = target.aggression.find((entry) => entry.playerId === checker.id);
  if (!attitude) return;
  const feistinessModifier = 0.5 + clamp(target.feistiness, 0, 100) / 100;
  attitude.value = clamp(attitude.value + BASE_AGGRESSION_GAIN * feistinessModifier, 0, 100);
}

function knockPuckFreeFrom(target, checker, knock, puckNearby) {
  if (puck.owner === target.id || (puck.owner === null && puckNearby)) {
    // Prevent the checked player from instantly collecting the puck again.
    target.puckPickupCooldown = 0.85;
  }
  if (puck.owner === target.id) {
    puck.owner = null;
    puck.x = target.x;
    puck.y = target.y;
    puck.vx = knock.x * 320 + checker.vx * 0.25;
    puck.vy = knock.y * 320 + checker.vy * 0.25;
    puck.lastTouchTeam = checker.team;
    puck.lastShot = null;
  } else if (puck.owner === null && puckNearby) {
    puck.vx = knock.x * 260 + checker.vx * 0.2;
    puck.vy = knock.y * 260 + checker.vy * 0.2;
    puck.lastTouchTeam = checker.team;
    puck.lastShot = null;
  }
}

function replaceInjuredPlayer(injured) {
  const team = teams[injured.team];
  injured.health = 0;
  injured.active = false;
  injured.injured = true;
  injured.sprinting = false;
  injured.vx = 0;
  injured.vy = 0;

  const replacement = team.players
    .filter((p) => !p.goalie && p.role === injured.role && !p.active && !p.injured && !p.inPenaltyBox)
    .sort((a, b) => a.line - b.line || a.number - b.number)[0];

  if (replacement) {
    replacement.active = true;
    // Enter from the side of the collision, not on top of the loose puck.
    // This gives the hit a visible relinquished-puck moment before anyone
    // can recover it naturally.
    const lateral = { x: -injured.lastImpactDirectionY, y: injured.lastImpactDirectionX };
    replacement.x = clamp(injured.x + lateral.x * 55, ICE.left + 75, ICE.right - 75);
    replacement.y = clamp(injured.y + lateral.y * 55, ICE.top + 75, ICE.bottom - 75);
    replacement.vx = 0;
    replacement.vy = 0;
    replacement.animationState = 'skate';
    replacement.animationTimer = 0;
    replacement.knockdownRecovery = 0;
    replacement.sprinting = false;
    replacement.aiCooldown = 0.25;
    if (selectedPlayerId === injured.id) selectedPlayerId = replacement.id;
    showToast(`LINE CHANGE — #${replacement.number} ${replacement.role} ON`);
  } else {
    if (selectedPlayerId === injured.id) selectPlayer(false);
    showToast(`#${injured.number} ${injured.role} INJURED — NO RESERVE`);
  }
}

function applyCheckImpact(checker, target, puckNearby) {
  const knock = normalize(target.x - checker.x, target.y - checker.y);
  target.health = clamp(target.health - CHECK_HEALTH_DAMAGE, 0, PLAYER_HEALTH_MAX);
  increaseAggression(target, checker);
  target.vx += knock.x * 120;
  target.vy += knock.y * 120;

  if (target.health <= 0) {
    knockPuckFreeFrom(target, checker, knock, puckNearby);
    target.lastImpactDirectionX = knock.x;
    target.lastImpactDirectionY = knock.y;
    replaceInjuredPlayer(target);
    return 'injured';
  }

  if (target.health <= 60) {
    knockPuckFreeFrom(target, checker, knock, puckNearby);
    target.knockdownRecovery = 0.9 + ((60 - target.health) / 60) * 3.1;
    setPlayerAnimationState(target, 'hit', 0.22);
    return 'knockedDown';
  }

  if (target.health < 80) {
    knockPuckFreeFrom(target, checker, knock, puckNearby);
    setPlayerAnimationState(target, 'hitStanding', 0.24);
    return 'puckLost';
  }

  // A player above the 80% threshold absorbs the check without losing possession.
  setPlayerAnimationState(target, 'hitStanding', 0.18);
  return 'resisted';
}

function attemptCheck(actor, { target: intendedTarget = null, manual = true } = {}) {
  checkAttempts += 1;
  if (manual) checkCooldown = 0.9;
  const opponents = teams[otherTeam(actor.team)].players.filter((p) => p.active && !p.goalie);
  const target = intendedTarget ?? opponents.sort((a, b) => distance(actor, a) - distance(actor, b))[0];
  const targetDistance = target ? distance(actor, target) : Infinity;
  const carrying = Boolean(target && puck.owner === target.id);
  const puckDistance = target ? distance(puck, target) : Infinity;
  const puckNearby = Boolean(target && puckDistance < 65);
  lastCheckAttempt = {
    actorId: actor.id, targetId: target?.id ?? null,
    targetDistance: Number.isFinite(targetDistance) ? Math.round(targetDistance) : null,
    puckOwner: puck.owner, puckDistance: Number.isFinite(puckDistance) ? Math.round(puckDistance) : null,
    carrying, puckNearby, successful: false, impact: null
  };
  if (!target || targetDistance > 82) return;
  setPlayerAnimationState(actor, 'check', 0.34);
  if (carrying || puckNearby) {
    successfulChecks += 1;
    lastCheckAttempt.successful = true;
    lastCheckAttempt.impact = applyCheckImpact(actor, target, puckNearby);
    showToast(lastCheckAttempt.impact === 'resisted' ? 'CHECK RESISTED!' :
      lastCheckAttempt.impact === 'injured' ? 'PLAYER INJURED — LINE CHANGE' :
      lastCheckAttempt.impact === 'knockedDown' ? 'PLAYER DOWN!' :
      'CHECK — PUCK LOOSE');
    playSfx('check');
  } else {
    assignPenalty(actor.team, 'TRIPPING');
  }
}

function chooseAIBehaviour(p) {
  if (p.goalie || !p.active) return { x: 0, y: 0 };
  const team = teams[p.team];
  const opposition = teams[otherTeam(p.team)];
  const carrier = ownerPlayer();
  const teammates = team.players.filter((playerItem) => !playerItem.goalie && playerItem.active);
  const nearest = teammates.reduce((best, item) => distance(item, puck) < distance(best, puck) ? item : best, teammates[0]);
  const direction = team.direction;
  let target = { x: WORLD.centreX, y: WORLD.centreY };

  if (!carrier) {
    if (p.id === nearest.id) target = { x: puck.x, y: puck.y };
    else {
      const slot = ROLE_LAYOUT.find((r) => r.role === p.role);
      target = { x: puck.x - direction * (p.role === 'LD' || p.role === 'RD' ? 180 : 95), y: GOAL_Y + (slot?.y ?? 0) * 0.72 };
    }
  } else if (carrier.team === p.team) {
    const slot = ROLE_LAYOUT.find((r) => r.role === p.role);
    if (carrier.id === p.id) target = { x: attackGoalX(p.team) - direction * 300, y: GOAL_Y + p.aimY * 80 };
    else if (p.role === 'LW' || p.role === 'RW') target = { x: carrier.x + direction * 240, y: GOAL_Y + (slot?.y ?? 0) * 0.85 };
    else target = { x: carrier.x - direction * 190, y: GOAL_Y + (slot?.y ?? 0) * 0.7 };
  } else {
    if (p.id === nearest.id || distance(p, carrier) < 180) target = { x: carrier.x, y: carrier.y };
    else {
      const slot = ROLE_LAYOUT.find((r) => r.role === p.role);
      target = { x: ownGoalX(p.team) + direction * 220, y: GOAL_Y + (slot?.y ?? 0) * 0.8 };
    }
  }
  target.x = clamp(target.x, ICE.left + 80, ICE.right - 80);
  target.y = clamp(target.y, ICE.top + 80, ICE.bottom - 80);
  return normalize(target.x - p.x, target.y - p.y);
}

function updatePlayers(dt, input) {
  // Keep manual control stable while the player is steering. Auto-selection
  // resumes shortly after the directional input is released.
  if (Math.hypot(input.move.x, input.move.y) > 0.05) {
    manualSelectTimer = 1.25;
  } else {
    manualSelectTimer = Math.max(0, manualSelectTimer - dt);
  }
  if (manualSelectTimer <= 0) selectPlayer(false);
  const selected = controlledPlayer();
  for (const team of teams) {
    const keeper = team.players.find((p) => p.goalie);
    if (keeper?.active) {
      const homeX = ownGoalX(team.index) + team.direction * 44;
      const danger = puck.x * team.direction < WORLD.centreX * team.direction + 200;
      const desiredY = danger ? clamp(puck.y, GOAL_Y - 125, GOAL_Y + 125) : GOAL_Y;
      keeper.x += (homeX - keeper.x) * Math.min(1, dt * 4.4);
      keeper.y += (desiredY - keeper.y) * Math.min(1, dt * 3.8);
      keeper.aimX = -team.direction;
      keeper.aimY = (puck.y - keeper.y) / Math.max(1, Math.abs(puck.x - keeper.x));
    }
  }

  for (const p of allPlayers()) {
    if (p.goalie || !p.active) continue;
    p.sprinting = false;
    p.puckPickupCooldown = Math.max(0, p.puckPickupCooldown - dt);
    p.aiCheckCooldown = Math.max(0, p.aiCheckCooldown - dt);

    if (puck.owner !== p.id && p.health < PLAYER_HEALTH_MAX) {
      p.health = Math.min(PLAYER_HEALTH_MAX, p.health + OFF_PUCK_HEALTH_REGEN_PER_SECOND * dt);
    }

    if (p.animationTimer > 0) {
      p.animationTimer = Math.max(0, p.animationTimer - dt);
      if (p.animationTimer === 0) {
        if (p.animationState === 'hit') {
          const recovery = Math.max(0.9, p.knockdownRecovery || 0.9);
          setPlayerAnimationState(p, 'knockedDown', recovery);
        } else {
          setPlayerAnimationState(p, 'skate', 0);
          p.knockdownRecovery = 0;
        }
      }
    }

    const immobilised = p.animationState === 'hit' ||
      p.animationState === 'hitStanding' || p.animationState === 'knockedDown';
    if (immobilised) {
      p.vx *= Math.exp(-3.6 * dt);
      p.vy *= Math.exp(-3.6 * dt);
      p.x = clamp(p.x + p.vx * dt, ICE.left + 75, ICE.right - 75);
      p.y = clamp(p.y + p.vy * dt, ICE.top + 75, ICE.bottom - 75);
      p.animation += dt * Math.hypot(p.vx, p.vy) / 60;
      p.aiCooldown = Math.max(0, p.aiCooldown - dt);
      continue;
    }

    const manuallyControlled = p.id === selected.id;
    const movement = manuallyControlled ? input.move : p.testFrozen ? { x: 0, y: 0 } : chooseAIBehaviour(p);
    if (movement.x || movement.y) { p.aimX = movement.x; p.aimY = movement.y; p.facing = directionIndex(movement.x, movement.y); }
    const carryingPuck = puck.owner === p.id;
    const sprinting = manuallyControlled && input.sprintHeld && carryingPuck &&
      Math.hypot(movement.x, movement.y) > 0.05;
    p.sprinting = sprinting;
    const speedFactor = clamp(p.speed, 0, 100) / 100;
    const maxSpeed = (manuallyControlled ? 425 : 360) * speedFactor *
      (sprinting ? SPRINT_SPEED_MULTIPLIER : 1);
    const rate = (manuallyControlled ? 1080 : 810) * speedFactor *
      (sprinting ? SPRINT_SPEED_MULTIPLIER : 1);
    const nextVelocity = accelerate({ x: p.vx, y: p.vy }, movement, maxSpeed, rate, 4.3, dt);
    p.vx = nextVelocity.x;
    p.vy = nextVelocity.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.x = clamp(p.x, ICE.left + 75, ICE.right - 75);
    p.y = clamp(p.y, ICE.top + 75, ICE.bottom - 75);
    p.animation += dt * Math.hypot(p.vx, p.vy) / 60;
    if (sprinting && Math.hypot(p.vx, p.vy) > 30) {
      p.health = Math.max(0, p.health - SPRINT_HEALTH_DRAIN_PER_SECOND * dt);
      if (p.health <= 0) {
        // Reaching zero through exertion has the same injury outcome as a hit.
        const direction = normalize(p.vx, p.vy);
        puck.owner = null;
        puck.x = p.x;
        puck.y = p.y;
        puck.vx = direction.x * 180;
        puck.vy = direction.y * 180;
        puck.lastTouchTeam = p.team;
        puck.lastShot = null;
        p.lastImpactDirectionX = direction.x || p.aimX;
        p.lastImpactDirectionY = direction.y || p.aimY;
        replaceInjuredPlayer(p);
        continue;
      }
    }
    p.aiCooldown = Math.max(0, p.aiCooldown - dt);
  }
  resolvePlayerCollisions();
  updateAIChecks();
  updateAIWithPuck(dt);
}

function updateAIChecks() {
  const carrier = ownerPlayer();
  if (!carrier || carrier.goalie || faceoff.active || state !== 'live') return;

  // Non-user-controlled skaters from the defending side can close and check
  // the current carrier. A cooldown keeps contact deliberate rather than
  // allowing every nearby player to pile on continuously.
  const checkers = teams[otherTeam(carrier.team)].players
    .filter((p) => p.active && !p.goalie && p.id !== selectedPlayerId &&
      p.animationState === 'skate' && p.aiCheckCooldown <= 0)
    .sort((a, b) => distance(a, carrier) - distance(b, carrier));

  const checker = checkers.find((p) => distance(p, carrier) <= 82);
  if (!checker) return;

  attemptCheck(checker, { target: carrier, manual: false });
  checker.aiCheckCooldown = 3.25 + Math.random() * 1.25;
}

function resolvePlayerCollisions() {
  const players = allPlayers().filter((p) => p.active);
  for (let i = 0; i < players.length; i += 1) {
    for (let j = i + 1; j < players.length; j += 1) {
      const a = players[i]; const b = players[j];
      if (a.goalie && b.goalie) continue;
      const dx = b.x - a.x; const dy = b.y - a.y; const length = Math.hypot(dx, dy);
      const minimum = a.goalie || b.goalie ? 46 : 43;
      if (length > 0.001 && length < minimum) {
        const overlap = (minimum - length) * 0.5;
        const nx = dx / length; const ny = dy / length;
        if (!a.goalie) { a.x -= nx * overlap; a.y -= ny * overlap; }
        if (!b.goalie) { b.x += nx * overlap; b.y += ny * overlap; }
      }
    }
  }
}

function updateAIWithPuck(dt) {
  const carrier = ownerPlayer();
  if (!carrier || carrier.team === 0 || carrier.goalie || carrier.aiCooldown > 0) return;
  const goal = attackGoalX(carrier.team);
  const distanceToGoal = Math.abs(goal - carrier.x);
  const direction = teams[carrier.team].direction;
  if (distanceToGoal < 650) {
    const aim = normalize(goal - carrier.x, GOAL_Y - carrier.y);
    carrier.aimX = aim.x; carrier.aimY = aim.y;
    if (Math.random() < dt * 1.9) { shootPuck(carrier); carrier.aiCooldown = 1.0; }
  } else {
    const best = teams[carrier.team].players.filter((p) => !p.goalie && p.active && p.id !== carrier.id)
      .sort((a, b) => distance(a, carrier) - distance(b, carrier))[0];
    if (best) {
      const lead = normalize(best.x + direction * 90 - carrier.x, best.y - carrier.y);
      carrier.aimX = lead.x; carrier.aimY = lead.y;
      if (Math.random() < dt * 1.2) { passPuck(carrier); carrier.aiCooldown = 1.2; }
    }
  }
}

function acquirePuck() {
  if (puck.owner) return;
  let closest = null; let closestDistance = 999;
  for (const p of allPlayers()) {
    if (!p.active || p.goalie || p.puckPickupCooldown > 0) continue;
    const d = distance(p, puck);
    const radius = p.goalie ? 39 : 34;
    if (d < radius && d < closestDistance) { closest = p; closestDistance = d; }
  }
  if (closest) {
    puck.owner = closest.id;
    puck.lastTouchTeam = closest.team;
    if (puck.lastShot) puck.lastShot.touchedAfterLaunch = true;
    puck.vx = closest.vx * 0.35;
    puck.vy = closest.vy * 0.35;
    if (closest.team === 0 && !closest.goalie) {
      selectedPlayerId = closest.id;
      manualSelectTimer = 0;
      manualSelectionCycleActive = false;
    }
  }
}

function updatePuck(dt) {
  const carrier = ownerPlayer();
  if (carrier) {
    const forward = normalize(carrier.aimX, carrier.aimY);
    const oldX = puck.x; const oldY = puck.y;
    puck.x = carrier.x + forward.x * 33;
    puck.y = carrier.y + forward.y * 25;
    puck.vx = carrier.vx;
    puck.vy = carrier.vy;
    puck.lastTouchTeam = carrier.team;
    if (isGoalLineCrossing({ oldX, newX: puck.x, oldY, newY: puck.y, attackDirection: teams[carrier.team].direction })) {
      scoreGoal(carrier.team);
    }
    return;
  }

  const oldX = puck.x; const oldY = puck.y;
  puck.x += puck.vx * dt;
  puck.y += puck.vy * dt;
  const friction = Math.exp(-0.56 * dt);
  puck.vx *= friction;
  puck.vy *= friction;
  if (puck.lastShot) {
    if (oldX < WORLD.centreX && puck.x >= WORLD.centreX || oldX > WORLD.centreX && puck.x <= WORLD.centreX) puck.lastShot.crossedRedLine = true;
  }
  const yBounce = resolveBoardBounce(puck.y, puck.vy, ICE.top + 27, ICE.bottom - 27, 0.76);
  puck.y = yBounce.position; puck.vy = yBounce.velocity;

  // Goals are awarded at the actual goal line, not at the back boards. Interpolate
  // the crossing so a fast puck cannot jump over the posts between frames.
  for (const direction of [1, -1]) {
    if (isGoalLineCrossing({ oldX, newX: puck.x, oldY, newY: puck.y, attackDirection: direction })) {
      const scoringTeam = teams.find((team) => team.direction === direction)?.index ?? (direction > 0 ? 0 : 1);
      scoreGoal(scoringTeam);
      return;
    }
  }
  const crossedRightGoalLine = oldX < GOAL_LINE_RIGHT_X && puck.x >= GOAL_LINE_RIGHT_X;
  const crossedLeftGoalLine = oldX > GOAL_LINE_LEFT_X && puck.x <= GOAL_LINE_LEFT_X;
  if (puck.lastShot && (crossedRightGoalLine || crossedLeftGoalLine)) {
    const launch = puck.lastShot;
    const crossingX = crossedRightGoalLine ? GOAL_LINE_RIGHT_X : GOAL_LINE_LEFT_X;
    if (isIcingAttempt({ launchX: launch.launchX, puckX: crossingX, attackDirection: launch.attackDirection, crossedRedLine: launch.crossedRedLine, touchedAfterLaunch: launch.touchedAfterLaunch })) {
      callIcing(launch.teamIndex);
      return;
    }
  }
  // End boards are behind the nets. A puck can travel around the back of a goal
  // and rebound from the actual boards without an artificial collision at the line.
  const xBounce = resolveBoardBounce(puck.x, puck.vx, ICE.left + 22, ICE.right - 22, 0.7);
  puck.x = xBounce.position; puck.vx = xBounce.velocity;

  const speed = Math.hypot(puck.vx, puck.vy);
  if (speed > 12) {
    puck.trail.push({ x: puck.x, y: puck.y, life: 0.28 });
    if (puck.trail.length > 8) puck.trail.shift();
  }
  puck.trail.forEach((item) => { item.life -= dt; });
  puck.trail = puck.trail.filter((item) => item.life > 0);

  // Goalie pads and the crease turn hard shots into loose pucks.
  for (const team of teams) {
    const keeper = team.players[0];
    if (!keeper?.active) continue;
    const approaching = Math.sign(puck.vx) === -team.direction;
    if (approaching && Math.abs(puck.x - keeper.x) < 43 && Math.abs(puck.y - keeper.y) < 118) {
      const deflect = normalize(puck.x - keeper.x, puck.y - keeper.y + (Math.random() - 0.5) * 0.6);
      puck.x = keeper.x + deflect.x * 47;
      puck.y = clamp(keeper.y + deflect.y * 118, ICE.top + 35, ICE.bottom - 35);
      puck.vx = deflect.x * 300;
      puck.vy = deflect.y * 300;
      puck.lastTouchTeam = team.index;
      if (puck.lastShot) puck.lastShot.touchedAfterLaunch = true;
    }
  }
  acquirePuck();
}

function updateParticles(dt) {
  for (const particle of particles) {
    particle.life -= dt;
    particle.x += particle.vx * dt;
    particle.y += particle.vy * dt;
    particle.vy += 230 * dt;
    particle.vx *= Math.exp(-0.65 * dt);
  }
  particles = particles.filter((p) => p.life > 0);
  goalFlash = Math.max(0, goalFlash - dt);
}

function updateCamera(dt) {
  const focus = puck.owner ? ownerPlayer() : puck;
  const targetX = clamp(focus?.x ?? WORLD.centreX, VIEW.width / 2, WORLD.width - VIEW.width / 2);
  const targetY = clamp(focus?.y ?? WORLD.centreY, VIEW.height / 2, WORLD.height - VIEW.height / 2);
  const blend = 1 - Math.exp(-dt * 3.8);
  camera.x += (targetX - camera.x) * blend;
  camera.y += (targetY - camera.y) * blend;
}

function update(dt) {
  const input = readInput();
  currentInput = input;
  handleActionInput(input);
  pressed.clear();
  released.clear();
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) ui.toast.classList.remove('show'); }
  if (calloutTimer > 0) { calloutTimer -= dt; if (calloutTimer <= 0) ui.callout.classList.add('fade'); }
  if (checkCooldown > 0) checkCooldown -= dt;
  if (state === 'paused' || state === 'complete') { updateParticles(dt); return; }
  if (state === 'intermission') {
    intermissionTimer -= dt;
    updateParticles(dt);
    if (intermissionTimer <= 0) {
      ui.periodOverlay.classList.add('hidden');
      if (gameSeconds <= 0 && period < 3) startNextPeriod();
      else if (gameSeconds > 0) resumeAfterGoal();
    }
    return;
  }
  if (faceoff.active) {
    const faceoffDt = Math.min(dt, 0.05);
    updateFaceoff(faceoffDt, input);
    updateParticles(faceoffDt);
    hudAccumulator += faceoffDt;
    if (hudAccumulator > 0.08) { syncHud(); hudAccumulator = 0; }
    return;
  }

  const simDt = Math.min(dt, 0.035);
  matchElapsed += simDt;
  updatePeriodClock(simDt);
  if (state !== 'live') return;
  updatePenaltyClock(simDt);
  updatePlayers(simDt, input);
  updatePuck(simDt);
  updateParticles(simDt);
  updateCamera(simDt);
  hudAccumulator += simDt;
  if (hudAccumulator > 0.12) { syncHud(); hudAccumulator = 0; }
}

function drawCrowdBand(ctx, y, flip = false) {
  ctx.save();
  if (flip) {
    ctx.translate(0, y * 2 + CROWD_HEIGHT);
    ctx.scale(1, -1);
  }
  ctx.fillStyle = '#111b34';
  ctx.fillRect(0, y, WORLD.width, CROWD_HEIGHT);
  if (arenaArt.crowdReady) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(arenaArt.crowd, 0, y, WORLD.width, CROWD_HEIGHT);
  } else {
    // Simple fallback seating blocks while the generated crowd strip loads.
    for (let x = 0; x < WORLD.width; x += 28) {
      const color = ['#263b66', '#bf3f57', '#e6b94f', '#345aa2'][Math.floor(x / 28) % 4];
      ctx.fillStyle = color;
      ctx.fillRect(x + 4, y + 38 + (x % 3) * 3, 12, 16);
      ctx.fillStyle = '#f3c78e';
      ctx.fillRect(x + 7, y + 31 + (x % 3) * 3, 7, 7);
    }
  }
  ctx.restore();
}

function drawGlassBand(ctx, y) {
  const left = WORLD.left - 5;
  const width = WORLD.right - WORLD.left + 10;
  ctx.fillStyle = 'rgba(109,170,217,.16)';
  ctx.fillRect(left, y, width, GLASS_HEIGHT);
  // Broad transparent panes and dark uprights reproduce the plexiglass rhythm.
  for (let x = left + 10; x < WORLD.right - 8; x += 152) {
    ctx.fillStyle = 'rgba(210,238,255,.22)';
    ctx.fillRect(x, y + 5, 145, GLASS_HEIGHT - 10);
    ctx.fillStyle = '#395e82';
    ctx.fillRect(x + 144, y, 8, GLASS_HEIGHT);
    ctx.fillStyle = 'rgba(240,250,255,.58)';
    ctx.fillRect(x + 145, y + 3, 2, GLASS_HEIGHT - 6);
    ctx.fillStyle = 'rgba(219,243,255,.42)';
    ctx.fillRect(x + 16, y + 11, 3, 23);
    ctx.fillRect(x + 76, y + 8, 2, 17);
  }
  ctx.fillStyle = '#d8f0ff';
  ctx.fillRect(left, y, width, 4);
  ctx.fillStyle = '#456b91';
  ctx.fillRect(left, y + GLASS_HEIGHT - 5, width, 5);
}

function drawBoardBand(ctx, y, bottom = false) {
  const left = WORLD.left - 16;
  const width = WORLD.right - WORLD.left + 32;
  ctx.fillStyle = '#14294c';
  roundRect(ctx, left, y, width, BOARD_HEIGHT, 34, '#14294c');
  roundRect(ctx, left + 4, y + 3, width - 8, BOARD_HEIGHT - 6, 28, '#f5f4eb');
  if (arenaArt.boardsReady) {
    // The generated fascia is drawn upright on both sides; the kickplate is
    // placed separately so sponsor lettering never appears upside-down.
    const adX = WORLD.left + 120;
    const adWidth = WORLD.right - WORLD.left - 240;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(arenaArt.boards, adX, y + (bottom ? 8 : 2), adWidth, BOARD_HEIGHT - 14);
  } else {
    for (let x = left + 120; x < WORLD.right - 100; x += 250) {
      ctx.fillStyle = ['#263e76', '#a52d4a', '#e3b83f'][Math.floor(x / 250) % 3];
      ctx.fillRect(x, y + 18, 170, 36);
      ctx.fillStyle = '#fff6dd';
      ctx.fillRect(x + 12, y + 27, 100, 5);
    }
  }
  // Bright yellow kickplate faces the playing surface on both sides.
  ctx.fillStyle = '#f4c43e';
  ctx.fillRect(left + 8, bottom ? y : y + BOARD_HEIGHT - 11, width - 16, 8);
  ctx.fillStyle = '#c4384c';
  ctx.fillRect(left + 8, bottom ? y + 8 : y + BOARD_HEIGHT - 3, width - 16, 4);
  ctx.fillStyle = '#203d6c';
  ctx.fillRect(left + 8, bottom ? y + BOARD_HEIGHT - 5 : y + 1, width - 16, 4);
}

function getIcePattern(ctx) {
  if (!arenaArt.iceReady) return null;
  if (!arenaArt.icePattern || arenaArt.patternContext !== ctx) {
    arenaArt.icePattern = ctx.createPattern(arenaArt.ice, 'repeat');
    arenaArt.patternContext = ctx;
  }
  return arenaArt.icePattern;
}

function drawRink(ctx) {
  const left = WORLD.left; const top = WORLD.top;
  const width = WORLD.right - WORLD.left; const height = WORLD.bottom - WORLD.top;

  // Stands, glass and advertising now live outside the playable sheet. They
  // scroll with the rink, rather than being a static overlay on the viewport.
  ctx.fillStyle = '#09162e';
  ctx.fillRect(0, 0, WORLD.width, WORLD.height);
  drawCrowdBand(ctx, 0);
  drawCrowdBand(ctx, WORLD.height - CROWD_HEIGHT, true);
  drawGlassBand(ctx, CROWD_HEIGHT);
  drawGlassBand(ctx, WORLD.height - CROWD_HEIGHT - GLASS_HEIGHT);

  // Deep outer boards and rounded end caps form the backing for the fascia.
  roundRect(ctx, left - 22, top - 22, width + 44, height + 44, 88, '#11294d');
  roundRect(ctx, left - 13, top - 13, width + 26, height + 26, 80, '#e8f4fb');
  roundRect(ctx, left - 5, top - 5, width + 10, height + 10, 74, '#2d4f82');
  roundRect(ctx, left, top, width, height, 70, '#d7ecfa');

  // Place the board fascia on top of the rounded base, with the kickplate
  // aligned to the ice on both sides of the rink.
  drawBoardBand(ctx, CROWD_HEIGHT + GLASS_HEIGHT, false);
  drawBoardBand(ctx, WORLD.height - CROWD_HEIGHT - GLASS_HEIGHT - BOARD_HEIGHT, true);

  ctx.save();
  roundRectPath(ctx, left + 5, top + 5, width - 10, height - 10, 65);
  ctx.clip();

  const gradient = ctx.createLinearGradient(left, top, WORLD.right, WORLD.bottom);
  gradient.addColorStop(0, '#bde3fa');
  gradient.addColorStop(0.48, '#d0edfc');
  gradient.addColorStop(1, '#b9def6');
  ctx.fillStyle = gradient;
  ctx.fillRect(left, top, width, height);

  const icePattern = getIcePattern(ctx);
  if (icePattern) {
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = icePattern;
    ctx.fillRect(left, top, width, height);
    ctx.globalAlpha = 1;
  }

  // A cool sheen and a few sharp reflected-light blocks sit above the texture.
  ctx.fillStyle = 'rgba(255,255,255,.12)';
  for (let x = left + 90; x < WORLD.right - 80; x += 460) {
    ctx.fillRect(x, top + 22, 28, 5);
    ctx.fillRect(x + 20, top + 28, 5, 18);
  }

  // Regulation markings, painted over the generated ice.
  ctx.fillStyle = 'rgba(238,70,82,.18)';
  ctx.fillRect(WORLD.centreX - 4, top, 8, height);
  ctx.fillStyle = 'rgba(47,92,219,.17)';
  ctx.fillRect(840, top, 9, height);
  ctx.fillRect(1751, top, 9, height);

  ctx.strokeStyle = '#e94d5a';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(WORLD.centreX, top); ctx.lineTo(WORLD.centreX, WORLD.bottom); ctx.stroke();

  ctx.strokeStyle = '#466ad8';
  ctx.lineWidth = 6;
  [845, 1755].forEach((x) => { ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, WORLD.bottom); ctx.stroke(); });

  ctx.strokeStyle = 'rgba(236,79,91,.82)';
  ctx.lineWidth = 5;
  [GOAL_LINE_LEFT_X, GOAL_LINE_RIGHT_X].forEach((x) => { ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, WORLD.bottom); ctx.stroke(); });

  // Centre circle and a simple pixel-style crossed-sticks crest.
  ctx.strokeStyle = 'rgba(56,112,195,.76)';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(WORLD.centreX, WORLD.centreY, 146, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = 'rgba(42,77,137,.18)';
  ctx.fillRect(WORLD.centreX - 84, WORLD.centreY - 8, 168, 16);
  ctx.fillRect(WORLD.centreX - 8, WORLD.centreY - 84, 16, 168);
  ctx.fillStyle = 'rgba(235,75,84,.82)';
  ctx.fillRect(WORLD.centreX - 10, WORLD.centreY - 10, 20, 20);
  ctx.fillStyle = 'rgba(255,255,255,.7)';
  ctx.fillRect(WORLD.centreX - 4, WORLD.centreY - 4, 8, 8);

  // Face-off circles are symmetric around the rink centre.
  const faceoffXs = [520, 2080];
  const faceoffYs = [GOAL_Y - 260, GOAL_Y + 260];
  faceoffXs.forEach((x) => {
    faceoffYs.forEach((y) => {
      ctx.strokeStyle = 'rgba(49,94,192,.66)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y, 88, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#e64e58'; ctx.fill();
      ctx.strokeStyle = 'rgba(229,74,83,.65)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x - 35, y); ctx.lineTo(x + 35, y); ctx.stroke();
    });
  });

  // Goal creases sit on the goal lines and remain a clear, saturated blue.
  for (const x of [GOAL_LINE_LEFT_X, GOAL_LINE_RIGHT_X]) {
    const sign = x < WORLD.centreX ? 1 : -1;
    ctx.fillStyle = 'rgba(77,145,220,.24)';
    ctx.beginPath();
    ctx.moveTo(x + sign * 8, GOAL_Y - 138);
    ctx.arc(x + sign * 8, GOAL_Y, 138, -Math.PI / 2, Math.PI / 2, sign < 0);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(55,107,189,.6)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x + sign * 8, GOAL_Y, 138, -Math.PI / 2, Math.PI / 2, sign < 0); ctx.stroke();
  }
  ctx.restore();

  drawNet(ctx, GOAL_LINE_LEFT_X, GOAL_Y, -1);
  drawNet(ctx, GOAL_LINE_RIGHT_X, GOAL_Y, 1);

  // Pixel-sharp outer kickplate and upper dasher rail around the rounded ends.
  ctx.strokeStyle = '#f3c43f';
  ctx.lineWidth = 8;
  roundRectPath(ctx, left + 2, top + 2, width - 4, height - 4, 66);
  ctx.stroke();
  ctx.strokeStyle = '#f5fbff';
  ctx.lineWidth = 4;
  roundRectPath(ctx, left - 4, top - 4, width + 8, height + 8, 72);
  ctx.stroke();
}
function drawNet(ctx, x, y, facing) {
  const w = NET_DEPTH; const h = GOAL_HALF * 2;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing, 1);
  ctx.fillStyle = 'rgba(231,240,234,.28)'; ctx.fillRect(0, -h / 2, w, h);
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 8; ctx.strokeRect(0, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(45,79,111,.58)'; ctx.lineWidth = 2;
  for (let xx = 8; xx < w; xx += 13) { ctx.beginPath(); ctx.moveTo(xx, -h / 2); ctx.lineTo(xx, h / 2); ctx.stroke(); }
  for (let yy = -h / 2 + 10; yy < h / 2; yy += 13) { ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(w, yy); ctx.stroke(); }
  ctx.fillStyle = '#e94d5a'; ctx.fillRect(0, -h / 2, 12, h);
  ctx.restore();
}

function roundRect(ctx, x, y, width, height, radius, fill) {
  roundRectPath(ctx, x, y, width, height, radius); ctx.fillStyle = fill; ctx.fill();
}
function roundRectPath(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + width, y, x + width, y + height, r); ctx.arcTo(x + width, y + height, x, y + height, r); ctx.arcTo(x, y + height, x, y, r); ctx.arcTo(x, y, x + width, y, r); ctx.closePath();
}

function drawPixelRing(ctx, x, y, color, radius = 18, pixel = 3) {
  // One stepped reticle made from square pixels, matching the player sprites.
  const points = new Set();
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    const px = Math.round((x + Math.cos(angle) * radius) / pixel) * pixel;
    const py = Math.round((y + Math.sin(angle) * radius * 0.62) / pixel) * pixel;
    points.add(`${px},${py}`);
  }
  ctx.fillStyle = color;
  for (const point of points) {
    const [px, py] = point.split(',').map(Number);
    ctx.fillRect(px - pixel / 2, py - pixel / 2, pixel, pixel);
  }
}

function getAimPreview() {
  const carrier = ownerPlayer();
  const selected = controlledPlayer();
  if (state !== 'live' || faceoffCountdown > 0 || !carrier || !selected ||
      carrier.id !== selected.id || carrier.team !== 0) return null;

  const mode = currentInput.passHeld ? 'pass' : currentInput.actionHeld ? 'shoot' : null;
  if (!mode) return null;

  const direction = normalize(carrier.aimX, carrier.aimY);
  if (Math.hypot(direction.x, direction.y) < 0.1) return null;

  // Passing snaps only when a teammate is clearly in the projected lane.
  if (mode === 'pass') {
    const candidates = teams[carrier.team].players
      .filter((p) => p.active && !p.goalie && p.id !== carrier.id)
      .map((p) => {
        const dx = p.x - carrier.x;
        const dy = p.y - carrier.y;
        const along = dx * direction.x + dy * direction.y;
        const across = Math.abs(dx * direction.y - dy * direction.x);
        return { player: p, along, across };
      })
      .filter((item) => item.along > 90 && item.along < 520 && item.across < 58)
      .sort((a, b) => a.along - b.along);

    if (candidates.length) {
      const target = candidates[0].player;
      return {
        x: target.x, y: target.y, startX: puck.x, startY: puck.y,
        receiver: target.id, mode, colour: '#20c86b'
      };
    }
  }

  const distance = mode === 'shoot' ? 480 : 390;
  return {
    x: clamp(carrier.x + direction.x * distance, ICE.left + 35, ICE.right - 35),
    y: clamp(carrier.y + direction.y * distance, ICE.top + 35, ICE.bottom - 35),
    startX: puck.x, startY: puck.y, receiver: null, mode, colour: '#ffffff'
  };
}

function drawAimPreview(ctx) {
  const preview = getAimPreview();
  if (!preview) return;
  const dx = preview.x - preview.startX;
  const dy = preview.y - preview.startY;
  const length = Math.hypot(dx, dy);
  if (length < 10) return;

  const ux = dx / length;
  const uy = dy / length;
  const colour = preview.colour;

  // Dark pixel edging keeps a white aim visible over the pale ice.
  for (let distance = 14; distance < length - 12; distance += 18) {
    const x = Math.round(preview.startX + ux * distance);
    const y = Math.round(preview.startY + uy * distance);
    ctx.fillStyle = '#17375d';
    ctx.fillRect(x - 4, y - 4, 8, 8);
    ctx.fillStyle = colour;
    ctx.fillRect(x - 2, y - 2, 4, 4);
  }

  const normalX = -uy;
  const normalY = ux;
  const tipX = preview.x;
  const tipY = preview.y;
  const arrowPixels = [
    [tipX - ux * 8, tipY - uy * 8],
    [tipX - ux * 13 + normalX * 6, tipY - uy * 13 + normalY * 6],
    [tipX - ux * 13 - normalX * 6, tipY - uy * 13 - normalY * 6]
  ];
  ctx.fillStyle = '#17375d';
  for (const [x, y] of arrowPixels) ctx.fillRect(Math.round(x) - 4, Math.round(y) - 4, 8, 8);
  ctx.fillStyle = colour;
  for (const [x, y] of arrowPixels) ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 4, 4);

  // A navy outer ring makes white legible; a green inner ring marks a snapped
  // teammate without confusing it with the blue rink paint.
  drawPixelRing(ctx, tipX, tipY, '#17375d', 22, 3);
  drawPixelRing(ctx, tipX, tipY, colour, 17, 3);
}

function drawPassReceiverHighlight(ctx) {
  const preview = getAimPreview();
  if (!preview || preview.mode !== 'pass' || !preview.receiver) return;
  const receiver = findPlayer(preview.receiver);
  if (!receiver || !receiver.active) return;

  // The endpoint colour tells the player a pass has snapped; this larger
  // ring makes the receiving skater unmistakable against the busy ice.
  drawPixelRing(ctx, receiver.x, receiver.y + 17, '#17375d', 37, 4);
  drawPixelRing(ctx, receiver.x, receiver.y + 17, '#20c86b', 32, 3);
}

function playerSpriteRow(p) {
  const teamOffset = p.team * 6;
  if (p.animationState === 'shoot') return teamOffset + 2;
  if (p.animationState === 'check') return teamOffset + 3;
  if (p.animationState === 'hit' || p.animationState === 'hitStanding') return teamOffset + 4;
  if (p.animationState === 'knockedDown') return teamOffset + 5;
  return teamOffset + (Math.hypot(p.vx, p.vy) > 12 ? Math.floor(p.animation) % 2 : 0);
}

function drawPlayer(ctx, p) {
  if (!p.active) return;
  const selected = p.id === selectedPlayerId;
  const cellWidth = 24;
  const cellHeight = 24;
  const column = p.facing;
  const row = playerSpriteRow(p);
  ctx.save();

  // The atlas contains two skating strides plus stick-action and impact poses.
  ctx.fillStyle = 'rgba(16,50,70,.22)';
  ctx.beginPath();
  ctx.ellipse(p.x + 5, p.y + 18, p.goalie ? 40 : 32, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  if (selected) drawPixelRing(ctx, p.x, p.y + 18, '#ffdf64', 22, 4);
  if (spritesReady) {
    const sx = column * cellWidth;
    const sy = row * cellHeight;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(spriteSheet, sx, sy, cellWidth, cellHeight, p.x - 43, p.y - 54, 86, 84);
  } else {
    const team = teams[p.team];
    ctx.fillStyle = team.primary;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, 23, 31, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = team.secondary;
    ctx.beginPath();
    ctx.arc(p.x, p.y - 5, 15, 0, Math.PI * 2);
    ctx.fill();
  }
  if (p.goalie) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(p.x, p.y + 10, 39, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();
  }
  if (selected) {
    ctx.fillStyle = '#fff4c1';
    ctx.font = '900 14px Arial';
    ctx.textAlign = 'center';
    ctx.fillText('▼', p.x, p.y - 48);
  }
  ctx.restore();
}

function drawPuck(ctx) {
  // Elevated perspective pixel sprite taken from the supplied reference; preserve its top face and lower sidewall.
  for (const trail of puck.trail) {
    const alpha = clamp(trail.life / 0.28, 0, 1) * 0.36;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#263448';
    ctx.fillRect(Math.round(trail.x) - 2, Math.round(trail.y) - 1, 4, 2);
  }
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = false;
  if (puckSpriteReady) {
    ctx.drawImage(puckSprite, Math.round(puck.x - PUCK_DRAW_WIDTH / 2), Math.round(puck.y - PUCK_DRAW_HEIGHT / 2), PUCK_DRAW_WIDTH, PUCK_DRAW_HEIGHT);
  } else {
    // A deliberately chunky fallback while the PNG is still loading.
    ctx.fillStyle = '#08080d';
    ctx.fillRect(Math.round(puck.x) - 8, Math.round(puck.y) - 6, 16, 10);
    ctx.fillRect(Math.round(puck.x) - 6, Math.round(puck.y) - 7, 12, 2);
    ctx.fillStyle = '#494956';
    ctx.fillRect(Math.round(puck.x) - 7, Math.round(puck.y) - 5, 14, 7);
    ctx.fillStyle = '#30303d';
    ctx.fillRect(Math.round(puck.x) - 6, Math.round(puck.y) + 2, 12, 3);
    ctx.fillStyle = '#9293a3';
    ctx.fillRect(Math.round(puck.x) - 7, Math.round(puck.y) + 1, 2, 4);
    ctx.fillRect(Math.round(puck.x) - 4, Math.round(puck.y) - 4, 3, 2);
  }
}

function drawParticles(ctx) {
  for (const particle of particles) {
    const alpha = clamp(particle.life / particle.maxLife, 0, 1);
    ctx.globalAlpha = alpha; ctx.fillStyle = particle.color;
    ctx.save(); ctx.translate(particle.x, particle.y); ctx.rotate(matchElapsed * 4 + particle.x * 0.01);
    ctx.fillRect(-particle.size * 0.5, -particle.size * 0.5, particle.size, particle.size * 1.8); ctx.restore();
  }
  ctx.globalAlpha = 1;
}

function render() {
  const ctx = context;
  if (!ctx) return;
  ctx.clearRect(0, 0, VIEW.width, VIEW.height);
  ctx.fillStyle = '#bdddd8'; ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.save();
  ctx.translate(VIEW.width / 2 - camera.x, VIEW.height / 2 - camera.y);
  drawRink(ctx);
  drawAimPreview(ctx);
  drawPuck(ctx);
  const players = allPlayers().slice().sort((a, b) => a.y - b.y);
  for (const p of players) drawPlayer(ctx, p);
  drawPassReceiverHighlight(ctx);
  drawParticles(ctx);
  ctx.restore();
  if (goalFlash > 0) {
    ctx.fillStyle = `rgba(255,239,182,${goalFlash * 0.11})`;
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  }
  if (pixiTexture) pixiTexture.source.update();
}

function syncHomePlayerPanel() {
  const roster = teams[0].players;
  const selected = roster.find((p) => p.id === selectedPlayerId && !p.goalie) ?? null;

  if (selected) {
    const health = Math.round(clamp(selected.health, 0, PLAYER_HEALTH_MAX));
    ui.selectedPlayerName.textContent = selected.name;
    ui.selectedPlayerDetail.textContent = `#${selected.number} · ${selected.role} · LINE ${selected.line}`;
    ui.selectedPlayerHealthValue.textContent = `${health}%`;
    ui.selectedPlayerHealthTrack.setAttribute('aria-valuenow', String(health));
    ui.selectedPlayerHealthTrack.setAttribute('aria-label', `${selected.name} health`);
    ui.selectedPlayerHealthFill.style.width = `${health}%`;
    ui.selectedPlayerHealthTrack.dataset.health = selected.health >= 80
      ? 'healthy' : selected.health > 60 ? 'strained' : 'critical';
  } else {
    ui.selectedPlayerName.textContent = 'No skater selected';
    ui.selectedPlayerDetail.textContent = 'AWAITING LINE-UP';
    ui.selectedPlayerHealthValue.textContent = '—';
    ui.selectedPlayerHealthTrack.setAttribute('aria-valuenow', '0');
    ui.selectedPlayerHealthFill.style.width = '0%';
    ui.selectedPlayerHealthTrack.dataset.health = 'empty';
  }

  const entries = roster.map((p) => {
    const item = document.createElement('li');
    item.className = 'home-roster-entry';
    item.dataset.playerId = p.id;
    item.dataset.line = String(p.line);
    if (p.id === selectedPlayerId) {
      item.classList.add('is-selected');
      item.setAttribute('aria-current', 'true');
    }
    if (!p.active) item.classList.add('is-inactive');
    if (p.injured) item.classList.add('is-injured');
    if (p.inPenaltyBox) item.classList.add('is-penalised');

    const number = document.createElement('span');
    number.className = 'roster-number';
    number.textContent = `#${p.number}`;

    const name = document.createElement('span');
    name.className = 'roster-name';
    name.textContent = p.name;

    const role = document.createElement('span');
    role.className = 'roster-role';
    role.textContent = p.goalie ? 'G' : p.role;

    const line = document.createElement('span');
    line.className = 'roster-line';
    line.textContent = p.goalie ? 'GK' : `L${p.line}`;

    item.title = `${p.name} · ${p.goalie ? 'GOALKEEPER' : p.role} · ${p.active ? 'ACTIVE' : p.injured ? 'INJURED' : p.inPenaltyBox ? 'PENALTY BOX' : 'RESERVE'}`;
    item.append(number, name, role, line);
    return item;
  });
  ui.homeRosterList.replaceChildren(...entries);
}

function syncHud(force = false) {
  syncHomePlayerPanel();
  ui.homeScore.textContent = String(teams[0].score);
  ui.awayScore.textContent = String(teams[1].score);
  ui.clock.textContent = formatClock(gameSeconds);
  ui.period.textContent = `${ordinal(period)} PERIOD`;
  if (state === 'paused') ui.status.textContent = 'PAUSED';
  else if (state === 'complete') ui.status.textContent = 'FINAL';
  else if (state === 'intermission') ui.status.textContent = activeRulesMessage || 'INTERMISSION';
  else if (faceoff.active) ui.status.textContent = faceoff.phase === 'result' ? 'FACEOFF RESULT' : 'FACEOFF';
  else ui.status.textContent = activeRulesMessage || 'LIVE';
  if (faceoff.active && state === 'live') {
    ui.status.textContent = faceoff.phase === 'result' ? 'FACEOFF RESULT' : 'FACEOFF';
    ui.bottomStatus.textContent = faceoff.phase === 'result'
      ? (faceoff.winnerTeam === 0 ? 'PIONEERS WIN THE DRAW' : 'ICEBREAKERS WIN THE DRAW')
      : 'FACEOFF · MASH SPACE OR ENTER';
  } else {
    if (state === 'live' && !['GOAL!', 'ICING', 'PENALTY', 'SHOT ON GOAL', 'PASS'].includes(activeRulesMessage)) ui.status.textContent = 'LIVE';
    if (state === 'live') ui.bottomStatus.textContent = `PERIOD ${period} · ${teams[0].penaltyTime > 0 ? 'PIONEERS PK' : teams[1].penaltyTime > 0 ? 'PIONEERS PP' : 'PUCK DROP IN PROGRESS'}`;
  }
}

function togglePause() {
  if (state === 'complete' || state === 'intermission') return;
  if (state === 'paused') {
    state = previousState;
    ui.pauseOverlay.classList.add('hidden');
    ui.pause.textContent = 'Ⅱ';
  } else {
    previousState = state;
    state = 'paused';
    ui.pauseOverlay.classList.remove('hidden');
    ui.pause.textContent = '▶';
  }
  syncHud(true);
}

function onKeyDown(event) {
  const key = event.key;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter'].includes(key)) event.preventDefault();
  if (key === 'r' || key === 'R') { if (state === 'complete') restartMatch(); }
  if (key === 'Escape') { pressed.add('Escape'); return; }
  if (!keys.has(key)) pressed.add(key);
  keys.add(key);
}
function onKeyUp(event) {
  if (keys.has(event.key)) released.add(event.key);
  keys.delete(event.key);
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('blur', () => {
  keys.clear();
  pressed.clear();
  released.clear();
  previousContextualHeld = false;
  previousActionHeld = false;
  contextualInputMode = null;
  contextualActorId = null;
  currentInput = { passHeld: false, actionHeld: false, sprintHeld: false };
});
ui.pause.addEventListener('click', togglePause);
$('resume-button').addEventListener('click', togglePause);

async function initialisePixi() {
  try {
    const PIXI = await Promise.race([
      import('https://cdn.jsdelivr.net/npm/pixi.js@8.23.0/dist/pixi.mjs'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('PixiJS CDN request timed out')), 3200))
    ]);
    const offscreen = document.createElement('canvas');
    offscreen.width = VIEW.width; offscreen.height = VIEW.height;
    const offscreenContext = offscreen.getContext('2d', { alpha: false });
    const app = new PIXI.Application();
    await app.init({ background: '#c9f2ed', antialias: false, autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2), resizeTo: $('playfield'), preference: 'webgl', powerPreference: 'high-performance' });
    app.canvas.setAttribute('aria-label', 'Ice hockey rink and players');
    app.canvas.id = 'pixi-game-canvas';
    const texture = PIXI.Texture.from(offscreen);
    // Preserve hard pixel edges when the logical 1280x720 canvas is fitted to
    // the responsive playfield. Linear filtering was blurring every sprite.
    texture.source.scaleMode = 'nearest';
    const display = new PIXI.Sprite(texture);
    display.roundPixels = true;
    app.stage.addChild(display);
    const layoutDisplay = () => {
      const scale = Math.min(app.screen.width / VIEW.width, app.screen.height / VIEW.height);
      display.width = VIEW.width * scale; display.height = VIEW.height * scale;
      display.x = (app.screen.width - display.width) / 2; display.y = (app.screen.height - display.height) / 2;
    };
    layoutDisplay();
    app.renderer.on?.('resize', layoutDisplay);
    window.addEventListener('resize', layoutDisplay);
    canvas.replaceWith(app.canvas);
    renderCanvas = offscreen;
    context = offscreenContext;
    pixiTexture = texture;
    pixiApplication = app;
    pixiDisplay = display;
    rendererName = 'PixiJS 8';
    window.__ICE_HOCKEY__.renderer = rendererName;
    // The offscreen game is scaled as a single pixel-art texture by Pixi's renderer.
    app.ticker.maxFPS = 60;
  } catch (error) {
    rendererName = 'Canvas fallback (Pixi unavailable)';
    window.__ICE_HOCKEY__.renderer = rendererName;
    console.info('PixiJS could not be loaded; using the local Canvas2D fallback.', error?.message ?? error);
  }
}

function getSnapshot() {
  return {
    state, period, clock: Math.ceil(gameSeconds), formattedClock: formatClock(gameSeconds),
    faceoff: {
      active: faceoff.active, phase: faceoff.phase,
      timeRemaining: Number(faceoff.timeRemaining.toFixed(3)),
      setupRemaining: Number(faceoff.setupRemaining.toFixed(3)),
      dropRemaining: Number(faceoff.dropRemaining.toFixed(3)),
      progress: Number(faceoff.progress.toFixed(3)), taps: faceoff.taps,
      winnerTeam: faceoff.winnerTeam,
      homeWinProbability: Number(faceoffWinProbability(faceoff.progress).toFixed(3))
    },
    score: teams.map((team) => team.score),
    players: teams.map((team) => team.players.filter((p) => p.active).length),
    playerStats: allPlayers().map((p) => ({
      id: p.id, team: p.team, number: p.number, name: p.name, role: p.role, line: p.line,
      active: p.active, injured: p.injured, inPenaltyBox: p.inPenaltyBox,
      health: Number(p.health.toFixed(2)), speed: p.speed,
      aggression: p.aggression.map((entry) => ({ playerId: entry.playerId, value: Number(entry.value.toFixed(2)) })),
      feistiness: p.feistiness, sprinting: p.sprinting,
      puckPickupCooldown: Number(p.puckPickupCooldown.toFixed(2)),
      aiCheckCooldown: Number(p.aiCheckCooldown.toFixed(2)),
      knockdownRecovery: Number(p.knockdownRecovery.toFixed(2)),
      animationState: p.animationState
    })),
    selectedPlayer: selectedPlayerId,
    playerSelectionOrder: availablePlayersByPuckDistance().map((p) => ({
      id: p.id, distance: Math.round(distance(p, puck))
    })),
    selectedPosition: (() => { const p = findPlayer(selectedPlayerId); return p ? { x: Math.round(p.x), y: Math.round(p.y) } : null; })(),
    puck: { x: Math.round(puck.x), y: Math.round(puck.y), vx: Math.round(puck.vx), vy: Math.round(puck.vy), owner: puck.owner, lastTouchTeam: puck.lastTouchTeam, lastShotType: puck.lastShot?.type ?? null },
    successfulChecks, checkAttempts, actionReleaseCount, passCount, lastPassActorId,
    lastActionRelease, lastCheckAttempt,
    faceoffCountdown: Number(faceoffCountdown.toFixed(3)),
    checkCooldown: Number(checkCooldown.toFixed(3)),
    playerSprites: allPlayers().map((p) => ({
      id: p.id, facing: p.facing, state: p.animationState, row: playerSpriteRow(p), column: p.facing,
      x: Math.round(p.x), y: Math.round(p.y)
    })),
    puckSprite: { ready: puckSpriteReady, sourceWidth: puckSprite.naturalWidth, sourceHeight: puckSprite.naturalHeight, renderWidth: PUCK_DRAW_WIDTH, renderHeight: PUCK_DRAW_HEIGHT },
    arenaArt: { iceReady: arenaArt.iceReady, crowdReady: arenaArt.crowdReady, boardsReady: arenaArt.boardsReady, worldWidth: WORLD.width, worldHeight: WORLD.height, rinkTop: WORLD.top, rinkBottom: WORLD.bottom },
    goalLines: { left: GOAL_LINE_LEFT_X, right: GOAL_LINE_RIGHT_X },
    aimPreview: (() => { const preview = getAimPreview(); return preview ? { x: Math.round(preview.x), y: Math.round(preview.y), receiver: preview.receiver, mode: preview.mode, colour: preview.colour } : null; })(),
    camera: { x: Math.round(camera.x), y: Math.round(camera.y) },
    attackDirections: teams.map((team) => team.direction),
    penalties: teams.map((team) => Math.ceil(team.penaltyTime)),
    renderer: rendererName
  };
}

window.__ICE_HOCKEY__ = {
  getSnapshot,
  pause: togglePause,
  shoot: () => shootPuck(controlledPlayer()),
  pass: () => passPuck(controlledPlayer()),
  cyclePlayer: () => selectPlayer(true),
  simulateGoal: (teamIndex = 0) => scoreGoal(clamp(teamIndex, 0, 1)),
  simulatePeriodEnd: () => { faceoffCountdown = 0; gameSeconds = 0; updatePeriodClock(0); },
  check: () => attemptCheck(controlledPlayer()),
  setPuck: (x, y, vx = 0, vy = 0) => { puck.x = x; puck.y = y; puck.vx = vx; puck.vy = vy; puck.owner = null; puck.lastTouchTeam = null; puck.lastShot = null; },
  setFaceoffProgress: (progress) => { faceoff.progress = clamp(progress, -1, 1); syncFaceoffUI(); },
  skipFaceoffForTest: (winnerTeam = 0) => {
    faceoff.active = true; faceoff.phase = 'result'; faceoff.winnerTeam = clamp(winnerTeam, 0, 1);
    faceoff.resultTimer = 0; completeFaceoff();
  },
  setControlledPlayerPuck: () => { const p = controlledPlayer(); selectedPlayerId = p.id; manualSelectionCycleActive = false; puck.x = p.x; puck.y = p.y; puck.owner = p.id; p.aimX = teams[0].direction; p.aimY = 0; },
  setControlledPlayerPosition: (x, y) => { const p = controlledPlayer(); p.x = clamp(x, ICE.left + 75, ICE.right - 75); p.y = clamp(y, ICE.top + 75, ICE.bottom - 75); p.vx = 0; p.vy = 0; manualSelectTimer = 2.5; },
  setPlayerPosition: (id, x, y, freeze = false) => { const p = findPlayer(id); if (p) { p.x = clamp(x, ICE.left + 75, ICE.right - 75); p.y = clamp(y, ICE.top + 75, ICE.bottom - 75); p.vx = 0; p.vy = 0; p.testFrozen = freeze; } },
  setControlledPlayerId: (id) => { const p = findPlayer(id); if (p && p.team === 0 && !p.goalie) { selectedPlayerId = p.id; manualSelectTimer = 2.5; manualSelectionCycleActive = false; } },
  setPuckOwner: (id) => { const p = findPlayer(id); if (p && p.active && !p.goalie) { puck.owner = p.id; puck.x = p.x; puck.y = p.y; puck.vx = 0; puck.vy = 0; puck.lastTouchTeam = p.team; puck.lastShot = null; p.aiCooldown = 1000; if (p.team === 0) { selectedPlayerId = p.id; manualSelectionCycleActive = false; } } },
  setCheckCooldown: (seconds = 0) => { checkCooldown = Math.max(0, seconds); },
  setPlayerStats: (id, stats = {}) => {
    const p = findPlayer(id);
    if (!p || !stats || typeof stats !== 'object') return false;
    if (Number.isFinite(stats.health)) p.health = clamp(stats.health, 0, PLAYER_HEALTH_MAX);
    if (Number.isFinite(stats.speed)) p.speed = clamp(stats.speed, 0, 100);
    if (Number.isFinite(stats.feistiness)) p.feistiness = clamp(stats.feistiness, 0, 100);
    return true;
  },
  setPlayerAggression: (id, opponentId, value) => {
    const p = findPlayer(id);
    const entry = p?.aggression.find((item) => item.playerId === opponentId);
    if (!entry || !Number.isFinite(value)) return false;
    entry.value = clamp(value, 0, 100);
    return true;
  },
  setPlayerAICheckCooldown: (id, seconds = 0) => {
    const p = findPlayer(id);
    if (p) p.aiCheckCooldown = Math.max(0, seconds);
  },
  restartMatch,
  setPuckImageLoaded: () => puckSpriteReady,
  get canvas() { return renderCanvas; }
};

async function boot() {
  resetFaceoff(false);
  syncHud(true);
  await initialisePixi();
  function frame(timestamp) {
    const dt = Math.min(0.05, Math.max(0, (timestamp - lastFrame) / 1000));
    lastFrame = timestamp;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  flashCallout('LET’S PLAY HOCKEY!', 'The puck is down. You’re up.', 3.5);
  window.__ICE_HOCKEY__.ready = true;
}

boot();
