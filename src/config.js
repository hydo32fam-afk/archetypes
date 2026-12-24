// Core simulation, movement, combat, and networking constants.

export const APP_VERSION = '1.0.0';

export const CONFIG = {
  // Simulation & Network rates
  SIM_TICK_RATE: 60,
  NET_SEND_RATE: 20,
  INPUT_SEND_RATE: 30,
  INTERP_DELAY_MS: 90,
  PING_INTERVAL_MS: 1000,
  PEER_TIMEOUT_MS: 25000,

  // Arenas (no obstacles in default arena)
  ARENA_WIDTH: 2000,
  ARENA_HEIGHT: 1400,
  DUMMY_ARENA_WIDTH: 1200,
  DUMMY_ARENA_HEIGHT: 800,

  // Player physics
  PLAYER_RADIUS: 20,
  MOVE_SPEED: 340,
  ACCEL: 2800,
  DECEL: 3200,
  DASH_SPEED: 880,
  DASH_DURATION: 0.14,
  DASH_COOLDOWN: 0.9,
  DASH_BUFFER_TIME: 0.12,

  // Reconciliation
  RECONCILE_SNAP_DIST: 120,
  RECONCILE_SMOOTH_RATE: 18,

  // PeerJS room prefix
  ROOM_PREFIX: 'archetypes-v1-',
};

// Default arena has no walls/obstacles
export const DEFAULT_OBSTACLES = [];
