// world stats
export const GRID_WIDTH = 500;
export const GRID_HEIGHT = 500;
export const CELL_COUNT = GRID_WIDTH * GRID_HEIGHT;
export const WORKER_COUNT = 8;
export const DEBUG_DIRTY = false;

// sand stats
export const GRAVITY = 0.1;
export const MAX_VELOCITY = 8;

// spatial partioning (for rendering)
export const TILE_SIZE = 50;
export const TILE_COLS = Math.ceil(GRID_WIDTH / TILE_SIZE);
export const TILE_ROWS = Math.ceil(GRID_HEIGHT / TILE_SIZE);
export const TILE_COUNT = TILE_COLS * TILE_ROWS;

export const MATERIAL = {
    Empty: 0,
    Sand: 1,
} as const;
export type MaterialId = number;
