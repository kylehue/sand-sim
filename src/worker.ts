import {
    GRAVITY,
    GRID_HEIGHT,
    GRID_WIDTH,
    MATERIAL,
    MAX_VELOCITY,
    TILE_COLS,
    TILE_SIZE,
} from "./const";
import { markTileAsDirty, shuffleArray, toIndex } from "./helpers";

let viewA: Uint8Array;
let viewB: Uint8Array;
let dirtyA: Uint8Array;
let dirtyB: Uint8Array;
let velocities: Float32Array;
let startX: number;
let startY: number;
let endX: number;
let endY: number;
let shuffledX: number[];

function tick(phaseCounter: number) {
    const read = phaseCounter % 2 === 0 ? viewA : viewB;
    const write = phaseCounter % 2 === 0 ? viewB : viewA;
    // dirtyRead = which tiles need simulation this frame
    // dirtyWrite = where to mark newly dirtied tiles for next frame
    const dirtyRead = phaseCounter % 2 === 0 ? dirtyA : dirtyB;
    const dirtyWrite = phaseCounter % 2 === 0 ? dirtyB : dirtyA;

    for (let x of shuffledX) {
        for (let y = endY - 1; y >= startY; y--) {
            // skip entire tile column if clean
            const tx = Math.floor(x / TILE_SIZE);
            const ty = Math.floor(y / TILE_SIZE);
            const tileIdx = toIndex(tx, ty, TILE_COLS);
            if (dirtyRead[tileIdx] === 0) {
                y = ty * TILE_SIZE; // after y-- lands at tile top - 1
                continue;
            }

            const currentIdx = toIndex(x, y, GRID_WIDTH);
            if (Atomics.load(read, currentIdx) !== MATERIAL.Sand) continue;

            // calculate velocity
            let newV = Math.min(MAX_VELOCITY, velocities[currentIdx] + GRAVITY);
            let newX = x;
            let newY = y;
            let stopped = false;

            // substeps for velocity (keep stepping until hit)
            for (let _ = 1; _ <= Math.ceil(newV); _++) {
                const nextY = newY + 1;
                if (nextY >= GRID_HEIGHT) {
                    stopped = true;
                    break;
                }

                const belowIdx = toIndex(newX, nextY, GRID_WIDTH);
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
                    const diagIdx = toIndex(newX + dir, nextY, GRID_WIDTH);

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

            const finalIdx = toIndex(newX, newY, GRID_WIDTH);
            const isMoved = finalIdx !== currentIdx;

            // write sand to new position
            Atomics.store(write, finalIdx, MATERIAL.Sand);

            // don't let other velocities affect other velocities (looks better if we dgaf)
            velocities[finalIdx] = Math.max(newV, velocities[finalIdx]);
            // reset velocity to 0 if we hit something, else keep speed
            // velocities[finalIdx] = stopped ? 0 : newV;

            if (isMoved) {
                // write new dirty marks into dirtyWrite (next frame's read)
                markTileAsDirty(dirtyWrite, x, y);
                markTileAsDirty(dirtyWrite, newX, newY);
                velocities[currentIdx] = 0;
            }
        }
    }

    postMessage("done");
}

onmessage = (e) => {
    if (e.data.bufferA) {
        viewA = new Uint8Array(e.data.bufferA);
        viewB = new Uint8Array(e.data.bufferB);
        velocities = new Float32Array(e.data.velocityBuffer);
        dirtyA = new Uint8Array(e.data.dirtyBufferA);
        dirtyB = new Uint8Array(e.data.dirtyBufferB);
        startX = e.data.startX;
        startY = e.data.startY;
        endX = e.data.endX;
        endY = e.data.endY;
        shuffledX = shuffleArray(
            Array.from({ length: endX - startX }, (_, i) => startX + i),
        );
    } else if (e.data.type === "tick") {
        tick(e.data.phaseCounter);
    }
};
