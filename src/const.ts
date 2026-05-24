export const GRID_WIDTH = 320;
export const GRID_HEIGHT = 180;
export const CELL_COUNT = GRID_WIDTH * GRID_HEIGHT;

export const MATERIAL = {
    Empty: 0,
    Sand: 1,
} as const;
export type MaterialId = number;
