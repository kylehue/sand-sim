import type { TypedArray } from "pixi.js";
import { GRID_WIDTH, TILE_COLS, TILE_SIZE } from "./const";

export function markDirty(arr: TypedArray, x: number, y: number) {
    const tx = (x / TILE_SIZE) | 0;
    const ty = (y / TILE_SIZE) | 0;

    const tileIdx = tx + ty * TILE_COLS;
    arr[tileIdx] = 1;
}

export function toIndex(x: number, y: number): number {
    return y * GRID_WIDTH + x;
}

export function rgbaToWord(r: number, g: number, b: number, a = 255): number {
    return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/** Removes undefined or null values from an object. */
export function cleanObject<T extends object>(obj: T): Partial<T> {
    const cleanedObj: Partial<T> = {};
    for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            const value = obj[key];
            if (value !== null && value !== undefined) {
                cleanedObj[key] = value;
            }
        }
    }
    return cleanedObj;
}

export function shuffleArray(arr: any[]) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }

    return arr;
}
