'use strict';

/* ==========================================================================
   G0680: Geode Sextant - Game Setup & Responsive Canvas Foundation
   Note: Gameplay logic is intentionally not implemented yet.
   ========================================================================== */

/**
 * Valid high-level lifecycle states for the game.
 */
const GAME_STATUS = Object.freeze({
  INITIALIZING: 'INITIALIZING',
  READY: 'READY',
  PLAYING: 'PLAYING',
  PAUSED: 'PAUSED',
  GAME_OVER: 'GAME_OVER',
});

/**
 * Centralized default configuration for canvas dimensions,
 * player state, level state, and game status.
 */
const GAME_CONFIG = {
  // Logical canvas dimensions in CSS pixels (updated dynamically on resize)
  width: 1280,
  height: 720,

  // Cap device pixel ratio to keep HiDPI rendering sharp without excessive cost
  maxDevicePixelRatio: 2,

  // Initial placeholder player state
  player: {
    x: 640,
    y: 360,
    angle: 0,
    velocityX: 0,
    velocityY: 0,
    active: false,
  },

  // Initial placeholder level state
  level: {
    index: 1,
    name: 'Uncharted Cavity',
    total: 1,
    loaded: false,
  },

  // Initial game lifecycle status
  status: GAME_STATUS.INITIALIZING,
};

/**
 * Runtime game state cloned from GAME_CONFIG so defaults remain intact.
 */
const gameState = {
  width: GAME_CONFIG.width,
  height: GAME_CONFIG.height,
  dpr: 1,
  player: { ...GAME_CONFIG.player },
  level: { ...GAME_CONFIG.level },
  status: GAME_CONFIG.status,
};

/** References to the canvas element and its 2D rendering context. */
let canvas = null;
let ctx = null;

/**
 * Resizes the canvas backing buffer to match the full-screen container
 * while preserving crisp rendering on high-DPI displays.
 */
function resizeCanvas() {
  if (!canvas || !ctx) {
    return;
  }

  const container = canvas.parentElement;
  const displayWidth = container ? container.clientWidth : window.innerWidth;
  const displayHeight = container ? container.clientHeight : window.innerHeight;
  const dpr = Math.min(
    window.devicePixelRatio || 1,
    GAME_CONFIG.maxDevicePixelRatio
  );

  // Sync logical dimensions in the centralized game state
  gameState.width = Math.max(1, displayWidth);
  gameState.height = Math.max(1, displayHeight);
  gameState.dpr = dpr;

  // Match the backing store size to physical pixels for sharp graphics
  canvas.width = Math.round(gameState.width * dpr);
  canvas.height = Math.round(gameState.height * dpr);

  // Scale drawing operations so coordinates correspond to CSS pixels
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Keep placeholder player coordinates centered before gameplay exists
  if (gameState.status === GAME_STATUS.INITIALIZING || gameState.status === GAME_STATUS.READY) {
    gameState.player.x = gameState.width / 2;
    gameState.player.y = gameState.height / 2;
  }

  renderInitialScreen();
}

/**
 * Draws a minimal, non-gameplay startup screen to verify canvas rendering
 * and responsiveness.
 */
function renderInitialScreen() {
  if (!ctx) {
    return;
  }

  const { width, height, status, level } = gameState;
  const centerX = width / 2;
  const centerY = height / 2;

  // Subtle dark geode-inspired radial backdrop
  const bgGradient = ctx.createRadialGradient(
    centerX,
    centerY,
    24,
    centerX,
    centerY,
    Math.max(width, height) * 0.7
  );
  bgGradient.addColorStop(0, '#1f253d');
  bgGradient.addColorStop(1, '#0f111a');

  ctx.fillStyle = bgGradient;
  ctx.fillRect(0, 0, width, height);

  // Faint concentric framing ring as a visual reference for resizing
  const ringRadius = Math.max(40, Math.min(width, height) * 0.28);
  ctx.save();
  ctx.strokeStyle = 'rgba(155, 178, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(centerX, centerY, ringRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle center crosshair aligned to logical canvas center
  ctx.strokeStyle = 'rgba(155, 178, 255, 0.1)';
  ctx.beginPath();
  ctx.moveTo(centerX - ringRadius - 20, centerY);
  ctx.lineTo(centerX + ringRadius + 20, centerY);
  ctx.moveTo(centerX, centerY - ringRadius - 20);
  ctx.lineTo(centerX, centerY + ringRadius + 20);
  ctx.stroke();
  ctx.restore();

  // Centered project title and status text
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#e6e8f0';
  ctx.font = '600 32px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('G0680: Geode Sextant', centerX, centerY - 12);

  ctx.fillStyle = '#9aa6c9';
  ctx.font = '400 14px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(
    `Status: ${status}  |  Level ${level.index}: ${level.name}  |  ${width}x${height}`,
    centerX,
    centerY + 22
  );
  ctx.restore();
}

/**
 * Initializes the canvas, 2D context, resize listener, and game state.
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

  // Transition state to READY once the canvas environment is prepared
  gameState.status = GAME_STATUS.READY;

  // Size the canvas initially and keep it responsive to viewport changes
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
}

// Start initialization safely once the DOM is available
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initGame);
} else {
  initGame();
}
