// sand stats
export const GRAVITY = 0.1;
export const MAX_VELOCITY = 8;

export const MATERIAL = {
    Empty: 0,
    Sand: 1,
    Rock: 2,
} as const;
export type MaterialId = number;
