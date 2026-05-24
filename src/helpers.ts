import { GRID_HEIGHT, GRID_WIDTH, type MaterialId } from "./const";

export function toIndex(x: number, y: number): number {
    return y * GRID_WIDTH + x;
}

export function rgbaToWord(r: number, g: number, b: number, a = 255): number {
    return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
