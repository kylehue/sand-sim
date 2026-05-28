import type { TypedArray } from "pixi.js";

export function markTileAsDirty(
    arr: TypedArray,
    x: number,
    y: number,
    tileSize: number,
    tileRows: number,
    tileCols: number,
) {
    const tx = (x / tileSize) | 0;
    const ty = (y / tileSize) | 0;

    // const tileIdx = tx + ty * TILE_COLS;
    // arr[tileIdx] = 1;

    // mark neighbors too (avoids buggy floating sands)
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            const nx = tx + dx;
            const ny = ty + dy;
            const tileIdx = toIndex(nx, ny, tileCols);
            if (nx >= 0 && nx < tileCols && ny >= 0 && ny < tileRows) {
                arr[tileIdx] = 1;
            }
        }
    }
}

export function toIndex(x: number, y: number, cols: number): number {
    return y * cols + x;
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
