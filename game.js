'use strict';

/* ==========================================================================
   G0680: Geode Sextant - Main Canvas Screen, State System & Game Loop
   ========================================================================== */

/**
 * High-level game state identifiers.
 */
const GAME_STATUS = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  LEVEL_COMPLETE: 'LEVEL_COMPLETE',
  WIN: 'WIN',
  GAME_OVER: 'GAME_OVER',
});

/**
 * Centralized default configuration for virtual canvas space,
 * player state, level state, and initial game status.
 */
const GAME_CONFIG = {
  // Fixed 16:9 virtual design resolution used for undistorted uniform scaling
  width: 1280,
  height: 720,

  // Cap device pixel ratio for crisp HiDPI rendering without excessive GPU cost
  maxDevicePixelRatio: 2,

  // Clamp frame delta to prevent large simulation jumps after tab switches
  maxDeltaTime: 0.05,

  // Ambient dust motes purely for menu/backdrop atmosphere
  ambientMoteCount: 32,

  // Initial player spawn and flight state
  player: {
    x: 640,
    y: 620,
    angle: -Math.PI / 2,
    velocityX: 0,
    velocityY: 0,
    collisionRadius: 20,
    health: 4,
    maxHealth: 4,
    collisionCooldown: 0,
    collisionTime: 0,
    collisionHazardIds: [],
    targetX: null,
    targetY: null,
    routeDistance: 0,
    targetRouteDistance: null,
    active: false,
  },

  // Initial level state
  level: {
    index: 1,
    name: 'Uncharted Cavity',
    loaded: false,
    mirrors: [],
    selectedMirrorId: null,
    shoals: [],
    shoalTime: 0,
    crystalShards: [],
    crystalShardTime: 0,
    empTime: 0,
    lastUsedMirrorId: null,
    empLockedMirrorId: null,
    empLockTimeRemaining: 0,
  },

  // Initial game lifecycle status
  status: GAME_STATUS.MENU,
};

/**
 * Level-specific sextant layouts. Mirror behavior and rendering are shared
 * across levels, while each level can configure its own number of nodes.
 */
const LEVEL_DEFINITIONS = [
  {
    index: 1,
    name: 'Quartz Facet',
    lightSource: { x: 640, y: 165.4 },
    receiver: { x: 584.2, y: 118.4, radius: 28 },
    mirrors: [
      { id: 'north', label: 'NORTH FACET', x: 420, y: 350, rotation: 25, target: 70 },
      { id: 'south', label: 'SOUTH FACET', x: 860, y: 350, rotation: 145, target: 110 },
    ],
    shoals: [
      {
        id: 'cross-current',
        pattern: 'horizontal',
        x: 626.6,
        y: 547.6,
        amplitude: 54,
        period: 5.6,
        phase: -Math.PI / 2,
        collisionRadius: 22,
      },
      {
        id: 'falling-drift',
        pattern: 'vertical',
        x: 692.4,
        y: 461.2,
        amplitude: 48,
        period: 7.2,
        phase: -1.31,
        collisionRadius: 22,
      },
      {
        id: 'orbiting-shoal',
        pattern: 'loop',
        x: 662.2,
        y: 351.8,
        amplitudeX: 58,
        amplitudeY: 28,
        period: 8.4,
        phase: 0.46,
        collisionRadius: 23,
      },
    ],
  },
  {
    index: 2,
    name: 'Echo Cavern',
    lightSource: { x: 640, y: 90 },
    receiver: { x: 900, y: 520, radius: 28 },
    mirrors: [
      { id: 'west', label: 'WEST FACET', x: 360, y: 440, rotation: 25, target: 59 },
      { id: 'east', label: 'EAST FACET', x: 920, y: 330, rotation: 150, target: 93 },
      { id: 'crown', label: 'CROWN FACET', x: 540, y: 210, rotation: 65, target: 119 },
    ],
    shoals: [
      {
        id: 'needle-current',
        pattern: 'horizontal',
        x: 670,
        y: 565,
        amplitude: 56,
        period: 4.8,
        phase: -0.8,
        collisionRadius: 23,
      },
      {
        id: 'deep-drift',
        pattern: 'vertical',
        x: 790,
        y: 470,
        amplitude: 46,
        period: 5.2,
        phase: 1.1,
        collisionRadius: 23,
      },
      {
        id: 'echo-loop',
        pattern: 'loop',
        x: 690,
        y: 380,
        amplitudeX: 52,
        amplitudeY: 34,
        period: 6.3,
        phase: 0.6,
        collisionRadius: 24,
      },
      {
        id: 'violet-sweep',
        pattern: 'horizontal',
        x: 620,
        y: 290,
        amplitude: 48,
        period: 4.5,
        phase: 1.7,
        collisionRadius: 22,
      },
      {
        id: 'crown-fall',
        pattern: 'vertical',
        x: 740,
        y: 215,
        amplitude: 40,
        period: 5.7,
        phase: -0.9,
        collisionRadius: 22,
      },
    ],
    crystalShards: [
      {
        id: 'resonance-crossing',
        pattern: 'horizontal',
        x: 750,
        y: 500,
        amplitude: 46,
        period: 4.1,
        phase: -0.5,
        collisionRadius: 17,
      },
      {
        id: 'resonance-riser',
        pattern: 'vertical',
        x: 650,
        y: 350,
        amplitude: 38,
        period: 5.3,
        phase: 0.8,
        collisionRadius: 17,
      },
      {
        id: 'resonance-crown',
        pattern: 'horizontal',
        x: 780,
        y: 245,
        amplitude: 42,
        period: 4.7,
        phase: 2.1,
        collisionRadius: 17,
      },
    ],
  },
];

const MIRROR_ROTATION_STEP = 5;
const MIRROR_MIN_ANGLE = 0;
const MIRROR_MAX_ANGLE = 180;
const MIRROR_ALIGNMENT_TOLERANCE = 2;
const NAVIGATION_ROUTE_SAFE_RADIUS = 36;
const NAVIGATION_ROUTE_SPEED = 150;
const EMP_PULSE_INTERVAL = 24;
const EMP_WARNING_DURATION = 5;
const EMP_ACTIVE_DURATION = 1.8;
const EMP_SWITCH_LOCK_DURATION = 3.5;
const SCENE_TRANSITION_DURATION = 0.72;
const NAVIGATION_ROUTE_CURVES = [
  {
    start: { x: 640, y: 620 },
    control1: { x: 630, y: 638 },
    control2: { x: 550, y: 592 },
    end: { x: 663, y: 519 },
  },
  {
    start: { x: 663, y: 519 },
    control1: { x: 777, y: 445 },
    control2: { x: 559, y: 415 },
    end: { x: 632, y: 339 },
  },
  {
    start: { x: 632, y: 339 },
    control1: { x: 693, y: 275 },
    control2: { x: 729, y: 258 },
    end: { x: 640, y: 245 },
  },
];
const LEVEL_2_ROUTE_CURVES = [
  {
    start: { x: 640, y: 620 },
    control1: { x: 585, y: 605 },
    control2: { x: 590, y: 545 },
    end: { x: 700, y: 530 },
  },
  {
    start: { x: 700, y: 530 },
    control1: { x: 810, y: 520 },
    control2: { x: 850, y: 475 },
    end: { x: 800, y: 455 },
  },
  {
    start: { x: 800, y: 455 },
    control1: { x: 855, y: 400 },
    control2: { x: 800, y: 350 },
    end: { x: 715, y: 375 },
  },
  {
    start: { x: 715, y: 375 },
    control1: { x: 610, y: 400 },
    control2: { x: 560, y: 340 },
    end: { x: 620, y: 290 },
  },
  {
    start: { x: 620, y: 290 },
    control1: { x: 680, y: 230 },
    control2: { x: 660, y: 180 },
    end: { x: 745, y: 215 },
  },
  {
    start: { x: 745, y: 215 },
    control1: { x: 810, y: 180 },
    control2: { x: 845, y: 145 },
    end: { x: 920, y: 155 },
  },
];
const NAVIGATION_CURVES_BY_LEVEL = {
  1: NAVIGATION_ROUTE_CURVES,
  2: LEVEL_2_ROUTE_CURVES,
};

function getBezierPoint(curve, t) {
  const inverse = 1 - t;
  const startWeight = inverse * inverse * inverse;
  const control1Weight = 3 * inverse * inverse * t;
  const control2Weight = 3 * inverse * t * t;
  const endWeight = t * t * t;
  return {
    x:
      curve.start.x * startWeight +
      curve.control1.x * control1Weight +
      curve.control2.x * control2Weight +
      curve.end.x * endWeight,
    y:
      curve.start.y * startWeight +
      curve.control1.y * control1Weight +
      curve.control2.y * control2Weight +
      curve.end.y * endWeight,
  };
}

function createNavigationRoute(curves = NAVIGATION_ROUTE_CURVES) {
  const points = [];
  let distance = 0;
  let previous = null;
  const samplesPerCurve = 40;

  for (let curveIndex = 0; curveIndex < curves.length; curveIndex += 1) {
    const curve = curves[curveIndex];
    const firstSample = curveIndex === 0 ? 0 : 1;
    for (let step = firstSample; step <= samplesPerCurve; step += 1) {
      const point = getBezierPoint(curve, step / samplesPerCurve);
      if (previous) {
        distance += Math.hypot(point.x - previous.x, point.y - previous.y);
      }
      points.push({ ...point, distance });
      previous = point;
    }
  }

  return { points, length: distance };
}

function getPatternPosition(hazard, time) {
  const phase = (2 * Math.PI * time) / hazard.period + hazard.phase;
  const originX = hazard.originX === undefined ? hazard.x : hazard.originX;
  const originY = hazard.originY === undefined ? hazard.y : hazard.originY;
  if (hazard.pattern === 'horizontal') {
    return {
      x: originX + Math.cos(phase) * hazard.amplitude,
      y: originY,
    };
  }
  if (hazard.pattern === 'vertical') {
    return {
      x: originX,
      y: originY + Math.cos(phase) * hazard.amplitude,
    };
  }
  return {
    x: originX + Math.cos(phase) * hazard.amplitudeX,
    y: originY + Math.sin(phase) * hazard.amplitudeY,
  };
}

/**
 * Runtime game state cloned from GAME_CONFIG so defaults remain intact.
 */
const gameState = {
  width: GAME_CONFIG.width,
  height: GAME_CONFIG.height,
  viewport: {
    displayWidth: GAME_CONFIG.width,
    displayHeight: GAME_CONFIG.height,
    dpr: 1,
    scale: 1,
    offsetX: 0,
    offsetY: 0,
  },
  player: { ...GAME_CONFIG.player },
  level: { ...GAME_CONFIG.level },
  status: GAME_CONFIG.status,
  time: 0,
  stateTime: 0,
  transitionTimeRemaining: 0,
};

/**
 * Canvas UI button definitions in virtual (1280 x 720) coordinates.
 */
const BUTTONS = {
  play: {
    id: 'play',
    label: 'PLAY',
    x: GAME_CONFIG.width / 2 - 125,
    y: 448,
    width: 250,
    height: 62,
  },
  backToMenu: {
    id: 'backToMenu',
    label: 'MENU',
    x: GAME_CONFIG.width - 182,
    y: 32,
    width: 150,
    height: 48,
  },
  toggleMute: {
    id: 'toggleMute',
    label: 'SOUND ON',
    x: 664,
    y: 32,
    width: 140,
    height: 48,
  },
  pause: {
    id: 'pause',
    label: 'PAUSE',
    x: 818,
    y: 32,
    width: 100,
    height: 48,
  },
  resume: {
    id: 'resume',
    label: 'RESUME',
    x: 818,
    y: 32,
    width: 100,
    height: 48,
  },
  restart: {
    id: 'restart',
    label: 'RESTART',
    x: 930,
    y: 32,
    width: 140,
    height: 48,
  },
  continueToLevel2: {
    id: 'continueToLevel2',
    label: 'CONTINUE TO LEVEL 2',
    x: GAME_CONFIG.width / 2 - 210,
    y: 454,
    width: 420,
    height: 62,
  },
  retryLevel: {
    id: 'retryLevel',
    label: 'RETRY LEVEL',
    x: GAME_CONFIG.width / 2 - 210,
    y: 534,
    width: 200,
    height: 58,
  },
  replay: {
    id: 'replay',
    label: 'REPLAY',
    x: GAME_CONFIG.width / 2 - 210,
    y: 534,
    width: 200,
    height: 58,
  },
  mainMenu: {
    id: 'mainMenu',
    label: 'MAIN MENU',
    x: GAME_CONFIG.width / 2 + 10,
    y: 534,
    width: 200,
    height: 58,
  },
};

/** Pointer tracking state in virtual canvas coordinates. */
const pointer = {
  x: -1,
  y: -1,
  isDown: false,
  hoveredButtonId: null,
};

const PLAYER_MOVEMENT_KEYS = new Set([
  'w',
  's',
  'arrowup',
  'arrowdown',
]);
const pressedKeys = new Set();

/** References to the canvas element, 2D context, and animation loop tracking. */
let canvas = null;
let ctx = null;
let animationFrameId = null;
let lastFrameTime = 0;

/** Decorative ambient motes rendered smoothly in the background. */
let ambientMotes = [];
let visualParticles = [];
let audioContext = null;
let masterAudioGain = null;
let ambientAudioGain = null;
let ambientAudioStarted = false;
let audioUnavailableReported = false;
let soundMuted = false;
let ambientSparkleTime = 0;
const buttonAnimations = new Map();

function ensureAudioContext() {
  if (!audioContext) {
    const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextConstructor) {
      if (!audioUnavailableReported) {
        console.warn('Web Audio is unavailable; game sounds are disabled.');
        audioUnavailableReported = true;
      }
      return null;
    }

    audioContext = new AudioContextConstructor();
    masterAudioGain = audioContext.createGain();
    masterAudioGain.gain.value = soundMuted ? 0 : 0.55;
    masterAudioGain.connect(audioContext.destination);
    ambientAudioGain = audioContext.createGain();
    ambientAudioGain.gain.value = 0.24;
    ambientAudioGain.connect(masterAudioGain);
  }

  if (audioContext.state === 'suspended') {
    audioContext.resume().catch((error) => {
      console.warn('Unable to resume game audio.', error);
    });
  }
  return audioContext;
}

function startAmbientAudio() {
  if (soundMuted || ambientAudioStarted) {
    return;
  }
  const audio = ensureAudioContext();
  if (!audio) {
    return;
  }

  const ambientNotes = [
    { frequency: 55, type: 'sine', volume: 0.42 },
    { frequency: 82.41, type: 'sine', volume: 0.2 },
    { frequency: 164.81, type: 'triangle', volume: 0.035 },
  ];
  for (let i = 0; i < ambientNotes.length; i += 1) {
    const note = ambientNotes[i];
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = note.type;
    oscillator.frequency.value = note.frequency;
    gain.gain.value = note.volume;
    oscillator.connect(gain);
    gain.connect(ambientAudioGain);
    oscillator.start();
  }

  const noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
  const noiseSamples = noiseBuffer.getChannelData(0);
  for (let i = 0; i < noiseSamples.length; i += 1) {
    noiseSamples[i] = (Math.random() * 2 - 1) * 0.18;
  }
  const caveWind = audio.createBufferSource();
  const lowPass = audio.createBiquadFilter();
  const windGain = audio.createGain();
  caveWind.buffer = noiseBuffer;
  caveWind.loop = true;
  lowPass.type = 'lowpass';
  lowPass.frequency.value = 360;
  windGain.gain.value = 0.035;
  caveWind.connect(lowPass);
  lowPass.connect(windGain);
  windGain.connect(ambientAudioGain);
  caveWind.start();
  ambientAudioStarted = true;
}

function setSoundMuted(muted) {
  soundMuted = muted;
  ambientSparkleTime = 0;
  BUTTONS.toggleMute.label = soundMuted ? 'SOUND OFF' : 'SOUND ON';
  if (masterAudioGain && audioContext) {
    const now = audioContext.currentTime;
    masterAudioGain.gain.cancelScheduledValues(now);
    masterAudioGain.gain.setValueAtTime(masterAudioGain.gain.value, now);
    masterAudioGain.gain.linearRampToValueAtTime(soundMuted ? 0 : 0.55, now + 0.06);
  }
  if (!soundMuted) {
    startAmbientAudio();
  }
}

function scheduleTone(frequency, endFrequency, duration, type, volume, delay = 0) {
  if (soundMuted) {
    return;
  }
  const audio = ensureAudioContext();
  if (!audio || !masterAudioGain) {
    return;
  }

  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), start + duration);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + Math.min(0.02, duration * 0.2));
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(envelope);
  envelope.connect(masterAudioGain);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

function playGameSound(sound) {
  if (soundMuted) {
    return;
  }
  startAmbientAudio();

  if (sound === 'click') {
    scheduleTone(560, 760, 0.065, 'triangle', 0.035);
  } else if (sound === 'mirror') {
    scheduleTone(420, 690, 0.11, 'triangle', 0.055);
    scheduleTone(920, 720, 0.16, 'sine', 0.025, 0.035);
  } else if (sound === 'alignment') {
    scheduleTone(440, 660, 0.2, 'sine', 0.065);
    scheduleTone(660, 990, 0.28, 'triangle', 0.055, 0.12);
    scheduleTone(990, 1320, 0.38, 'sine', 0.04, 0.26);
  } else if (sound === 'damage') {
    scheduleTone(150, 48, 0.28, 'sawtooth', 0.1);
    scheduleTone(620, 180, 0.2, 'square', 0.035, 0.025);
  } else if (sound === 'emp') {
    scheduleTone(680, 72, 0.62, 'sawtooth', 0.075);
    scheduleTone(190, 48, 0.8, 'triangle', 0.055, 0.05);
  } else if (sound === 'victory') {
    scheduleTone(392, 587, 0.3, 'triangle', 0.065);
    scheduleTone(523, 784, 0.34, 'sine', 0.055, 0.14);
    scheduleTone(659, 988, 0.62, 'triangle', 0.05, 0.3);
  } else if (sound === 'gameOver') {
    scheduleTone(240, 128, 0.38, 'triangle', 0.075);
    scheduleTone(160, 72, 0.62, 'sawtooth', 0.05, 0.24);
  } else if (sound === 'ambientSparkle') {
    scheduleTone(1318, 1046, 0.5, 'sine', 0.018);
    scheduleTone(1760, 1396, 0.62, 'sine', 0.012, 0.12);
  }
}

/* --------------------------------------------------------------------------
   Decorative Scene Helpers
   -------------------------------------------------------------------------- */

/**
 * Creates deterministic-feeling ambient dust motes in virtual canvas space.
 */
function createAmbientMotes() {
  const motes = [];
  for (let i = 0; i < GAME_CONFIG.ambientMoteCount; i += 1) {
    motes.push({
      x: Math.random() * GAME_CONFIG.width,
      y: Math.random() * GAME_CONFIG.height,
      radius: 1.2 + Math.random() * 2.4,
      speedY: -8 - Math.random() * 14,
      driftPhase: Math.random() * Math.PI * 2,
      driftSpeed: 0.4 + Math.random() * 0.7,
      alpha: 0.12 + Math.random() * 0.25,
      hue: Math.random() > 0.45 ? 'amethyst' : 'cyan',
    });
  }
  return motes;
}

function spawnVisualParticles(x, y, count, colors, speed) {
  const available = Math.max(0, 180 - visualParticles.length);
  const particleCount = Math.min(count, available);
  for (let i = 0; i < particleCount; i += 1) {
    const angle = (i / particleCount) * Math.PI * 2 + Math.random() * 0.24;
    const velocity = speed * (0.45 + Math.random() * 0.7);
    const lifetime = 0.42 + Math.random() * 0.5;
    visualParticles.push({
      x,
      y,
      velocityX: Math.cos(angle) * velocity,
      velocityY: Math.sin(angle) * velocity,
      lifetime,
      maxLifetime: lifetime,
      radius: 1.5 + Math.random() * 2.6,
      color: colors[i % colors.length],
    });
  }
}

function updateVisualParticles(dt) {
  visualParticles = visualParticles.filter((particle) => {
    particle.lifetime -= dt;
    particle.x += particle.velocityX * dt;
    particle.y += particle.velocityY * dt;
    particle.velocityX *= Math.exp(-2.2 * dt);
    particle.velocityY *= Math.exp(-2.2 * dt);
    return particle.lifetime > 0;
  });
}

function renderVisualParticles() {
  if (visualParticles.length === 0) {
    return;
  }

  ctx.save();
  for (let i = 0; i < visualParticles.length; i += 1) {
    const particle = visualParticles[i];
    const fade = particle.lifetime / particle.maxLifetime;
    ctx.globalAlpha = fade;
    ctx.fillStyle = particle.color;
    ctx.shadowColor = particle.color;
    ctx.shadowBlur = 8 + particle.radius * 2;
    ctx.beginPath();
    ctx.arc(particle.x, particle.y, particle.radius * fade, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = fade * 0.72;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(particle.x - particle.radius * 2, particle.y);
    ctx.lineTo(particle.x + particle.radius * 2, particle.y);
    ctx.moveTo(particle.x, particle.y - particle.radius * 2);
    ctx.lineTo(particle.x, particle.y + particle.radius * 2);
    ctx.strokeStyle = particle.color;
    ctx.stroke();
  }
  ctx.restore();
}

function updateButtonAnimations(dt) {
  const activeButtons = getActiveButtons();
  for (let i = 0; i < activeButtons.length; i += 1) {
    if (!buttonAnimations.has(activeButtons[i].id)) {
      buttonAnimations.set(activeButtons[i].id, { hover: 0, click: 0 });
    }
  }

  const blend = 1 - Math.exp(-dt * 16);
  buttonAnimations.forEach((animation, buttonId) => {
    const targetHover = pointer.hoveredButtonId === buttonId ? 1 : 0;
    animation.hover += (targetHover - animation.hover) * blend;
    animation.click = Math.max(0, animation.click - dt * 3.5);
  });
}

function triggerButtonClickAnimation(buttonId) {
  let animation = buttonAnimations.get(buttonId);
  if (!animation) {
    animation = { hover: 0, click: 0 };
    buttonAnimations.set(buttonId, animation);
  }
  animation.click = 1;
}

/**
 * Loads a level's mirror data without coupling the shared puzzle to its layout.
 */
function loadLevel(levelIndex) {
  const definition = LEVEL_DEFINITIONS.find((level) => level.index === levelIndex);
  if (!definition) {
    console.error(`Cannot load missing sextant level ${levelIndex}.`);
    return false;
  }

  const routeCurves = NAVIGATION_CURVES_BY_LEVEL[definition.index] || NAVIGATION_ROUTE_CURVES;
  gameState.level = {
    index: definition.index,
    name: definition.name,
    loaded: true,
    routeCurves,
    route: createNavigationRoute(routeCurves),
    destination: routeCurves[routeCurves.length - 1].end,
    lightSource: { ...definition.lightSource },
    receiver: { ...definition.receiver },
    shoals: (definition.shoals || []).map((shoal) => ({
      ...shoal,
      originX: shoal.x,
      originY: shoal.y,
      ...getPatternPosition(shoal, 0),
    })),
    shoalTime: 0,
    crystalShards: (definition.crystalShards || []).map((shard) => ({
      ...shard,
      originX: shard.x,
      originY: shard.y,
      ...getPatternPosition(shard, 0),
    })),
    crystalShardTime: 0,
    empTime: 0,
    lastUsedMirrorId: definition.mirrors[0] ? definition.mirrors[0].id : null,
    empLockedMirrorId: null,
    empLockTimeRemaining: 0,
    mirrors: definition.mirrors.map((mirror) => ({
      ...mirror,
      aligned: false,
    })),
    selectedMirrorId: definition.mirrors[0] ? definition.mirrors[0].id : null,
  };
  return true;
}

function getNextLevelDefinition() {
  return LEVEL_DEFINITIONS.find((level) => level.index === gameState.level.index + 1) || null;
}

function getEmpPulseState() {
  if (gameState.level.index !== 2) {
    return { phase: 'inactive', timeRemaining: 0, elapsed: 0 };
  }

  const cycleTime = gameState.level.empTime % EMP_PULSE_INTERVAL;
  if (cycleTime < EMP_WARNING_DURATION) {
    return {
      phase: 'warning',
      timeRemaining: EMP_WARNING_DURATION - cycleTime,
      elapsed: 0,
    };
  }
  if (cycleTime < EMP_WARNING_DURATION + EMP_ACTIVE_DURATION) {
    return {
      phase: 'active',
      timeRemaining: EMP_WARNING_DURATION + EMP_ACTIVE_DURATION - cycleTime,
      elapsed: cycleTime - EMP_WARNING_DURATION,
    };
  }
  return {
    phase: 'idle',
    timeRemaining: EMP_PULSE_INTERVAL + EMP_WARNING_DURATION - cycleTime,
    elapsed: 0,
  };
}

function isEmpSwitchLocked(mirrorId) {
  return (
    mirrorId !== null &&
    mirrorId === gameState.level.empLockedMirrorId &&
    gameState.level.empLockTimeRemaining > 0
  );
}

function getEmpSwitchLockTime(mirrorId) {
  return isEmpSwitchLocked(mirrorId) ? gameState.level.empLockTimeRemaining : 0;
}

function startLevel(levelIndex) {
  const definition = LEVEL_DEFINITIONS.find((level) => level.index === levelIndex);
  if (!definition) {
    console.error(`Cannot start missing sextant level ${levelIndex}.`);
    return false;
  }

  if (gameState.status !== GAME_STATUS.MENU) {
    setGameState(GAME_STATUS.MENU);
  }
  gameState.level.index = definition.index;
  setGameState(GAME_STATUS.PLAYING);
  return gameState.status === GAME_STATUS.PLAYING;
}

function normalizeDegrees(degrees) {
  return ((degrees % 360) + 360) % 360;
}

function getMirrorAlignmentError(mirror) {
  const difference = normalizeDegrees(mirror.rotation - mirror.target);
  return Math.min(difference, 360 - difference);
}

function isMirrorAligned(mirror) {
  return getMirrorAlignmentError(mirror) <= MIRROR_ALIGNMENT_TOLERANCE;
}

function getRayCircleHit(origin, direction, target, radius, maxDistance) {
  const toTargetX = target.x - origin.x;
  const toTargetY = target.y - origin.y;
  const projection = toTargetX * direction.x + toTargetY * direction.y;
  if (projection < 0) {
    return null;
  }

  const perpendicularSquared =
    toTargetX * toTargetX + toTargetY * toTargetY - projection * projection;
  const radiusSquared = radius * radius;
  if (perpendicularSquared > radiusSquared) {
    return null;
  }

  const offset = Math.sqrt(radiusSquared - perpendicularSquared);
  let distance = projection - offset;
  if (distance < 0) {
    distance = projection + offset;
  }
  if (distance > maxDistance) {
    return null;
  }

  return {
    x: origin.x + direction.x * distance,
    y: origin.y + direction.y * distance,
  };
}

function reflectBeam(direction, mirrorAngle) {
  const incomingAngle = Math.atan2(direction.y, direction.x);
  const surfaceAngle = (mirrorAngle * Math.PI) / 180;
  const reflectedAngle = 2 * surfaceAngle - incomingAngle;
  return {
    x: Math.cos(reflectedAngle),
    y: Math.sin(reflectedAngle),
  };
}

function calculateBeamPath() {
  const mirrors = gameState.level.mirrors;
  const source = gameState.level.lightSource;
  const receiver = gameState.level.receiver;
  const segments = [];
  const reachedMirrors = [];
  if (!source || !receiver || mirrors.length === 0) {
    return { segments, reachedMirrors, reachedReceiver: false };
  }

  const firstMirror = mirrors[0];
  const sourceDx = firstMirror.x - source.x;
  const sourceDy = firstMirror.y - source.y;
  const sourceLength = Math.hypot(sourceDx, sourceDy);
  let direction = {
    x: sourceDx / sourceLength,
    y: sourceDy / sourceLength,
  };
  segments.push({
    start: source,
    end: firstMirror,
    status: 'source',
  });
  reachedMirrors.push(firstMirror.id);

  for (let i = 0; i < mirrors.length; i += 1) {
    const mirror = mirrors[i];
    direction = reflectBeam(direction, mirror.rotation);

    const isLastMirror = i === mirrors.length - 1;
    const target = isLastMirror ? receiver : mirrors[i + 1];
    const hit = getRayCircleHit(
      mirror,
      direction,
      target,
      isLastMirror ? receiver.radius : 32,
      720
    );
    const end = hit || {
      x: mirror.x + direction.x * 720,
      y: mirror.y + direction.y * 720,
    };
    segments.push({
      start: mirror,
      end,
      status: hit ? 'hit' : 'miss',
    });

    if (!hit) {
      return { segments, reachedMirrors, reachedReceiver: false };
    }
    if (isLastMirror) {
      return { segments, reachedMirrors, reachedReceiver: true };
    }

    reachedMirrors.push(target.id);
  }

  return { segments, reachedMirrors, reachedReceiver: false };
}

function isSextantAligned() {
  return (
    gameState.level.mirrors.length > 0 &&
    gameState.level.mirrors.every(isMirrorAligned) &&
    calculateBeamPath().reachedReceiver
  );
}

function isNavigationRouteActive() {
  return (
    (gameState.status === GAME_STATUS.PLAYING || gameState.status === GAME_STATUS.PAUSED) &&
    isSextantAligned()
  );
}

function getNavigationRoutePosition(routeDistance) {
  const route = gameState.level.route;
  const points = route.points;
  const distance = Math.max(0, Math.min(route.length, routeDistance));
  let upperIndex = 1;
  while (upperIndex < points.length - 1 && points[upperIndex].distance < distance) {
    upperIndex += 1;
  }

  const start = points[upperIndex - 1];
  const end = points[upperIndex];
  const segmentDistance = end.distance - start.distance;
  const blend = segmentDistance === 0 ? 0 : (distance - start.distance) / segmentDistance;
  return {
    x: start.x + (end.x - start.x) * blend,
    y: start.y + (end.y - start.y) * blend,
    angle: Math.atan2(end.y - start.y, end.x - start.x),
  };
}

function getNearestNavigationRoutePoint(x, y) {
  const points = gameState.level.route.points;
  let closest = null;

  for (let i = 1; i < points.length; i += 1) {
    const start = points[i - 1];
    const end = points[i];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lengthSquared = dx * dx + dy * dy;
    const blend = lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((x - start.x) * dx + (y - start.y) * dy) / lengthSquared));
    const nearestX = start.x + dx * blend;
    const nearestY = start.y + dy * blend;
    const separation = Math.hypot(x - nearestX, y - nearestY);

    if (!closest || separation < closest.separation) {
      closest = {
        distance: start.distance + (end.distance - start.distance) * blend,
        separation,
      };
    }
  }

  return closest;
}

function updateShoals(dt) {
  gameState.level.shoalTime += dt;
  for (let i = 0; i < gameState.level.shoals.length; i += 1) {
    const shoal = gameState.level.shoals[i];
    Object.assign(shoal, getPatternPosition(shoal, gameState.level.shoalTime));
  }
}

function updateCrystalShards(dt) {
  gameState.level.crystalShardTime += dt;
  for (let i = 0; i < gameState.level.crystalShards.length; i += 1) {
    const shard = gameState.level.crystalShards[i];
    Object.assign(shard, getPatternPosition(shard, gameState.level.crystalShardTime));
  }
}

function updateEmpPulse(dt) {
  if (gameState.level.index !== 2) {
    return;
  }

  const wasActive = getEmpPulseState().phase === 'active';
  gameState.level.empTime += dt;
  const isActive = getEmpPulseState().phase === 'active';
  let lockStarted = false;
  if (!wasActive && isActive) {
    gameState.level.empLockedMirrorId =
      gameState.level.lastUsedMirrorId || gameState.level.selectedMirrorId;
    gameState.level.empLockTimeRemaining = gameState.level.empLockedMirrorId
      ? EMP_SWITCH_LOCK_DURATION
      : 0;
    lockStarted = gameState.level.empLockTimeRemaining > 0;
    playGameSound('emp');
    spawnVisualParticles(
      GAME_CONFIG.width / 2,
      GAME_CONFIG.height / 2,
      46,
      ['#8defff', '#d3fbff', '#9b83ff'],
      250
    );
  }

  if (!lockStarted && gameState.level.empLockTimeRemaining > 0) {
    gameState.level.empLockTimeRemaining = Math.max(
      0,
      gameState.level.empLockTimeRemaining - dt
    );
    if (gameState.level.empLockTimeRemaining === 0) {
      gameState.level.empLockedMirrorId = null;
    }
  }
}

function checkHazardCollision() {
  const player = gameState.player;
  if (
    gameState.status !== GAME_STATUS.PLAYING ||
    !player.active
  ) {
    return false;
  }

  const hazards = gameState.level.shoals.concat(gameState.level.crystalShards);
  const overlappingHazards = hazards.filter(
    (item) =>
      Math.hypot(player.x - item.x, player.y - item.y) <=
      player.collisionRadius + item.collisionRadius
  );
  const previousHazardIds = player.collisionHazardIds;
  player.collisionHazardIds = overlappingHazards.map((hazard) => hazard.id);

  const hasNewCollision = overlappingHazards.some(
    (hazard) => !previousHazardIds.includes(hazard.id)
  );
  if (!hasNewCollision || player.collisionCooldown > 0) {
    return false;
  }

  player.health = Math.max(0, player.health - 1);
  playGameSound('damage');
  spawnVisualParticles(
    player.x,
    player.y,
    22,
    ['#ff718e', '#ffc0d0', '#a883ff'],
    160
  );
  player.collisionCooldown = 1.2;
  player.collisionTime = 0.48;
  player.targetRouteDistance = null;
  player.routeDistance = Math.max(0, player.routeDistance - 28);
  const safePosition = getNavigationRoutePosition(player.routeDistance);
  player.x = safePosition.x;
  player.y = safePosition.y;
  player.velocityX = 0;
  player.velocityY = 0;

  if (player.health === 0) {
    setGameState(GAME_STATUS.GAME_OVER);
  }
  return true;
}

function rotateSelectedMirror(direction) {
  const mirror = gameState.level.mirrors.find(
    (item) => item.id === gameState.level.selectedMirrorId
  );
  if (!mirror || isEmpSwitchLocked(mirror.id)) {
    return;
  }

  gameState.level.lastUsedMirrorId = mirror.id;
  const wasAligned = isSextantAligned();
  const previousRotation = mirror.rotation;
  mirror.rotation = Math.max(
    MIRROR_MIN_ANGLE,
    Math.min(
      MIRROR_MAX_ANGLE,
      mirror.rotation + direction * MIRROR_ROTATION_STEP
    )
  );
  mirror.aligned = isMirrorAligned(mirror);
  if (mirror.rotation !== previousRotation) {
    playGameSound('mirror');
    spawnVisualParticles(
      mirror.x,
      mirror.y,
      9,
      ['#91edff', '#e8ffff', '#bca3ff'],
      82
    );
  }
  if (!wasAligned && isSextantAligned()) {
    playGameSound('alignment');
    spawnVisualParticles(
      gameState.level.receiver.x,
      gameState.level.receiver.y,
      34,
      ['#85ffda', '#e2fff6', '#8deaff'],
      155
    );
  }
}

function getMirrorRotationButtons() {
  const mirror = gameState.level.mirrors.find(
    (item) => item.id === gameState.level.selectedMirrorId
  );
  if (!mirror) {
    return [];
  }

  return [
    {
      id: 'rotateMirrorLeft',
      mirrorId: mirror.id,
      label: '- 5°',
      x: mirror.x - 52,
      y: mirror.y + 130,
      width: 48,
      height: 34,
    },
    {
      id: 'rotateMirrorRight',
      mirrorId: mirror.id,
      label: '+ 5°',
      x: mirror.x + 4,
      y: mirror.y + 130,
      width: 48,
      height: 34,
    },
  ];
}

function getMirrorAtPoint(x, y) {
  return gameState.level.mirrors.find(
    (mirror) => Math.hypot(x - mirror.x, y - mirror.y) <= 78
  );
}

/**
 * Returns the active interactive button(s) for the current game state.
 */
function getActiveButtons() {
  switch (gameState.status) {
    case GAME_STATUS.MENU:
      return [BUTTONS.play, BUTTONS.toggleMute];
    case GAME_STATUS.PLAYING:
      return [
        BUTTONS.pause,
        BUTTONS.restart,
        BUTTONS.backToMenu,
        BUTTONS.toggleMute,
        ...getMirrorRotationButtons(),
      ];
    case GAME_STATUS.PAUSED:
      return [BUTTONS.resume, BUTTONS.restart, BUTTONS.backToMenu, BUTTONS.toggleMute];
    case GAME_STATUS.LEVEL_COMPLETE:
      return getNextLevelDefinition()
        ? [BUTTONS.continueToLevel2, BUTTONS.retryLevel, BUTTONS.mainMenu, BUTTONS.toggleMute]
        : [BUTTONS.retryLevel, BUTTONS.mainMenu, BUTTONS.toggleMute];
    case GAME_STATUS.WIN:
    case GAME_STATUS.GAME_OVER:
      return [BUTTONS.replay, BUTTONS.mainMenu, BUTTONS.toggleMute];
    default:
      return [];
  }
}

/**
 * Checks whether a virtual point lies inside a rectangular button.
 */
function isPointInButton(px, py, btn) {
  return (
    px >= btn.x &&
    px <= btn.x + btn.width &&
    py >= btn.y &&
    py <= btn.y + btn.height
  );
}

/**
 * Converts browser viewport coordinates into virtual (1280 x 720) coordinates.
 */
function screenToVirtual(clientX, clientY) {
  if (!canvas) {
    return { x: -1, y: -1 };
  }
  const rect = canvas.getBoundingClientRect();
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const { scale, offsetX, offsetY } = gameState.viewport;

  return {
    x: (localX - offsetX) / scale,
    y: (localY - offsetY) / scale,
  };
}

/**
 * Updates hovered button state and pointer cursor style.
 */
function updateHoverState() {
  const buttons = getActiveButtons();
  let hovered = null;

  for (let i = 0; i < buttons.length; i += 1) {
    if (isPointInButton(pointer.x, pointer.y, buttons[i])) {
      hovered = buttons[i].id;
      break;
    }
  }

  pointer.hoveredButtonId = hovered;
  if (canvas) {
    const hoveringMirror = gameState.status === GAME_STATUS.PLAYING &&
      getMirrorAtPoint(pointer.x, pointer.y);
    const hoveringRoute = gameState.status === GAME_STATUS.PLAYING &&
      isNavigationRouteActive() &&
      getNearestNavigationRoutePoint(pointer.x, pointer.y).separation <=
        NAVIGATION_ROUTE_SAFE_RADIUS;
    canvas.style.cursor = hovered
      ? 'pointer'
      : hoveringMirror || hoveringRoute
        ? 'pointer'
        : gameState.status === GAME_STATUS.PLAYING
          ? 'crosshair'
          : 'default';
  }
}

/* --------------------------------------------------------------------------
   Game State Management
   -------------------------------------------------------------------------- */

/**
 * Transitions the game to a validated state in GAME_STATUS.
 */
function setGameState(nextStatus) {
  if (!Object.values(GAME_STATUS).includes(nextStatus)) {
    console.warn(`Ignored invalid game state transition: "${nextStatus}"`);
    return;
  }

  if (gameState.status === nextStatus) {
    return;
  }
  const previousStatus = gameState.status;

  if (
    (nextStatus === GAME_STATUS.LEVEL_COMPLETE || nextStatus === GAME_STATUS.GAME_OVER) &&
    gameState.status !== GAME_STATUS.PLAYING
  ) {
    return;
  }

  if (nextStatus === GAME_STATUS.WIN) {
    playGameSound('victory');
    spawnVisualParticles(
      gameState.level.destination.x,
      gameState.level.destination.y,
      72,
      ['#9dffe3', '#c8ffff', '#e8dcff'],
      180
    );
  } else if (nextStatus === GAME_STATUS.GAME_OVER) {
    playGameSound('gameOver');
    spawnVisualParticles(
      gameState.player.x,
      gameState.player.y,
      30,
      ['#ff718e', '#ffb1c0', '#9b75ff'],
      125
    );
  }

  if (nextStatus === GAME_STATUS.PLAYING && gameState.status === GAME_STATUS.PAUSED) {
    gameState.player.active = true;
  } else if (nextStatus === GAME_STATUS.PLAYING) {
    Object.assign(gameState.player, GAME_CONFIG.player, { active: true });
    if (!loadLevel(gameState.level.index)) {
      return;
    }
  } else if (nextStatus === GAME_STATUS.PAUSED) {
    gameState.player.velocityX = 0;
    gameState.player.velocityY = 0;
    pressedKeys.clear();
  } else {
    gameState.player.active = false;
    gameState.player.velocityX = 0;
    gameState.player.velocityY = 0;
    gameState.player.targetX = null;
    gameState.player.targetY = null;
    gameState.player.targetRouteDistance = null;
    pressedKeys.clear();
  }

  gameState.status = nextStatus;
  if (nextStatus === GAME_STATUS.PLAYING && previousStatus === GAME_STATUS.MENU) {
    gameState.transitionTimeRemaining = SCENE_TRANSITION_DURATION;
  }
  gameState.stateTime = 0;
  pointer.isDown = false;
  updateHoverState();
}

/**
 * Handles activation of a canvas UI button.
 */
function retryCurrentLevel() {
  setGameState(GAME_STATUS.MENU);
  setGameState(GAME_STATUS.PLAYING);
}

function startNewGame() {
  gameState.level.index = LEVEL_DEFINITIONS[0].index;
  setGameState(GAME_STATUS.PLAYING);
}

function handleButtonClick(buttonId) {
  triggerButtonClickAnimation(buttonId);
  if (buttonId === 'toggleMute') {
    setSoundMuted(!soundMuted);
    if (!soundMuted) {
      playGameSound('click');
    }
    return;
  }
  if (buttonId !== 'rotateMirrorLeft' && buttonId !== 'rotateMirrorRight') {
    playGameSound('click');
  }

  if (buttonId === 'play') {
    startNewGame();
  } else if (buttonId === 'pause') {
    setGameState(GAME_STATUS.PAUSED);
  } else if (buttonId === 'resume') {
    setGameState(GAME_STATUS.PLAYING);
  } else if (
    buttonId === 'restart' ||
    buttonId === 'retryLevel' ||
    buttonId === 'replay'
  ) {
    retryCurrentLevel();
  } else if (buttonId === 'backToMenu' || buttonId === 'mainMenu') {
    setGameState(GAME_STATUS.MENU);
  } else if (buttonId === 'continueToLevel2') {
    const nextLevel = getNextLevelDefinition();
    if (nextLevel) {
      startLevel(nextLevel.index);
    } else {
      console.error('Cannot continue because no next sextant level is configured.');
    }
  } else if (buttonId === 'rotateMirrorLeft') {
    rotateSelectedMirror(-1);
  } else if (buttonId === 'rotateMirrorRight') {
    rotateSelectedMirror(1);
  }
}

/* --------------------------------------------------------------------------
   Input Handlers
   -------------------------------------------------------------------------- */

function handlePointerMove(event) {
  const pt = screenToVirtual(event.clientX, event.clientY);
  pointer.x = pt.x;
  pointer.y = pt.y;
  updateHoverState();
}

function handlePointerDown(event) {
  startAmbientAudio();
  const pt = screenToVirtual(event.clientX, event.clientY);
  pointer.x = pt.x;
  pointer.y = pt.y;
  pointer.isDown = true;
  updateHoverState();
}

function handlePointerUp(event) {
  const pt = screenToVirtual(event.clientX, event.clientY);
  pointer.x = pt.x;
  pointer.y = pt.y;

  const wasDown = pointer.isDown;
  pointer.isDown = false;
  updateHoverState();

  if (wasDown && pointer.hoveredButtonId) {
    handleButtonClick(pointer.hoveredButtonId);
  } else if (wasDown && gameState.status === GAME_STATUS.PLAYING) {
    const selectedMirror = getMirrorAtPoint(pt.x, pt.y);
    if (selectedMirror) {
      gameState.level.selectedMirrorId = selectedMirror.id;
      gameState.level.lastUsedMirrorId = selectedMirror.id;
      updateHoverState();
      return;
    }

    if (isNavigationRouteActive()) {
      const routePoint = getNearestNavigationRoutePoint(pt.x, pt.y);
      if (routePoint && routePoint.separation <= NAVIGATION_ROUTE_SAFE_RADIUS) {
        gameState.player.targetRouteDistance = routePoint.distance;
      }
    }
  }
}

function handlePointerLeave() {
  pointer.x = -1;
  pointer.y = -1;
  pointer.isDown = false;
  updateHoverState();
}

function handleKeyDown(event) {
  startAmbientAudio();
  const key = event.key.toLowerCase();
  if (gameState.status === GAME_STATUS.MENU) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      startNewGame();
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    if (gameState.status === GAME_STATUS.PLAYING) {
      setGameState(GAME_STATUS.PAUSED);
    } else if (gameState.status === GAME_STATUS.PAUSED) {
      setGameState(GAME_STATUS.PLAYING);
    } else {
      setGameState(GAME_STATUS.MENU);
    }
  } else if (
    gameState.status === GAME_STATUS.PLAYING &&
    ['a', 'd', 'arrowleft', 'arrowright'].includes(key)
  ) {
    event.preventDefault();
    rotateSelectedMirror(key === 'd' || key === 'arrowright' ? 1 : -1);
  } else if (gameState.status === GAME_STATUS.PLAYING && PLAYER_MOVEMENT_KEYS.has(key)) {
    event.preventDefault();
    pressedKeys.add(key);
    gameState.player.targetX = null;
    gameState.player.targetY = null;
    gameState.player.targetRouteDistance = null;
  }
}

function handleKeyUp(event) {
  const key = event.key.toLowerCase();
  if (PLAYER_MOVEMENT_KEYS.has(key)) {
    pressedKeys.delete(key);
  }
}

function handleWindowBlur() {
  pressedKeys.clear();
}

/* --------------------------------------------------------------------------
   Responsive Canvas Scaling (Uniform / Aspect-Ratio Preserving)
   -------------------------------------------------------------------------- */

/**
 * Resizes the canvas backing buffer to match the full viewport and calculates
 * a uniform scale transform so virtual 1280x720 content never distorts.
 */
function resizeCanvas() {
  if (!canvas || !ctx) {
    return;
  }

  const container = canvas.parentElement;
  const displayWidth = Math.max(1, container ? container.clientWidth : window.innerWidth);
  const displayHeight = Math.max(1, container ? container.clientHeight : window.innerHeight);
  const dpr = Math.min(
    window.devicePixelRatio || 1,
    GAME_CONFIG.maxDevicePixelRatio
  );

  // Uniform scale ensures circles and UI retain true proportions at any ratio
  const scale = Math.min(
    displayWidth / GAME_CONFIG.width,
    displayHeight / GAME_CONFIG.height
  );
  const offsetX = (displayWidth - GAME_CONFIG.width * scale) / 2;
  const offsetY = (displayHeight - GAME_CONFIG.height * scale) / 2;

  gameState.viewport.displayWidth = displayWidth;
  gameState.viewport.displayHeight = displayHeight;
  gameState.viewport.dpr = dpr;
  gameState.viewport.scale = scale;
  gameState.viewport.offsetX = offsetX;
  gameState.viewport.offsetY = offsetY;

  // Match physical pixel buffer to avoid blurriness on high-DPI displays
  canvas.width = Math.round(displayWidth * dpr);
  canvas.height = Math.round(displayHeight * dpr);

  updateHoverState();
}

/* --------------------------------------------------------------------------
   Game Loop (Update + Render via requestAnimationFrame)
   -------------------------------------------------------------------------- */

/**
 * Constrains ship movement to the charted route, which only opens after alignment.
 */
function updatePlayer(dt) {
  const player = gameState.player;
  if (!player.active) {
    return;
  }

  player.collisionCooldown = Math.max(0, player.collisionCooldown - dt);
  player.collisionTime = Math.max(0, player.collisionTime - dt);
  if (!isNavigationRouteActive()) {
    player.velocityX = 0;
    player.velocityY = 0;
    player.targetRouteDistance = null;
    return;
  }

  const forward = pressedKeys.has('w') || pressedKeys.has('arrowup');
  const reverse = pressedKeys.has('s') || pressedKeys.has('arrowdown');
  const direction = Number(forward) - Number(reverse);
  const previousX = player.x;
  const previousY = player.y;

  if (direction !== 0) {
    player.targetRouteDistance = null;
    player.routeDistance += direction * NAVIGATION_ROUTE_SPEED * dt;
  } else if (player.targetRouteDistance !== null) {
    const distanceToTarget = player.targetRouteDistance - player.routeDistance;
    const step = NAVIGATION_ROUTE_SPEED * dt;
    if (Math.abs(distanceToTarget) <= step) {
      player.routeDistance = player.targetRouteDistance;
      player.targetRouteDistance = null;
    } else {
      player.routeDistance += Math.sign(distanceToTarget) * step;
    }
  }

  player.routeDistance = Math.max(0, Math.min(gameState.level.route.length, player.routeDistance));
  const routePosition = getNavigationRoutePosition(player.routeDistance);
  player.x = routePosition.x;
  player.y = routePosition.y;
  if (dt > 0) {
    player.velocityX = (player.x - previousX) / dt;
    player.velocityY = (player.y - previousY) / dt;
  }

  const speed = Math.hypot(player.velocityX, player.velocityY);
  if (speed > 8) {
    const targetAngle = routePosition.angle;
    const angleDelta = Math.atan2(
      Math.sin(targetAngle - player.angle),
      Math.cos(targetAngle - player.angle)
    );
    player.angle += angleDelta * (1 - Math.exp(-12 * dt));
  }

  if (checkHazardCollision()) {
    return;
  }

  if (player.routeDistance >= gameState.level.route.length) {
    setGameState(
      gameState.level.index === 2 ? GAME_STATUS.WIN : GAME_STATUS.LEVEL_COMPLETE
    );
  }
}

/**
 * Updates ship navigation and lightweight ambient visuals.
 */
function update(dt) {
  gameState.time += dt;
  gameState.stateTime += dt;
  gameState.transitionTimeRemaining = Math.max(
    0,
    gameState.transitionTimeRemaining - dt
  );
  updateButtonAnimations(dt);
  updateVisualParticles(dt);
  if (ambientAudioStarted && !soundMuted) {
    ambientSparkleTime += dt;
    if (ambientSparkleTime >= 9) {
      ambientSparkleTime = 0;
      playGameSound('ambientSparkle');
    }
  }

  if (gameState.status === GAME_STATUS.PLAYING) {
    updateShoals(dt);
    updateCrystalShards(dt);
    updateEmpPulse(dt);
    updatePlayer(dt);
  }

  // Slowly drift ambient motes upward inside the virtual canvas area
  for (let i = 0; i < ambientMotes.length; i += 1) {
    const mote = ambientMotes[i];
    mote.y += mote.speedY * dt;
    mote.x += Math.sin(gameState.time * mote.driftSpeed + mote.driftPhase) * 10 * dt;

    if (mote.y < -12) {
      mote.y = GAME_CONFIG.height + 12;
      mote.x = Math.random() * GAME_CONFIG.width;
    }
  }
}

/**
 * Draws the seamless full-viewport background behind the virtual stage.
 */
function renderViewportBackdrop() {
  const { displayWidth, displayHeight, dpr } = gameState.viewport;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = displayWidth / 2;
  const cy = displayHeight / 2;
  const radius = Math.max(displayWidth, displayHeight) * 0.72;
  const levelTwo = gameState.level.index === 2;

  const grad = ctx.createRadialGradient(cx, cy, 20, cx, cy, radius);
  grad.addColorStop(0, levelTwo ? '#251746' : '#221c3a');
  grad.addColorStop(0.5, levelTwo ? '#13142d' : '#131526');
  grad.addColorStop(1, levelTwo ? '#070a19' : '#090a12');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, displayWidth, displayHeight);
}

function traceNavigationRoute() {
  const curves = gameState.level.routeCurves;
  ctx.beginPath();
  for (let i = 0; i < curves.length; i += 1) {
    const curve = curves[i];
    if (i === 0) {
      ctx.moveTo(curve.start.x, curve.start.y);
    }
    ctx.bezierCurveTo(
      curve.control1.x,
      curve.control1.y,
      curve.control2.x,
      curve.control2.y,
      curve.end.x,
      curve.end.y
    );
  }
}

/**
 * Draws the crystalline cavern and its glowing navigation channel.
 */
function renderCaveEnvironment() {
  const levelTwo = gameState.level.index === 2;
  const base = ctx.createLinearGradient(0, 0, 0, GAME_CONFIG.height);
  base.addColorStop(0, levelTwo ? '#100d29' : '#101126');
  base.addColorStop(0.52, levelTwo ? '#111532' : '#11172c');
  base.addColorStop(1, levelTwo ? '#080b20' : '#090d1d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);

  const cavernGlow = ctx.createRadialGradient(640, 350, 25, 640, 350, 590);
  cavernGlow.addColorStop(
    0,
    levelTwo ? 'rgba(70, 62, 156, 0.34)' : 'rgba(42, 69, 117, 0.28)'
  );
  cavernGlow.addColorStop(
    0.48,
    levelTwo ? 'rgba(31, 71, 128, 0.2)' : 'rgba(32, 37, 83, 0.15)'
  );
  cavernGlow.addColorStop(1, 'rgba(7, 9, 23, 0)');
  ctx.fillStyle = cavernGlow;
  ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);
  if (levelTwo) {
    const cyanGlow = ctx.createRadialGradient(950, 245, 8, 950, 245, 340);
    cyanGlow.addColorStop(0, 'rgba(43, 178, 224, 0.2)');
    cyanGlow.addColorStop(1, 'rgba(43, 178, 224, 0)');
    ctx.fillStyle = cyanGlow;
    ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);
    const violetGlow = ctx.createRadialGradient(350, 270, 6, 350, 270, 310);
    violetGlow.addColorStop(0, 'rgba(133, 77, 220, 0.17)');
    violetGlow.addColorStop(1, 'rgba(133, 77, 220, 0)');
    ctx.fillStyle = violetGlow;
    ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);
  }

  const wallGradient = ctx.createLinearGradient(0, 0, 245, 0);
  wallGradient.addColorStop(0, levelTwo ? '#08091d' : '#090b19');
  wallGradient.addColorStop(0.58, levelTwo ? '#1d173b' : '#17152e');
  wallGradient.addColorStop(
    1,
    levelTwo ? 'rgba(33, 48, 104, 0.28)' : 'rgba(31, 30, 64, 0.2)'
  );

  ctx.fillStyle = wallGradient;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(185, 0);
  ctx.lineTo(158, 88);
  ctx.lineTo(207, 154);
  ctx.lineTo(151, 229);
  ctx.lineTo(184, 306);
  ctx.lineTo(139, 391);
  ctx.lineTo(188, 470);
  ctx.lineTo(145, 556);
  ctx.lineTo(202, 639);
  ctx.lineTo(176, GAME_CONFIG.height);
  ctx.lineTo(0, GAME_CONFIG.height);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.translate(GAME_CONFIG.width, 0);
  ctx.scale(-1, 1);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(185, 0);
  ctx.lineTo(158, 88);
  ctx.lineTo(207, 154);
  ctx.lineTo(151, 229);
  ctx.lineTo(184, 306);
  ctx.lineTo(139, 391);
  ctx.lineTo(188, 470);
  ctx.lineTo(145, 556);
  ctx.lineTo(202, 639);
  ctx.lineTo(176, GAME_CONFIG.height);
  ctx.lineTo(0, GAME_CONFIG.height);
  ctx.closePath();
  const mirroredWallGradient = ctx.createLinearGradient(0, 0, 245, 0);
  mirroredWallGradient.addColorStop(0, levelTwo ? '#08091d' : '#090b19');
  mirroredWallGradient.addColorStop(0.58, levelTwo ? '#1d173b' : '#17152e');
  mirroredWallGradient.addColorStop(
    1,
    levelTwo ? 'rgba(33, 48, 104, 0.28)' : 'rgba(31, 30, 64, 0.2)'
  );
  ctx.fillStyle = mirroredWallGradient;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = levelTwo
    ? 'rgba(112, 179, 244, 0.23)'
    : 'rgba(116, 110, 190, 0.16)';
  ctx.beginPath();
  ctx.moveTo(185, 0);
  ctx.lineTo(158, 88);
  ctx.lineTo(207, 154);
  ctx.lineTo(151, 229);
  ctx.lineTo(184, 306);
  ctx.lineTo(139, 391);
  ctx.lineTo(188, 470);
  ctx.lineTo(145, 556);
  ctx.lineTo(202, 639);
  ctx.lineTo(176, GAME_CONFIG.height);
  ctx.stroke();
  ctx.translate(GAME_CONFIG.width, 0);
  ctx.scale(-1, 1);
  ctx.beginPath();
  ctx.moveTo(185, 0);
  ctx.lineTo(158, 88);
  ctx.lineTo(207, 154);
  ctx.lineTo(151, 229);
  ctx.lineTo(184, 306);
  ctx.lineTo(139, 391);
  ctx.lineTo(188, 470);
  ctx.lineTo(145, 556);
  ctx.lineTo(202, 639);
  ctx.lineTo(176, GAME_CONFIG.height);
  ctx.stroke();
  ctx.restore();

  const routeActive = isNavigationRouteActive();
  const routeAlpha = routeActive ? 0.88 : 0.24;
  ctx.save();
  ctx.globalAlpha = routeAlpha;
  traceNavigationRoute();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = routeActive
    ? 'rgba(50, 225, 255, 0.28)'
    : 'rgba(113, 144, 190, 0.14)';
  ctx.lineWidth = 104;
  ctx.shadowColor = routeActive ? '#27dfff' : '#718db8';
  ctx.shadowBlur = routeActive ? 42 : 16;
  ctx.stroke();

  const laneGradient = ctx.createLinearGradient(540, 690, 740, 200);
  laneGradient.addColorStop(0, routeActive ? 'rgba(28, 126, 198, 0.68)' : 'rgba(39, 57, 88, 0.24)');
  laneGradient.addColorStop(0.48, routeActive ? 'rgba(47, 216, 236, 0.58)' : 'rgba(55, 73, 107, 0.2)');
  laneGradient.addColorStop(1, routeActive ? 'rgba(105, 142, 255, 0.36)' : 'rgba(57, 67, 97, 0.18)');
  ctx.shadowBlur = 18;
  ctx.strokeStyle = laneGradient;
  ctx.lineWidth = 66;
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = routeActive
    ? 'rgba(178, 250, 255, 0.62)'
    : 'rgba(140, 159, 190, 0.2)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 16]);
  ctx.stroke();
  ctx.setLineDash([]);

  const waypoints = [
    { ...gameState.level.routeCurves[0].start, r: 7 },
    ...gameState.level.routeCurves.map((curve, index) => ({
      ...curve.end,
      r: index === gameState.level.routeCurves.length - 1 ? 9 : 8,
    })),
  ];
  for (let i = 0; i < waypoints.length; i += 1) {
    const point = waypoints[i];
    const pulse = 0.78 + 0.22 * Math.sin(gameState.time * 2 + i);
    ctx.beginPath();
    ctx.arc(point.x, point.y, point.r * pulse, 0, Math.PI * 2);
    ctx.fillStyle = routeActive ? 'rgba(166, 250, 255, 0.92)' : 'rgba(140, 159, 190, 0.46)';
    ctx.shadowColor = routeActive ? '#52eaff' : '#718db8';
    ctx.shadowBlur = routeActive ? 18 : 5;
    ctx.fill();
  }
  ctx.restore();

  drawCrystalCluster(37, 126, 132, 1.34, 0.66);
  drawCrystalCluster(20, 350, 106, 1.62, 0.54);
  drawCrystalCluster(42, 592, 152, 1.27, 0.67);
  drawCrystalCluster(1242, 140, 142, -1.3, 0.64);
  drawCrystalCluster(1260, 385, 115, -1.55, 0.56);
  drawCrystalCluster(1228, 615, 154, -1.82, 0.68);
  drawCrystalCluster(348, 19, 76, 3.02, 0.32);
  drawCrystalCluster(935, 704, 92, -0.12, 0.34);
  if (levelTwo) {
    drawCrystalCluster(258, 238, 104, 0.38, 0.55);
    drawCrystalCluster(1025, 255, 116, -0.52, 0.58);
    drawCrystalCluster(282, 650, 112, 1.08, 0.5);
    drawCrystalCluster(1004, 640, 122, -1.12, 0.52);
    drawCrystalCluster(642, 16, 106, 3.06, 0.42);
  }
}

/**
 * Draws a decorative crystal facet polygon (non-interactive background art).
 */
function drawCrystalCluster(x, y, size, rotation, alpha) {
  const crystalPulse = 0.88 + 0.12 * Math.sin(gameState.time * 1.7 + x * 0.018 + y * 0.013);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha * crystalPulse;
  ctx.shadowColor = 'rgba(94, 207, 255, 0.62)';
  ctx.shadowBlur = size * (0.12 + crystalPulse * 0.055);

  const shards = [
    { ox: 0, oy: 0, w: size * 0.42, h: size, tilt: 0, color: '#4289b6' },
    { ox: -size * 0.34, oy: size * 0.14, w: size * 0.32, h: size * 0.72, tilt: -0.34, color: '#453d82' },
    { ox: size * 0.34, oy: size * 0.18, w: size * 0.3, h: size * 0.65, tilt: 0.36, color: '#8065d0' },
  ];

  for (let i = 0; i < shards.length; i += 1) {
    const s = shards[i];
    ctx.save();
    ctx.translate(s.ox, s.oy);
    ctx.rotate(s.tilt);

    ctx.beginPath();
    ctx.moveTo(0, -s.h * 0.55);
    ctx.lineTo(s.w * 0.5, -s.h * 0.12);
    ctx.lineTo(s.w * 0.38, s.h * 0.45);
    ctx.lineTo(-s.w * 0.38, s.h * 0.45);
    ctx.lineTo(-s.w * 0.5, -s.h * 0.12);
    ctx.closePath();

    const facet = ctx.createLinearGradient(-s.w * 0.4, -s.h * 0.4, s.w * 0.45, s.h * 0.4);
    facet.addColorStop(0, '#a5f4ff');
    facet.addColorStop(0.22, s.color);
    facet.addColorStop(1, '#171b45');
    ctx.fillStyle = facet;
    ctx.fill();
    ctx.strokeStyle = 'rgba(177, 238, 255, 0.48)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -s.h * 0.55);
    ctx.lineTo(s.w * 0.5, -s.h * 0.12);
    ctx.lineTo(s.w * 0.08, s.h * 0.45);
    ctx.closePath();
    ctx.fillStyle = 'rgba(186, 249, 255, 0.2)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -s.h * 0.55);
    ctx.lineTo(s.w * 0.08, s.h * 0.45);
    ctx.strokeStyle = 'rgba(230, 255, 255, 0.54)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.restore();
  }

  ctx.shadowColor = '#a9f5ff';
  ctx.shadowBlur = size * 0.1;
  ctx.fillStyle = 'rgba(225, 255, 255, 0.78)';
  for (let sparkle = 0; sparkle < 3; sparkle += 1) {
    const angle = gameState.time * (0.22 + sparkle * 0.08) + sparkle * 2.1 + x * 0.01;
    const sparkleX = Math.cos(angle) * size * (0.16 + sparkle * 0.08);
    const sparkleY = Math.sin(angle) * size * 0.22 - size * 0.08;
    const sparkleAlpha = 0.35 + 0.55 * Math.abs(Math.sin(angle * 1.7));
    ctx.globalAlpha = alpha * crystalPulse * sparkleAlpha;
    ctx.beginPath();
    ctx.arc(sparkleX, sparkleY, 1.1 + sparkle * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draws a decorative brass sextant emblem centered behind the main title.
 */
function drawSextantEmblem(cx, cy, radius, time) {
  ctx.save();
  ctx.translate(cx, cy);

  // Soft radiant halo behind the brass rings
  const halo = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius * 1.15);
  halo.addColorStop(0, 'rgba(138, 102, 232, 0.18)');
  halo.addColorStop(0.6, 'rgba(219, 178, 98, 0.07)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 1.15, 0, Math.PI * 2);
  ctx.fill();

  // Outer graduated brass compass ring (slow ambient rotation)
  ctx.save();
  ctx.rotate(time * 0.045);
  ctx.strokeStyle = 'rgba(219, 178, 98, 0.26)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();

  // Degree tick marks around outer ring
  const tickCount = 72;
  for (let i = 0; i < tickCount; i += 1) {
    const angle = (i / tickCount) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const inner = radius - (isMajor ? 14 : 6);
    ctx.strokeStyle = isMajor
      ? 'rgba(232, 198, 122, 0.4)'
      : 'rgba(219, 178, 98, 0.18)';
    ctx.lineWidth = isMajor ? 1.8 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
    ctx.stroke();
  }
  ctx.restore();

  // Counter-rotating inner sextant arc and frame
  ctx.save();
  ctx.rotate(-time * 0.03);
  ctx.strokeStyle = 'rgba(182, 156, 255, 0.22)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.stroke();

  // Cardinal hairline cross
  ctx.strokeStyle = 'rgba(219, 178, 98, 0.15)';
  ctx.beginPath();
  ctx.moveTo(-radius * 1.12, 0);
  ctx.lineTo(radius * 1.12, 0);
  ctx.moveTo(0, -radius * 1.12);
  ctx.lineTo(0, radius * 1.12);
  ctx.stroke();

  // Stylized sextant wedge arc
  ctx.strokeStyle = 'rgba(232, 198, 122, 0.34)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.62, Math.PI * 0.25, Math.PI * 0.75);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.cos(Math.PI * 0.25) * radius * 0.62, Math.sin(Math.PI * 0.25) * radius * 0.62);
  ctx.moveTo(0, 0);
  ctx.lineTo(Math.cos(Math.PI * 0.75) * radius * 0.62, Math.sin(Math.PI * 0.75) * radius * 0.62);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

/**
 * Renders drifting ambient motes in virtual space.
 */
function renderAmbientMotes() {
  for (let i = 0; i < ambientMotes.length; i += 1) {
    const mote = ambientMotes[i];
    const pulse = 0.75 + 0.25 * Math.sin(gameState.time * 2.2 + mote.driftPhase);
    ctx.beginPath();
    ctx.arc(mote.x, mote.y, mote.radius, 0, Math.PI * 2);
    ctx.fillStyle =
      mote.hue === 'brass'
        ? `rgba(240, 204, 128, ${mote.alpha * pulse})`
        : mote.hue === 'cyan'
          ? `rgba(119, 231, 255, ${mote.alpha * pulse})`
          : `rgba(184, 152, 255, ${mote.alpha * pulse})`;
    ctx.fill();
  }
}

/**
 * Draws a subtle border frame inside the 1280 x 720 virtual stage so
 * the single-screen layout reads clearly on ultra-wide or tall viewports.
 */
function renderStageFrame() {
  const pad = 22;
  const w = GAME_CONFIG.width - pad * 2;
  const h = GAME_CONFIG.height - pad * 2;

  ctx.save();
  ctx.strokeStyle = 'rgba(109, 174, 224, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pad, pad, w, h);

  // Subtle corner brass accents
  const corner = 24;
  ctx.strokeStyle = 'rgba(129, 220, 255, 0.46)';
  ctx.lineWidth = 2.5;
  const corners = [
    [pad, pad, 1, 1],
    [pad + w, pad, -1, 1],
    [pad, pad + h, 1, -1],
    [pad + w, pad + h, -1, -1],
  ];

  for (let i = 0; i < corners.length; i += 1) {
    const [x, y, dx, dy] = corners[i];
    ctx.beginPath();
    ctx.moveTo(x, y + corner * dy);
    ctx.lineTo(x, y);
    ctx.lineTo(x + corner * dx, y);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draws a styled brass-and-obsidian button with hover and press feedback.
 */
function drawCanvasButton(btn, isPrimary) {
  const isHovered = pointer.hoveredButtonId === btn.id;
  const isPressed = isHovered && pointer.isDown;
  const isMirrorRotationButton =
    btn.id === 'rotateMirrorLeft' || btn.id === 'rotateMirrorRight';
  const isDisabled = isMirrorRotationButton && isEmpSwitchLocked(btn.mirrorId);
  const offsetY = isPressed ? 2 : 0;
  const x = btn.x;
  const y = btn.y + offsetY;
  const { width, height } = btn;
  const r = 10;
  const animation = buttonAnimations.get(btn.id) || { hover: 0, click: 0 };
  const hoverStrength = Math.max(animation.hover, isHovered ? 0.2 : 0);
  const scale = 1 + hoverStrength * 0.035 + animation.click * 0.025 - (isPressed ? 0.055 : 0);

  ctx.save();
  ctx.translate(x + width / 2, y + height / 2);
  ctx.scale(scale, scale);
  ctx.translate(-(x + width / 2), -(y + height / 2));
  if (isDisabled) {
    ctx.globalAlpha = 0.62;
  }

  if (hoverStrength > 0.01) {
    ctx.shadowColor = isPrimary ? 'rgba(232, 198, 122, 0.58)' : 'rgba(91, 220, 255, 0.48)';
    ctx.shadowBlur = (isPrimary ? 22 : 14) * hoverStrength;
  }

  // Rounded rectangle path
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();

  const fillGrad = ctx.createLinearGradient(x, y, x, y + height);
  if (isDisabled) {
    fillGrad.addColorStop(0, 'rgba(42, 61, 79, 0.82)');
    fillGrad.addColorStop(1, 'rgba(23, 34, 51, 0.92)');
  } else if (isPrimary) {
    if (isHovered) {
      fillGrad.addColorStop(0, '#f3d48c');
      fillGrad.addColorStop(1, '#c89643');
    } else {
      fillGrad.addColorStop(0, '#e2bd70');
      fillGrad.addColorStop(1, '#ad7d35');
    }
  } else if (isHovered) {
    fillGrad.addColorStop(0, 'rgba(92, 70, 156, 0.85)');
    fillGrad.addColorStop(1, 'rgba(54, 42, 96, 0.92)');
  } else {
    fillGrad.addColorStop(0, 'rgba(42, 36, 70, 0.8)');
    fillGrad.addColorStop(1, 'rgba(24, 21, 44, 0.9)');
  }

  ctx.fillStyle = fillGrad;
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = isDisabled
    ? 'rgba(135, 218, 240, 0.52)'
    : isPrimary
      ? (isHovered ? '#fff2c8' : 'rgba(255, 232, 172, 0.72)')
      : (isHovered ? 'rgba(232, 198, 122, 0.78)' : 'rgba(219, 178, 98, 0.35)');
  ctx.lineWidth = isPrimary ? 2.2 : 1.8;
  ctx.stroke();

  // Button label
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isDisabled ? '#a9bdca' : isPrimary ? '#18121f' : '#eef0f8';
  ctx.font = isPrimary
    ? '700 22px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    : '600 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(btn.label, x + width / 2, y + height / 2 + 1);

  ctx.restore();
}

/**
 * Draws the player vessel with a luminous hull and a clearly sized hit radius.
 */
function drawPlayerShip() {
  const player = gameState.player;
  if (!player.active) {
    return;
  }

  const speed = Math.hypot(player.velocityX, player.velocityY);
  const pulse = 0.82 + 0.18 * Math.sin(gameState.time * 6);
  const exhaustLength = 14 + Math.min(9, speed * 0.045) + pulse * 3;
  const collisionFlash = player.collisionTime > 0;

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle + Math.PI / 2);
  if (collisionFlash) {
    ctx.globalAlpha = 0.45 + 0.55 * Math.abs(Math.sin(gameState.time * 30));
  }

  const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
  aura.addColorStop(0, collisionFlash ? 'rgba(255, 91, 119, 0.42)' : 'rgba(91, 233, 255, 0.24)');
  aura.addColorStop(1, collisionFlash ? 'rgba(255, 91, 119, 0)' : 'rgba(91, 233, 255, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();

  if (collisionFlash) {
    const progress = 1 - player.collisionTime / 0.48;
    ctx.strokeStyle = 'rgba(255, 106, 129, 0.9)';
    ctx.shadowColor = '#ff536d';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, player.collisionRadius + 8 + progress * 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  ctx.beginPath();
  ctx.arc(0, 0, player.collisionRadius, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(142, 238, 255, 0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-4, 8);
  ctx.quadraticCurveTo(0, exhaustLength, 4, 8);
  ctx.closePath();
  const exhaust = ctx.createLinearGradient(0, 8, 0, exhaustLength);
  exhaust.addColorStop(0, 'rgba(123, 238, 255, 0.82)');
  exhaust.addColorStop(1, 'rgba(109, 115, 255, 0)');
  ctx.fillStyle = exhaust;
  ctx.shadowColor = '#55eaff';
  ctx.shadowBlur = 14;
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.moveTo(0, -19);
  ctx.lineTo(7, -9);
  ctx.lineTo(10, 4);
  ctx.lineTo(14, 10);
  ctx.lineTo(5, 8);
  ctx.lineTo(0, 13);
  ctx.lineTo(-5, 8);
  ctx.lineTo(-14, 10);
  ctx.lineTo(-10, 4);
  ctx.lineTo(-7, -9);
  ctx.closePath();
  const hull = ctx.createLinearGradient(-12, -8, 12, 8);
  hull.addColorStop(0, collisionFlash ? '#ffd0d8' : '#b8f8ff');
  hull.addColorStop(0.45, collisionFlash ? '#fff0f2' : '#e9f5ff');
  hull.addColorStop(1, collisionFlash ? '#ed7188' : '#7c82d8');
  ctx.fillStyle = hull;
  ctx.shadowColor = '#60eaff';
  ctx.shadowBlur = 16;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#f4ffff';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-7, -7);
  ctx.lineTo(-10, 4);
  ctx.lineTo(-3, 6);
  ctx.closePath();
  ctx.fillStyle = 'rgba(105, 222, 255, 0.85)';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(7, -7);
  ctx.lineTo(10, 4);
  ctx.lineTo(3, 6);
  ctx.closePath();
  ctx.fillStyle = 'rgba(176, 146, 255, 0.8)';
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, -4, 3.6, 6, 0, 0, Math.PI * 2);
  const canopy = ctx.createLinearGradient(-3, -10, 3, 2);
  canopy.addColorStop(0, '#f2ffff');
  canopy.addColorStop(0.45, '#73edff');
  canopy.addColorStop(1, '#388bc7');
  ctx.fillStyle = canopy;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws a quartz horizon mirror and its angle/alignment readouts.
 */
function drawBeamPath(beamPath) {
  for (let i = 0; i < beamPath.segments.length; i += 1) {
    const segment = beamPath.segments[i];
    const color = segment.status === 'miss'
      ? '#ff536d'
      : segment.status === 'hit'
        ? '#65ffd6'
        : '#69eaff';
    const alpha = segment.status === 'miss' ? 0.62 : 0.92;
    const dx = segment.end.x - segment.start.x;
    const dy = segment.end.y - segment.start.y;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.moveTo(segment.start.x, segment.start.y);
    ctx.lineTo(segment.end.x, segment.end.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = 13;
    ctx.shadowColor = color;
    ctx.shadowBlur = segment.status === 'miss' ? 9 : 22;
    ctx.stroke();

    ctx.globalAlpha = segment.status === 'miss' ? 0.38 : 0.92;
    ctx.beginPath();
    ctx.moveTo(segment.start.x, segment.start.y);
    ctx.lineTo(segment.end.x, segment.end.y);
    ctx.strokeStyle = '#eaffff';
    ctx.lineWidth = 2.5;
    ctx.shadowBlur = 8;
    ctx.stroke();

    ctx.globalAlpha = segment.status === 'miss' ? 0.4 : 0.78;
    ctx.beginPath();
    ctx.setLineDash([12, 22]);
    ctx.lineDashOffset = -gameState.time * 95;
    ctx.moveTo(segment.start.x, segment.start.y);
    ctx.lineTo(segment.end.x, segment.end.y);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.setLineDash([]);

    if (segment.status !== 'miss') {
      for (let particle = 0; particle < 3; particle += 1) {
        const progress = (gameState.time * 0.32 + particle / 3 + i * 0.19) % 1;
        const x = segment.start.x + dx * progress;
        const y = segment.start.y + dy * progress;
        ctx.globalAlpha = 0.45 + 0.45 * Math.sin(gameState.time * 8 + particle);
        ctx.beginPath();
        ctx.arc(x, y, particle === 0 ? 4 : 2.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f4ffff';
        ctx.shadowColor = color;
        ctx.shadowBlur = 16;
        ctx.fill();
      }
    }
    ctx.restore();
  }

  const source = gameState.level.lightSource;
  const receiver = gameState.level.receiver;
  if (!source || !receiver) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = 0.72 + 0.18 * Math.sin(gameState.time * 5);
  ctx.shadowColor = '#69eaff';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#d5fbff';
  ctx.beginPath();
  ctx.arc(source.x, source.y, 7, 0, Math.PI * 2);
  ctx.fill();

  const receiverColor = beamPath.reachedReceiver ? '#65ffd6' : '#ff536d';
  ctx.globalAlpha = beamPath.reachedReceiver ? 1 : 0.62;
  ctx.strokeStyle = receiverColor;
  ctx.shadowColor = receiverColor;
  ctx.shadowBlur = beamPath.reachedReceiver ? 22 : 8;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(receiver.x, receiver.y, 17, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function drawQuartzMirror(mirror, beamPath) {
  const beamReachedMirror = beamPath.reachedMirrors.includes(mirror.id);
  const aligned = isMirrorAligned(mirror) && beamReachedMirror;
  const selected = mirror.id === gameState.level.selectedMirrorId;
  const pulse = 0.82 + 0.18 * Math.sin(gameState.time * 4 + mirror.x);
  const angle = (mirror.rotation * Math.PI) / 180;
  const targetAngle = (mirror.target * Math.PI) / 180;

  ctx.save();
  ctx.translate(mirror.x, mirror.y);

  const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 100);
  glow.addColorStop(0, aligned ? 'rgba(105, 255, 219, 0.24)' : 'rgba(82, 206, 255, 0.2)');
  glow.addColorStop(1, 'rgba(63, 117, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 100, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = aligned ? 'rgba(115, 255, 218, 0.75)' : 'rgba(117, 213, 255, 0.48)';
  ctx.lineWidth = selected ? 2.5 : 1.5;
  if (selected) {
    ctx.shadowColor = aligned ? '#71ffdb' : '#59dfff';
    ctx.shadowBlur = 20;
  }
  ctx.beginPath();
  ctx.arc(0, 0, 68, 0, Math.PI * 2);
  ctx.stroke();
  ctx.shadowBlur = 0;

  // Target bearing notch on the fixed horizon ring.
  ctx.save();
  ctx.rotate(targetAngle);
  ctx.strokeStyle = '#ffe7a3';
  ctx.shadowColor = '#ffd77b';
  ctx.shadowBlur = 12;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, -76);
  ctx.lineTo(0, -62);
  ctx.stroke();
  ctx.restore();

  // Faceted quartz spires anchor the rotating mirror in the node.
  ctx.shadowColor = aligned ? '#71ffdb' : '#59dfff';
  ctx.shadowBlur = 18 * pulse;
  const crystalGradient = ctx.createLinearGradient(-26, -42, 28, 45);
  crystalGradient.addColorStop(0, '#e5ffff');
  crystalGradient.addColorStop(0.24, '#76eaff');
  crystalGradient.addColorStop(0.62, '#627bdf');
  crystalGradient.addColorStop(1, '#292b69');
  ctx.fillStyle = crystalGradient;
  ctx.strokeStyle = 'rgba(218, 255, 255, 0.88)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-38, 24);
  ctx.lineTo(-28, -28);
  ctx.lineTo(-15, -47);
  ctx.lineTo(-4, -20);
  ctx.lineTo(-7, 27);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(9, 28);
  ctx.lineTo(13, -22);
  ctx.lineTo(28, -42);
  ctx.lineTo(39, -5);
  ctx.lineTo(31, 29);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // The quartz mirror plate and its bearing line rotate together.
  ctx.save();
  ctx.rotate(angle);
  ctx.shadowColor = aligned ? '#75ffdc' : '#70efff';
  ctx.shadowBlur = 20 * pulse;
  ctx.fillStyle = aligned ? 'rgba(125, 255, 220, 0.9)' : 'rgba(170, 248, 255, 0.88)';
  ctx.strokeStyle = '#f3ffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -48);
  ctx.lineTo(13, -11);
  ctx.lineTo(0, 48);
  ctx.lineTo(-13, -11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -40);
  ctx.lineTo(0, 39);
  ctx.stroke();
  ctx.restore();

  // Hexagonal mounting pedestal.
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(15, 22, 48, 0.94)';
  ctx.strokeStyle = aligned ? 'rgba(117, 255, 219, 0.9)' : 'rgba(141, 203, 255, 0.64)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-43, 50);
  ctx.lineTo(-33, 39);
  ctx.lineTo(33, 39);
  ctx.lineTo(43, 50);
  ctx.lineTo(33, 61);
  ctx.lineTo(-33, 61);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  const lockTimeRemaining = getEmpSwitchLockTime(mirror.id);
  if (lockTimeRemaining > 0) {
    const lockPulse = 0.65 + 0.35 * Math.sin(gameState.time * 12);
    ctx.save();
    ctx.globalAlpha = lockPulse;
    ctx.strokeStyle = '#ff88b4';
    ctx.shadowColor = '#ff4f9a';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 5]);
    ctx.lineDashOffset = -gameState.time * 36;
    ctx.beginPath();
    ctx.arc(0, 0, 76, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(20, 18, 42, 0.94)';
    ctx.fillRect(-66, -124, 132, 20);
    ctx.strokeStyle = 'rgba(255, 136, 180, 0.9)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-66, -124, 132, 20);
    ctx.fillStyle = '#ffd3e3';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`EMP LOCK · ${lockTimeRemaining.toFixed(1)}s`, 0, -114);
    ctx.restore();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = selected ? '#f7f4e9' : 'rgba(221, 229, 255, 0.86)';
  ctx.font = '600 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(mirror.label, 0, -94);

  ctx.font = '500 12px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = 'rgba(220, 229, 250, 0.78)';
  ctx.fillText(
    `${selected ? 'SELECTED  ·  ' : ''}${Math.round(mirror.rotation)}°  /  TARGET ${mirror.target}°`,
    0,
    82
  );

  if (aligned) {
    ctx.fillStyle = '#91ffe0';
    ctx.shadowColor = '#6bffdd';
    ctx.shadowBlur = 14;
    ctx.font = '700 12px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('✓ ALIGNED', 0, 104);
  }
  ctx.restore();
}

function renderSextantArray(beamPath) {
  const currentBeamPath = beamPath || calculateBeamPath();
  drawBeamPath(currentBeamPath);
  for (let i = 0; i < gameState.level.mirrors.length; i += 1) {
    drawQuartzMirror(gameState.level.mirrors[i], currentBeamPath);
  }
  if (gameState.status === GAME_STATUS.PLAYING) {
    const controls = getMirrorRotationButtons();
    for (let i = 0; i < controls.length; i += 1) {
      drawCanvasButton(controls[i], false);
    }
  }
}

function drawDestinationMarker() {
  const active = isNavigationRouteActive();
  const color = active ? '#70f5ff' : '#7d91b8';
  const pulse = 0.82 + 0.18 * Math.sin(gameState.time * 3.5);

  ctx.save();
  ctx.translate(gameState.level.destination.x, gameState.level.destination.y);
  ctx.globalAlpha = active ? 0.95 : 0.58;
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = active ? 20 : 6;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, 18 * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(8, 0);
  ctx.lineTo(0, 10);
  ctx.lineTo(-8, 0);
  ctx.closePath();
  ctx.fillStyle = active ? 'rgba(112, 245, 255, 0.78)' : 'rgba(125, 145, 184, 0.45)';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = active ? '#c9ffff' : '#a5b2cc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('DESTINATION', 0, 30);
  ctx.restore();
}

function renderMovingShoals() {
  for (let i = 0; i < gameState.level.shoals.length; i += 1) {
    const shoal = gameState.level.shoals[i];
    const rotation = gameState.level.shoalTime * (0.12 + i * 0.035) + i * 0.8;

    ctx.save();
    ctx.globalAlpha = 0.66 + 0.12 * Math.sin(gameState.level.shoalTime * 2 + i);
    ctx.beginPath();
    ctx.arc(shoal.x, shoal.y, shoal.collisionRadius + 8, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 180, 137, 0.54)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.shadowColor = '#ff9a78';
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    drawShoalObstacle(shoal.x, shoal.y, rotation);
  }
}

function renderCrystalShards() {
  const shards = gameState.level.crystalShards;
  const player = gameState.player;
  for (let i = 0; i < shards.length; i += 1) {
    const shard = shards[i];
    const pulse = 0.72 + 0.28 * Math.sin(gameState.time * 4.2 + i * 2.1);
    const distanceToPlayer = Math.hypot(player.x - shard.x, player.y - shard.y);
    const warningRange = player.collisionRadius + shard.collisionRadius + 78;
    const warning = player.active && distanceToPlayer < warningRange;
    const warningStrength = warning
      ? 1 - distanceToPlayer / warningRange
      : 0;
    const rotation = Math.sin(gameState.time * 0.8 + i * 1.7) * 0.18;

    ctx.save();
    ctx.translate(shard.x, shard.y);
    ctx.rotate(rotation);

    const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 43 + pulse * 8);
    aura.addColorStop(0, `rgba(116, 235, 255, ${0.22 + pulse * 0.12})`);
    aura.addColorStop(0.48, `rgba(153, 100, 255, ${0.13 + pulse * 0.08})`);
    aura.addColorStop(1, 'rgba(130, 92, 255, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, 51 + pulse * 8, 0, Math.PI * 2);
    ctx.fill();

    if (warning) {
      const warningAlpha = 0.25 + warningStrength * (0.48 + pulse * 0.2);
      ctx.strokeStyle = `rgba(255, 112, 183, ${warningAlpha})`;
      ctx.lineWidth = 2 + warningStrength * 2;
      ctx.shadowColor = '#ff63c7';
      ctx.shadowBlur = 14 + warningStrength * 17;
      ctx.beginPath();
      ctx.arc(0, 0, 28 + pulse * 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.shadowColor = '#77edff';
    ctx.shadowBlur = 18 + pulse * 14 + warningStrength * 10;
    ctx.beginPath();
    ctx.moveTo(0, -27);
    ctx.lineTo(14, -7);
    ctx.lineTo(10, 21);
    ctx.lineTo(0, 27);
    ctx.lineTo(-10, 21);
    ctx.lineTo(-14, -7);
    ctx.closePath();
    const crystal = ctx.createLinearGradient(-14, -20, 14, 20);
    crystal.addColorStop(0, '#e2ffff');
    crystal.addColorStop(0.22, '#78efff');
    crystal.addColorStop(0.58, '#a783ff');
    crystal.addColorStop(1, '#412b9a');
    ctx.fillStyle = crystal;
    ctx.fill();
    ctx.strokeStyle = 'rgba(224, 255, 255, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.fillStyle = `rgba(239, 255, 255, ${0.48 + pulse * 0.32})`;
    ctx.beginPath();
    ctx.moveTo(0, -22);
    ctx.lineTo(8, -6);
    ctx.lineTo(0, 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(215, 188, 255, 0.78)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 3);
    ctx.lineTo(0, 23);
    ctx.moveTo(-9, -4);
    ctx.lineTo(0, 3);
    ctx.lineTo(9, -4);
    ctx.stroke();
    ctx.shadowColor = '#ddffff';
    ctx.shadowBlur = 8;
    for (let sparkle = 0; sparkle < 3; sparkle += 1) {
      const sparkleAngle = gameState.time * (0.9 + sparkle * 0.2) + i * 1.8 + sparkle * 2.1;
      ctx.globalAlpha = 0.38 + 0.5 * Math.abs(Math.sin(sparkleAngle * 1.4));
      ctx.fillStyle = sparkle === 1 ? '#e8dcff' : '#d9ffff';
      ctx.beginPath();
      ctx.arc(
        Math.cos(sparkleAngle) * 20,
        Math.sin(sparkleAngle) * 19,
        1.1 + sparkle * 0.35,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();
  }
}

function renderEmpPulseEffects() {
  const emp = getEmpPulseState();
  if (emp.phase === 'inactive') {
    return;
  }

  ctx.save();
  if (emp.phase === 'warning') {
    const pulse = 0.5 + 0.5 * Math.sin(gameState.time * 9);
    ctx.globalAlpha = 0.35 + pulse * 0.4;
    ctx.strokeStyle = '#82eaff';
    ctx.shadowColor = '#54cfff';
    ctx.shadowBlur = 12 + pulse * 12;
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -gameState.time * 34;
    ctx.strokeRect(28, 28, GAME_CONFIG.width - 56, GAME_CONFIG.height - 56);
    ctx.setLineDash([]);
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#c5f7ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(`EMP PULSE IN ${emp.timeRemaining.toFixed(1)}s`, GAME_CONFIG.width / 2, 224);
  } else if (emp.phase === 'active') {
    const progress = Math.min(1, emp.elapsed / EMP_ACTIVE_DURATION);
    const radius = Math.hypot(GAME_CONFIG.width / 2, GAME_CONFIG.height / 2) * 1.18 * progress;
    const fade = 1 - progress * 0.72;
    ctx.globalAlpha = fade;
    ctx.shadowColor = '#72eaff';
    ctx.shadowBlur = 24;
    ctx.strokeStyle = '#a9f6ff';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(GAME_CONFIG.width / 2, GAME_CONFIG.height / 2, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(142, 112, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(GAME_CONFIG.width / 2, GAME_CONFIG.height / 2, radius + 7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#ddffff';
    ctx.shadowColor = '#8aeaff';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 2;
    for (let bolt = 0; bolt < 12; bolt += 1) {
      const angle = (bolt / 12) * Math.PI * 2 + emp.elapsed * 0.7;
      ctx.beginPath();
      for (let step = 0; step < 5; step += 1) {
        const distance = radius + step * 7;
        const jitter = step === 0
          ? 0
          : Math.sin(gameState.time * 36 + bolt * 8 + step * 5) * 0.045;
        const pointAngle = angle + jitter;
        const x = GAME_CONFIG.width / 2 + Math.cos(pointAngle) * distance;
        const y = GAME_CONFIG.height / 2 + Math.sin(pointAngle) * distance;
        if (step === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawShoalObstacle(x, y, rotation) {
  const rocks = [
    { x: -15, y: 2, radius: 16 },
    { x: 1, y: -8, radius: 19 },
    { x: 17, y: 3, radius: 14 },
    { x: 0, y: 13, radius: 13 },
  ];

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.shadowColor = 'rgba(255, 156, 121, 0.52)';
  ctx.shadowBlur = 14;

  for (let i = 0; i < rocks.length; i += 1) {
    const rock = rocks[i];
    ctx.save();
    ctx.translate(rock.x, rock.y);
    const gradient = ctx.createLinearGradient(
      -rock.radius,
      -rock.radius,
      rock.radius,
      rock.radius
    );
    gradient.addColorStop(0, '#b9a9a3');
    gradient.addColorStop(0.45, '#777482');
    gradient.addColorStop(1, '#393d51');
    ctx.fillStyle = gradient;
    ctx.strokeStyle = 'rgba(225, 197, 183, 0.78)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let point = 0; point < 9; point += 1) {
      const angle = (point / 9) * Math.PI * 2;
      const unevenRadius = rock.radius * (0.82 + 0.15 * Math.sin(point * 3 + i));
      const pointX = Math.cos(angle) * unevenRadius;
      const pointY = Math.sin(angle) * unevenRadius * 0.82;
      if (point === 0) {
        ctx.moveTo(pointX, pointY);
      } else {
        ctx.lineTo(pointX, pointY);
      }
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(232, 211, 202, 0.38)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-rock.radius * 0.38, -rock.radius * 0.2);
    ctx.lineTo(rock.radius * 0.12, -rock.radius * 0.48);
    ctx.lineTo(rock.radius * 0.46, -rock.radius * 0.12);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws lightweight navigation controls without obscuring the cavern.
 */
function renderNavigationHud() {
  const beamPath = calculateBeamPath();
  const alignedCount = gameState.level.mirrors.filter(
    (mirror) => isMirrorAligned(mirror) && beamPath.reachedMirrors.includes(mirror.id)
  ).length;
  const selectedMirror = gameState.level.mirrors.find(
    (mirror) => mirror.id === gameState.level.selectedMirrorId
  );
  const routeOpen = isNavigationRouteActive();
  const destinationStatus = gameState.status === GAME_STATUS.LEVEL_COMPLETE
    ? 'REACHED'
    : routeOpen
      ? `${Math.round((1 - gameState.player.routeDistance / gameState.level.route.length) * 100)}% REMAINING`
      : 'LOCKED';

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10, 15, 33, 0.9)';
  ctx.fillRect(32, 28, 500, 174);
  ctx.strokeStyle = 'rgba(135, 205, 237, 0.58)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(32, 28, 500, 174);
  ctx.strokeStyle = 'rgba(221, 178, 102, 0.36)';
  ctx.strokeRect(38, 34, 488, 162);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#a8f3ff';
  ctx.font = '700 15px Georgia, "Times New Roman", serif';
  ctx.fillText(`${gameState.level.name.toUpperCase()}  ·  LEVEL ${gameState.level.index}`, 50, 51);
  ctx.textAlign = 'right';
  ctx.fillStyle = gameState.player.health <= 1 ? '#ff8497' : '#b9ffe9';
  ctx.font = '600 12px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`HULL ${gameState.player.health}/${gameState.player.maxHealth}`, 514, 51);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#dce8f6';
  ctx.font = '600 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('SEXTANT ALIGNMENT', 50, 75);
  ctx.textAlign = 'right';
  ctx.fillStyle = alignedCount === gameState.level.mirrors.length ? '#9bffe5' : '#e2c88d';
  ctx.fillText(`${alignedCount} / ${gameState.level.mirrors.length} MIRRORS`, 514, 75);

  const progressWidth = 464;
  ctx.fillStyle = 'rgba(118, 140, 174, 0.24)';
  ctx.fillRect(50, 85, progressWidth, 7);
  if (gameState.level.mirrors.length > 0) {
    const progress = alignedCount / gameState.level.mirrors.length;
    const progressGradient = ctx.createLinearGradient(50, 0, 50 + progressWidth, 0);
    progressGradient.addColorStop(0, '#42c9e8');
    progressGradient.addColorStop(1, '#8affd4');
    ctx.fillStyle = progressGradient;
    ctx.fillRect(50, 85, progressWidth * progress, 7);
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = '#e4d9bd';
  ctx.fillText(
    selectedMirror
      ? `SELECTED MIRROR  ·  ${selectedMirror.label}  ·  ${Math.round(selectedMirror.rotation)}°  →  TARGET ${selectedMirror.target}°`
      : 'SELECTED MIRROR  ·  NONE',
    50,
    111
  );

  ctx.fillStyle = routeOpen ? '#9bffe5' : '#b1bdd1';
  ctx.fillText(`SAFE SEA LANE  ·  ${routeOpen ? 'OPEN' : 'LOCKED'}`, 50, 136);
  ctx.textAlign = 'right';
  ctx.fillStyle = destinationStatus === 'LOCKED' ? '#a5afc4' : '#9defff';
  ctx.fillText(
    `DESTINATION  ·  ${destinationStatus}`,
    514,
    136
  );

  if (gameState.level.index === 2) {
    const emp = getEmpPulseState();
    const lockedMirror = gameState.level.mirrors.find(
      (mirror) => mirror.id === gameState.level.empLockedMirrorId
    );
    const hasLockedMirror = gameState.level.empLockTimeRemaining > 0 && lockedMirror;
    ctx.textAlign = 'left';
    ctx.fillStyle = hasLockedMirror
      ? '#ff9cb3'
      : emp.phase === 'warning'
        ? '#ffd27f'
        : '#91eaff';
    ctx.fillText('RESONANT EMP', 50, 156);
    ctx.textAlign = 'right';
    ctx.fillText(
      hasLockedMirror
        ? `LOCKED: ${lockedMirror.label}  ·  ${gameState.level.empLockTimeRemaining.toFixed(1)}s`
        : `${emp.phase === 'warning' ? 'WARNING  ·  ' : ''}PULSE IN  ·  ${emp.timeRemaining.toFixed(1)}s`,
      514,
      156
    );
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(222, 231, 246, 0.78)';
  ctx.font = '400 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    'CLICK MIRROR  ·  A / D OR ← / → ROTATE  ·  W / ↑ SAIL  ·  S / ↓ REVERSE  ·  CLICK LANE',
    50,
    176
  );
  ctx.restore();

  renderSextantArray(beamPath);
  drawDestinationMarker();
  const buttons = getActiveButtons();
  for (let i = 0; i < buttons.length; i += 1) {
    if (
      buttons[i].id !== 'rotateMirrorLeft' &&
      buttons[i].id !== 'rotateMirrorRight' &&
      buttons[i].id !== 'toggleMute'
    ) {
      drawCanvasButton(buttons[i], false);
    }
  }
}

/* --------------------------------------------------------------------------
   State Screen Renderers
   -------------------------------------------------------------------------- */

/**
 * Renders the main MENU screen: centered title, description, and Play button.
 */
function renderMenuScreen() {
  const cx = GAME_CONFIG.width / 2;
  const cy = GAME_CONFIG.height / 2;

  // The cave and sea lane sit beneath the title treatment.
  drawSextantEmblem(cx, cy - 16, 250, gameState.time);

  // Small project code eyebrow
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = 'rgba(232, 198, 122, 0.82)';
  ctx.font = '600 15px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('G 0 6 8 0', cx, 216);

  // Main centered game title
  ctx.shadowColor = 'rgba(130, 96, 224, 0.45)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#f5f1e6';
  ctx.font = '700 72px Georgia, "Times New Roman", serif';
  ctx.fillText('GEODE SEXTANT', cx, 290);
  ctx.shadowBlur = 0;

  // Delicate brass divider line under title
  const dividerGrad = ctx.createLinearGradient(cx - 210, 0, cx + 210, 0);
  dividerGrad.addColorStop(0, 'rgba(219, 178, 98, 0)');
  dividerGrad.addColorStop(0.5, 'rgba(232, 198, 122, 0.78)');
  dividerGrad.addColorStop(1, 'rgba(219, 178, 98, 0)');
  ctx.strokeStyle = dividerGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 210, 336);
  ctx.lineTo(cx + 210, 336);
  ctx.stroke();

  // Short game description
  ctx.fillStyle = '#c8c4dc';
  ctx.font = '400 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    'Chart subterranean crystal caverns and align ancient brass bearings',
    cx,
    376
  );
  ctx.fillText(
    'to reveal hidden constellations beneath the stone.',
    cx,
    406
  );

  ctx.restore();

  // Primary Play button
  drawCanvasButton(BUTTONS.play, true);

  // Quiet bottom hint
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(182, 178, 210, 0.56)';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Click PLAY or press Enter to continue', cx, 560);
  ctx.restore();
}

/**
 * Renders a shared status overlay for states without dedicated screens.
 */
function renderLevelCompleteScreen() {
  const cx = GAME_CONFIG.width / 2;
  const cy = GAME_CONFIG.height / 2;
  const nextLevel = getNextLevelDefinition();

  drawSextantEmblem(cx, cy - 16, 230, gameState.time);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(232, 198, 122, 0.82)';
  ctx.font = '600 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`SECTOR ${gameState.level.index}  ·  DESTINATION REACHED`, cx, 248);
  ctx.fillStyle = '#f5f1e6';
  ctx.font = '700 54px Georgia, "Times New Roman", serif';
  ctx.fillText(`LEVEL ${gameState.level.index} COMPLETE`, cx, 314);
  ctx.fillStyle = '#c8c4dc';
  ctx.font = '400 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    gameState.level.index === 1
      ? 'Both quartz facets aligned and the safe lane led you to the destination.'
      : 'The Echo Cavern is charted. Your sextant is ready for another expedition.',
    cx,
    374
  );
  ctx.fillStyle = 'rgba(182, 178, 210, 0.62)';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Your next expedition is ready when you are.', cx, 620);
  ctx.restore();

  if (nextLevel) {
    drawCanvasButton(BUTTONS.continueToLevel2, true);
  }
  drawCanvasButton(BUTTONS.retryLevel, false);
  drawCanvasButton(BUTTONS.mainMenu, false);
}

function renderVictoryScreen() {
  const cx = GAME_CONFIG.width / 2;
  const cy = GAME_CONFIG.height / 2;

  drawSextantEmblem(cx, cy - 16, 230, gameState.time);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = 'rgba(125, 255, 220, 0.84)';
  ctx.font = '600 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('ECHO CAVERN · FINAL DESTINATION REACHED', cx, 248);

  ctx.shadowColor = 'rgba(105, 255, 219, 0.54)';
  ctx.shadowBlur = 24;
  ctx.fillStyle = '#f2fff9';
  ctx.font = '700 64px Georgia, "Times New Roman", serif';
  ctx.fillText('VICTORY', cx, 320);
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#c8e8dc';
  ctx.font = '400 18px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    'You aligned the sextant, crossed the safe lane, and reached the final beacon.',
    cx,
    382
  );

  ctx.fillStyle = 'rgba(182, 218, 204, 0.68)';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('The Echo Cavern is charted.', cx, 420);

  ctx.restore();

  drawCanvasButton(BUTTONS.replay, true);
  drawCanvasButton(BUTTONS.mainMenu, false);
}

function renderGameOverScreen() {
  const cx = GAME_CONFIG.width / 2;
  const cy = GAME_CONFIG.height / 2;

  drawSextantEmblem(cx, cy - 16, 230, gameState.time);

  ctx.save();
  const lossGlow = ctx.createRadialGradient(cx, cy - 60, 12, cx, cy - 60, 480);
  lossGlow.addColorStop(0, 'rgba(150, 35, 67, 0.28)');
  lossGlow.addColorStop(0.58, 'rgba(87, 24, 53, 0.15)');
  lossGlow.addColorStop(1, 'rgba(18, 10, 25, 0)');
  ctx.fillStyle = lossGlow;
  ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);

  ctx.strokeStyle = 'rgba(255, 111, 133, 0.58)';
  ctx.shadowColor = '#ff536d';
  ctx.shadowBlur = 20;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy - 16, 176 + Math.sin(gameState.time * 2.5) * 5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffc0c9';
  ctx.font = '600 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('HULL INTEGRITY DEPLETED', cx, 248);
  ctx.fillStyle = '#fff0ed';
  ctx.shadowColor = '#ff526e';
  ctx.shadowBlur = 24;
  ctx.font = '700 64px Georgia, "Times New Roman", serif';
  ctx.fillText('GAME OVER', cx, 318);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#d9ced9';
  ctx.font = '400 19px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('The cavern hazards overwhelmed your ship.', cx, 380);
  ctx.fillStyle = '#ff9ead';
  ctx.font = '600 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`HULL  0 / ${gameState.player.maxHealth}`, cx, 414);
  ctx.restore();

  drawCanvasButton(BUTTONS.replay, true);
  drawCanvasButton(BUTTONS.mainMenu, false);
}

function renderPausedScreen() {
  renderMovingShoals();
  drawPlayerShip();

  ctx.save();
  ctx.fillStyle = 'rgba(5, 8, 20, 0.48)';
  ctx.fillRect(22, 22, GAME_CONFIG.width - 44, GAME_CONFIG.height - 44);
  ctx.restore();

  renderNavigationHud();

  ctx.save();
  ctx.fillStyle = 'rgba(12, 17, 35, 0.94)';
  ctx.strokeStyle = 'rgba(232, 198, 122, 0.72)';
  ctx.lineWidth = 2;
  ctx.fillRect(482, 310, 316, 116);
  ctx.strokeRect(482, 310, 316, 116);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4e6bf';
  ctx.font = '700 34px Georgia, "Times New Roman", serif';
  ctx.fillText('PAUSED', GAME_CONFIG.width / 2, 350);
  ctx.fillStyle = '#c9d6e8';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Press Esc or choose RESUME to continue', GAME_CONFIG.width / 2, 390);
  ctx.restore();
}

function renderSceneTransitionOverlay() {
  if (gameState.transitionTimeRemaining <= 0) {
    return;
  }

  ctx.save();
  ctx.globalAlpha = Math.min(
    1,
    gameState.transitionTimeRemaining / SCENE_TRANSITION_DURATION
  );
  ctx.fillStyle = '#060916';
  ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);
  ctx.restore();
}

/**
 * Renders the complete frame using the current game state.
 */
function render() {
  if (!ctx) {
    return;
  }

  // 1. Fill entire viewport seamlessly behind the scaled virtual canvas
  renderViewportBackdrop();

  // 2. Apply uniform scale + centering transform (no aspect-ratio distortion)
  const { dpr, scale, offsetX, offsetY } = gameState.viewport;
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, offsetX * dpr, offsetY * dpr);

  // 3. Draw ambient atmosphere and stage frame
  renderCaveEnvironment();
  renderAmbientMotes();
  renderStageFrame();
  renderVisualParticles();

  // 4. Render the active screen for the current state
  switch (gameState.status) {
    case GAME_STATUS.MENU:
      renderMenuScreen();
      break;
    case GAME_STATUS.PLAYING:
      renderMovingShoals();
      renderCrystalShards();
      renderEmpPulseEffects();
      drawPlayerShip();
      renderNavigationHud();
      break;
    case GAME_STATUS.PAUSED:
      renderPausedScreen();
      break;
    case GAME_STATUS.LEVEL_COMPLETE:
      renderLevelCompleteScreen();
      break;
    case GAME_STATUS.WIN:
      renderVictoryScreen();
      break;
    case GAME_STATUS.GAME_OVER:
      renderGameOverScreen();
      break;
    default:
      renderMenuScreen();
      break;
  }

  renderSceneTransitionOverlay();
  BUTTONS.toggleMute.label = soundMuted ? 'SOUND OFF' : 'SOUND ON';
  drawCanvasButton(BUTTONS.toggleMute, false);
}

/**
 * Main requestAnimationFrame loop driving update and render passes.
 */
function gameLoop(timestamp) {
  if (lastFrameTime === 0) {
    lastFrameTime = timestamp;
  }

  const rawDelta = (timestamp - lastFrameTime) / 1000;
  lastFrameTime = timestamp;

  // Clamp delta time so animations stay smooth even after tab switching
  const deltaTime = Math.min(Math.max(rawDelta, 0), GAME_CONFIG.maxDeltaTime);

  update(deltaTime);
  render();

  animationFrameId = window.requestAnimationFrame(gameLoop);
}

/**
 * Starts the requestAnimationFrame loop if it is not already running.
 */
function startGameLoop() {
  if (animationFrameId !== null) {
    return;
  }
  lastFrameTime = 0;
  animationFrameId = window.requestAnimationFrame(gameLoop);
}

/* --------------------------------------------------------------------------
   Initialization
   -------------------------------------------------------------------------- */

/**
 * Initializes the canvas, input listeners, responsive sizing, and game loop.
 */
function initGame() {
  canvas = document.getElementById('game-canvas');
  if (!canvas) {
    console.error('Initialization failed: #game-canvas element not found.');
    return;
  }

  ctx = canvas.getContext('2d');
  if (!ctx) {
    console.error('Initialization failed: 2D rendering context is unavailable.');
    return;
  }

  ambientMotes = createAmbientMotes();
  loadLevel(GAME_CONFIG.level.index);
  gameState.status = GAME_STATUS.MENU;
  gameState.stateTime = 0;

  // Keep canvas sized and uniformly scaled on viewport resize
  window.addEventListener('resize', resizeCanvas);

  // Pointer and keyboard handlers for canvas UI navigation
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointerup', handlePointerUp);
  canvas.addEventListener('pointerleave', handlePointerLeave);
  window.addEventListener('keydown', handleKeyDown);
  window.addEventListener('keyup', handleKeyUp);
  window.addEventListener('blur', handleWindowBlur);

  resizeCanvas();
  startGameLoop();
}

// Start initialization safely once the DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initGame);
} else {
  initGame();
}
