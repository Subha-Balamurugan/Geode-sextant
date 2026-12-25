'use strict';

/* ==========================================================================
   G0680: Geode Sextant - Main Canvas Screen, State System & Game Loop
   Note: Puzzle objectives and hazards are not implemented yet.
   ========================================================================== */

/**
 * High-level game state identifiers.
 */
const GAME_STATUS = Object.freeze({
  MENU: 'MENU',
  PLAYING: 'PLAYING',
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
    targetX: null,
    targetY: null,
    active: false,
  },

  // Initial level state
  level: {
    index: 1,
    name: 'Uncharted Cavity',
    loaded: false,
    mirrors: [],
    selectedMirrorId: null,
  },

  // Initial game lifecycle status
  status: GAME_STATUS.MENU,
};

/**
 * Level-specific sextant layout. Mirror behavior and rendering are shared
 * across levels; add another entry here to reuse the same two-node system.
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
  },
];

const MIRROR_ROTATION_STEP = 5;
const MIRROR_MIN_ANGLE = 0;
const MIRROR_MAX_ANGLE = 180;
const MIRROR_ALIGNMENT_TOLERANCE = 2;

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

/**
 * Loads a level's mirror data without coupling the shared puzzle to its layout.
 */
function loadLevel(levelIndex) {
  const definition = LEVEL_DEFINITIONS.find((level) => level.index === levelIndex);
  if (!definition) {
    console.error(`Cannot load missing sextant level ${levelIndex}.`);
    return false;
  }

  gameState.level = {
    index: definition.index,
    name: definition.name,
    loaded: true,
    lightSource: { ...definition.lightSource },
    receiver: { ...definition.receiver },
    mirrors: definition.mirrors.map((mirror) => ({
      ...mirror,
      aligned: false,
    })),
    selectedMirrorId: definition.mirrors[0] ? definition.mirrors[0].id : null,
  };
  return true;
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

function rotateSelectedMirror(direction) {
  const mirror = gameState.level.mirrors.find(
    (item) => item.id === gameState.level.selectedMirrorId
  );
  if (!mirror) {
    return;
  }

  mirror.rotation = Math.max(
    MIRROR_MIN_ANGLE,
    Math.min(
      MIRROR_MAX_ANGLE,
      mirror.rotation + direction * MIRROR_ROTATION_STEP
    )
  );
  mirror.aligned = isMirrorAligned(mirror);

  if (isSextantAligned()) {
    setGameState(GAME_STATUS.LEVEL_COMPLETE);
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
      label: '- 5°',
      x: mirror.x - 52,
      y: mirror.y + 130,
      width: 48,
      height: 34,
    },
    {
      id: 'rotateMirrorRight',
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
  if (gameState.status === GAME_STATUS.MENU) {
    return [BUTTONS.play];
  }
  if (
    gameState.status === GAME_STATUS.PLAYING ||
    gameState.status === GAME_STATUS.LEVEL_COMPLETE ||
    gameState.status === GAME_STATUS.WIN ||
    gameState.status === GAME_STATUS.GAME_OVER
  ) {
    return gameState.status === GAME_STATUS.PLAYING
      ? [BUTTONS.backToMenu, ...getMirrorRotationButtons()]
      : [BUTTONS.backToMenu];
  }
  return [];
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

function getPlayerBounds() {
  const player = gameState.player;
  const horizontalInset = Math.max(205, player.collisionRadius + 22);
  const verticalInset = Math.max(80, player.collisionRadius + 22);
  return {
    minX: horizontalInset,
    maxX: GAME_CONFIG.width - horizontalInset,
    minY: verticalInset,
    maxY: GAME_CONFIG.height - verticalInset,
  };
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
    canvas.style.cursor = hovered
      ? 'pointer'
      : hoveringMirror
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

  if (nextStatus === GAME_STATUS.PLAYING) {
    Object.assign(gameState.player, GAME_CONFIG.player, { active: true });
    if (!loadLevel(gameState.level.index)) {
      return;
    }
  } else {
    gameState.player.active = false;
    gameState.player.velocityX = 0;
    gameState.player.velocityY = 0;
    gameState.player.targetX = null;
    gameState.player.targetY = null;
    pressedKeys.clear();
  }

  gameState.status = nextStatus;
  gameState.stateTime = 0;
  pointer.isDown = false;
  updateHoverState();
}

/**
 * Handles activation of a canvas UI button.
 */
function handleButtonClick(buttonId) {
  if (buttonId === 'play') {
    setGameState(GAME_STATUS.PLAYING);
  } else if (buttonId === 'backToMenu') {
    setGameState(GAME_STATUS.MENU);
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
      updateHoverState();
      return;
    }

    const player = gameState.player;
    const bounds = getPlayerBounds();
    player.targetX = Math.max(bounds.minX, Math.min(bounds.maxX, pt.x));
    player.targetY = Math.max(bounds.minY, Math.min(bounds.maxY, pt.y));
  }
}

function handlePointerLeave() {
  pointer.x = -1;
  pointer.y = -1;
  pointer.isDown = false;
  updateHoverState();
}

function handleKeyDown(event) {
  const key = event.key.toLowerCase();
  if (gameState.status === GAME_STATUS.MENU) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setGameState(GAME_STATUS.PLAYING);
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    setGameState(GAME_STATUS.MENU);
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
 * Applies bounded movement and smooth turning to the exploration ship.
 */
function updatePlayer(dt) {
  const player = gameState.player;
  if (!player.active) {
    return;
  }

  const right = pressedKeys.has('d') || pressedKeys.has('arrowright');
  const left = pressedKeys.has('a') || pressedKeys.has('arrowleft');
  const down = pressedKeys.has('s') || pressedKeys.has('arrowdown');
  const up = pressedKeys.has('w') || pressedKeys.has('arrowup');
  let axisX = Number(right) - Number(left);
  let axisY = Number(down) - Number(up);
  const axisLength = Math.hypot(axisX, axisY);
  const maxSpeed = 190;

  if (axisLength > 0) {
    axisX /= axisLength;
    axisY /= axisLength;
    player.targetX = null;
    player.targetY = null;
    player.velocityX += axisX * 620 * dt;
    player.velocityY += axisY * 620 * dt;
  } else if (player.targetX !== null && player.targetY !== null) {
    const dx = player.targetX - player.x;
    const dy = player.targetY - player.y;
    const distance = Math.hypot(dx, dy);

    if (distance < 5) {
      player.x = player.targetX;
      player.y = player.targetY;
      player.velocityX = 0;
      player.velocityY = 0;
      player.targetX = null;
      player.targetY = null;
    } else {
      const targetSpeed = Math.min(maxSpeed, distance * 2.5);
      const blend = 1 - Math.exp(-6 * dt);
      player.velocityX += (dx / distance * targetSpeed - player.velocityX) * blend;
      player.velocityY += (dy / distance * targetSpeed - player.velocityY) * blend;
    }
  } else {
    const friction = Math.exp(-4.2 * dt);
    player.velocityX *= friction;
    player.velocityY *= friction;
  }

  const speed = Math.hypot(player.velocityX, player.velocityY);
  if (speed > maxSpeed) {
    player.velocityX = player.velocityX / speed * maxSpeed;
    player.velocityY = player.velocityY / speed * maxSpeed;
  }

  player.x += player.velocityX * dt;
  player.y += player.velocityY * dt;

  const bounds = getPlayerBounds();
  if (player.x < bounds.minX || player.x > bounds.maxX) {
    player.x = Math.max(bounds.minX, Math.min(bounds.maxX, player.x));
    player.velocityX = 0;
  }
  if (player.y < bounds.minY || player.y > bounds.maxY) {
    player.y = Math.max(bounds.minY, Math.min(bounds.maxY, player.y));
    player.velocityY = 0;
  }

  if (speed > 8) {
    const targetAngle = Math.atan2(player.velocityY, player.velocityX);
    const angleDelta = Math.atan2(
      Math.sin(targetAngle - player.angle),
      Math.cos(targetAngle - player.angle)
    );
    player.angle += angleDelta * (1 - Math.exp(-12 * dt));
  }
}

/**
 * Updates ship navigation and lightweight ambient visuals.
 */
function update(dt) {
  gameState.time += dt;
  gameState.stateTime += dt;
  updatePlayer(dt);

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

  const grad = ctx.createRadialGradient(cx, cy, 20, cx, cy, radius);
  grad.addColorStop(0, '#221c3a');
  grad.addColorStop(0.5, '#131526');
  grad.addColorStop(1, '#090a12');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, displayWidth, displayHeight);
}

/**
 * Draws the crystalline cavern and its glowing navigation channel.
 */
function renderCaveEnvironment() {
  const base = ctx.createLinearGradient(0, 0, 0, GAME_CONFIG.height);
  base.addColorStop(0, '#101126');
  base.addColorStop(0.52, '#11172c');
  base.addColorStop(1, '#090d1d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);

  const cavernGlow = ctx.createRadialGradient(640, 350, 25, 640, 350, 590);
  cavernGlow.addColorStop(0, 'rgba(42, 69, 117, 0.28)');
  cavernGlow.addColorStop(0.48, 'rgba(32, 37, 83, 0.15)');
  cavernGlow.addColorStop(1, 'rgba(7, 9, 23, 0)');
  ctx.fillStyle = cavernGlow;
  ctx.fillRect(0, 0, GAME_CONFIG.width, GAME_CONFIG.height);

  const wallGradient = ctx.createLinearGradient(0, 0, 245, 0);
  wallGradient.addColorStop(0, '#090b19');
  wallGradient.addColorStop(0.58, '#17152e');
  wallGradient.addColorStop(1, 'rgba(31, 30, 64, 0.2)');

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
  mirroredWallGradient.addColorStop(0, '#090b19');
  mirroredWallGradient.addColorStop(0.58, '#17152e');
  mirroredWallGradient.addColorStop(1, 'rgba(31, 30, 64, 0.2)');
  ctx.fillStyle = mirroredWallGradient;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(116, 110, 190, 0.16)';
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

  const routeAlpha = gameState.status === GAME_STATUS.MENU ? 0.34 : 0.72;
  ctx.save();
  ctx.globalAlpha = routeAlpha;
  ctx.beginPath();
  ctx.moveTo(640, 746);
  ctx.bezierCurveTo(630, 638, 550, 592, 663, 519);
  ctx.bezierCurveTo(777, 445, 559, 415, 632, 339);
  ctx.bezierCurveTo(693, 275, 729, 258, 640, 190);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.strokeStyle = 'rgba(50, 225, 255, 0.18)';
  ctx.lineWidth = 104;
  ctx.shadowColor = '#27dfff';
  ctx.shadowBlur = 42;
  ctx.stroke();

  const laneGradient = ctx.createLinearGradient(540, 690, 740, 200);
  laneGradient.addColorStop(0, 'rgba(28, 126, 198, 0.5)');
  laneGradient.addColorStop(0.48, 'rgba(47, 216, 236, 0.4)');
  laneGradient.addColorStop(1, 'rgba(105, 142, 255, 0.22)');
  ctx.shadowBlur = 18;
  ctx.strokeStyle = laneGradient;
  ctx.lineWidth = 66;
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(178, 250, 255, 0.3)';
  ctx.lineWidth = 2;
  ctx.setLineDash([7, 16]);
  ctx.stroke();
  ctx.setLineDash([]);

  const waypoints = [
    { x: 640, y: 620, r: 7 },
    { x: 663, y: 519, r: 9 },
    { x: 632, y: 339, r: 8 },
    { x: 640, y: 190, r: 6 },
  ];
  for (let i = 0; i < waypoints.length; i += 1) {
    const point = waypoints[i];
    const pulse = 0.78 + 0.22 * Math.sin(gameState.time * 2 + i);
    ctx.beginPath();
    ctx.arc(point.x, point.y, point.r * pulse, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(166, 250, 255, 0.85)';
    ctx.shadowColor = '#52eaff';
    ctx.shadowBlur = 18;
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
}

/**
 * Draws a decorative crystal facet polygon (non-interactive background art).
 */
function drawCrystalCluster(x, y, size, rotation, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(94, 207, 255, 0.62)';
  ctx.shadowBlur = size * 0.16;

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
  const offsetY = isPressed ? 2 : 0;
  const x = btn.x;
  const y = btn.y + offsetY;
  const { width, height } = btn;
  const r = 10;

  ctx.save();

  // Glow on hover for the primary Play button
  if (isHovered && isPrimary) {
    ctx.shadowColor = 'rgba(232, 198, 122, 0.45)';
    ctx.shadowBlur = 22;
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
  if (isPrimary) {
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
  ctx.strokeStyle = isPrimary
    ? (isHovered ? '#fff2c8' : 'rgba(255, 232, 172, 0.72)')
    : (isHovered ? 'rgba(232, 198, 122, 0.78)' : 'rgba(219, 178, 98, 0.35)');
  ctx.lineWidth = isPrimary ? 2.2 : 1.8;
  ctx.stroke();

  // Button label
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isPrimary ? '#18121f' : '#eef0f8';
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

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.rotate(player.angle + Math.PI / 2);

  const aura = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
  aura.addColorStop(0, 'rgba(91, 233, 255, 0.24)');
  aura.addColorStop(1, 'rgba(91, 233, 255, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();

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
  hull.addColorStop(0, '#b8f8ff');
  hull.addColorStop(0.45, '#e9f5ff');
  hull.addColorStop(1, '#7c82d8');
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

function renderSextantArray() {
  const beamPath = calculateBeamPath();
  drawBeamPath(beamPath);
  for (let i = 0; i < gameState.level.mirrors.length; i += 1) {
    drawQuartzMirror(gameState.level.mirrors[i], beamPath);
  }
  const controls = getMirrorRotationButtons();
  for (let i = 0; i < controls.length; i += 1) {
    drawCanvasButton(controls[i], false);
  }
}

/**
 * Draws lightweight navigation controls without obscuring the cavern.
 */
function renderNavigationHud() {
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(11, 17, 36, 0.76)';
  ctx.fillRect(32, 32, 390, 76);

  ctx.fillStyle = '#a8f3ff';
  ctx.font = '600 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`${gameState.level.name.toUpperCase()}  •  LEVEL ${gameState.level.index}`, 50, 54);

  ctx.fillStyle = 'rgba(230, 238, 255, 0.82)';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('SELECT MIRROR  |  A / D OR ← / → TO ROTATE', 50, 82);
  ctx.restore();

  renderSextantArray();
  drawCanvasButton(BUTTONS.backToMenu, false);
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
function renderPlaceholderStateScreen(heading, subtitle) {
  const cx = GAME_CONFIG.width / 2;
  const cy = GAME_CONFIG.height / 2;

  drawSextantEmblem(cx, cy - 16, 230, gameState.time);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = 'rgba(232, 198, 122, 0.8)';
  ctx.font = '600 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(`STATE: ${gameState.status}`, cx, 248);

  ctx.fillStyle = '#f5f1e6';
  ctx.font = '700 54px Georgia, "Times New Roman", serif';
  ctx.fillText(heading, cx, 314);

  ctx.fillStyle = '#c8c4dc';
  ctx.font = '400 20px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(subtitle, cx, 374);

  ctx.fillStyle = 'rgba(182, 178, 210, 0.58)';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Press Esc or click MENU to return', cx, 542);

  ctx.restore();

  drawCanvasButton(BUTTONS.backToMenu, false);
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

  // 4. Render the active screen for the current state
  switch (gameState.status) {
    case GAME_STATUS.MENU:
      renderMenuScreen();
      break;
    case GAME_STATUS.PLAYING:
      drawPlayerShip();
      renderNavigationHud();
      break;
    case GAME_STATUS.LEVEL_COMPLETE:
      renderPlaceholderStateScreen(
        'FACETS ALIGNED',
        'Both quartz horizon mirrors are calibrated.'
      );
      break;
    case GAME_STATUS.WIN:
      renderPlaceholderStateScreen(
        'VICTORY',
        'All subterranean constellations have been charted.'
      );
      break;
    case GAME_STATUS.GAME_OVER:
      renderPlaceholderStateScreen(
        'GAME OVER',
        'The sextant lost alignment in the cavern depths.'
      );
      break;
    default:
      renderMenuScreen();
      break;
  }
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
