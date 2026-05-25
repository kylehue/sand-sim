import {
    GRAVITY,
    GRID_HEIGHT,
    GRID_WIDTH,
    MATERIAL,
    MAX_VELOCITY,
} from "./const";
import { markDirty, shuffleArray, toIndex } from "./helpers";

let viewA: Uint8Array;
let viewB: Uint8Array;
let velocities: Float32Array;
let dirtyTiles: Uint8Array;
let startX: number;
let startY: number;
let endX: number;
let endY: number;

function tick(frameCount: number) {
    const read = frameCount % 2 === 0 ? viewA : viewB;
    const write = frameCount % 2 === 0 ? viewB : viewA;

    // avoid deterministic look
    const shuffledX = shuffleArray(
        Array.from({ length: endX - startX }, (_, i) => startX + i),
    );

    for (const x of shuffledX) {
        for (let y = endY - 1; y >= startY; y--) {
            const currentIdx = toIndex(x, y);
            if (Atomics.load(read, currentIdx) !== MATERIAL.Sand) continue;

            // calculate velocity
            let v = velocities[currentIdx] + GRAVITY;
            if (v > MAX_VELOCITY) v = MAX_VELOCITY;

            let newX = x;
            let newY = y;
            let stopped = false;

            // substeps for velocity (keep stepping until hit)
            for (let _ = 1; _ <= Math.ceil(v); _++) {
                const nextY = newY + 1;
                if (nextY >= GRID_HEIGHT) {
                    stopped = true;
                    break;
                }

                const belowIdx = toIndex(newX, nextY);
                if (
                    // is below empty previously?
                    Atomics.load(read, belowIdx) === MATERIAL.Empty &&
                    // is below currently empty? no threads has claimed it?
                    Atomics.load(write, belowIdx) === MATERIAL.Empty
                ) {
                    newY = nextY;
                } else {
                    // try diagonal
                    const dir = Math.random() < 0.5 ? 1 : -1;
                    const diagIdx = toIndex(newX + dir, nextY);

                    if (
                        newX + dir >= 0 &&
                        newX + dir < GRID_WIDTH &&
                        Atomics.load(read, diagIdx) === MATERIAL.Empty &&
                        Atomics.load(write, diagIdx) === MATERIAL.Empty
                    ) {
                        newX += dir;
                        newY = nextY;
                    } else {
                        stopped = true;
                        break;
                    }
                }
            }

            const finalIdx = toIndex(newX, newY);
            const isMoved = finalIdx !== currentIdx;
            if (isMoved) {
                markDirty(dirtyTiles, x, y);
                markDirty(dirtyTiles, newX, newY);
            }

            // write sand to new position
            Atomics.store(write, finalIdx, MATERIAL.Sand);

            // don't let other velocities affect other velocities (looks better if we dgaf)
            velocities[finalIdx] = Math.max(v, velocities[finalIdx]);
            // // reset velocity to 0 if we hit something, else keep speed
            // velocities[finalIdx] = stopped ? 0 : v;

            // clear old velocity if we moved
            if (isMoved) velocities[currentIdx] = 0;
        }
    }

    postMessage("done");
}

onmessage = (e) => {
    if (e.data.bufferA) {
        viewA = new Uint8Array(e.data.bufferA);
        viewB = new Uint8Array(e.data.bufferB);
        velocities = new Float32Array(e.data.velocityBuffer);
        dirtyTiles = new Uint8Array(e.data.dirtyTileBuffer);
        startX = e.data.startX;
        startY = e.data.startY;
        endX = e.data.endX;
        endY = e.data.endY;
    } else if (e.data.type === "tick") {
        tick(e.data.frameCount);
    }
};
