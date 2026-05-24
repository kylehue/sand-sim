import { GRID_HEIGHT, GRID_WIDTH, MATERIAL } from "./const";
import { toIndex } from "./helpers";

onmessage = (e) => {
    const buffer = e.data.buffer as ArrayBuffer;
    const startX = e.data.startX as number;
    const startY = e.data.startY as number;
    const endX = e.data.endX as number;
    const endY = e.data.endY as number;

    const view = new Uint8Array(buffer);

    function tryMoveDiagonal(x: number, y: number, dx: -1 | 1): boolean {
        const nextX = x + dx;
        const nextY = y + 1;

        if (nextX < 0 || nextX >= GRID_WIDTH || nextY >= GRID_HEIGHT) {
            return false;
        }

        const diagonal = toIndex(nextX, nextY);
        if (Atomics.compareExchange(view, diagonal, MATERIAL.Empty, MATERIAL.Sand) !== MATERIAL.Empty) {
            return false;
        }

        const current = toIndex(x, y);
        Atomics.store(view, current, MATERIAL.Empty);
        return true;
    }

    function tick() {
        for (let y = endY - 1; y >= startY; y--) {
            const leftToRight = (y & 1) === 0;
            const xStart = leftToRight ? startX : endX - 1;
            const xEnd = leftToRight ? endX : startX - 1;
            const xStep = leftToRight ? 1 : -1;

            for (let x = xStart; leftToRight ? x < xEnd : x > xEnd; x += xStep) {
                const current = toIndex(x, y);
                if (Atomics.load(view, current) !== MATERIAL.Sand) {
                    continue;
                }

                const nextY = y + 1;
                if (nextY >= GRID_HEIGHT) {
                    continue;
                }

                const bottom = toIndex(x, nextY);
                if (Atomics.compareExchange(view, bottom, MATERIAL.Empty, MATERIAL.Sand) === MATERIAL.Empty) {
                    Atomics.store(view, current, MATERIAL.Empty);
                    continue;
                }

                const preferLeft = ((x + y) & 1) === 0;
                const firstDirection: -1 | 1 = preferLeft ? -1 : 1;
                const secondDirection: -1 | 1 = firstDirection === -1 ? 1 : -1;

                if (
                    tryMoveDiagonal(x, y, firstDirection) ||
                    tryMoveDiagonal(x, y, secondDirection)
                ) {
                    continue;
                }
            }
        }

        requestAnimationFrame(tick);
    }

    tick();
};
