import { GRAVITY, MATERIAL, MAX_VELOCITY } from "./const";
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
let gridWidth: number;
let gridHeight: number;
let tileSize: number;
let tileRows: number;
let tileCols: number;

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
            const tx = Math.floor(x / tileSize);
            const ty = Math.floor(y / tileSize);
            const tileIdx = toIndex(tx, ty, tileCols);
            if (dirtyRead[tileIdx] === 0) {
                y = ty * tileSize; // after y-- lands at tile top - 1
                continue;
            }

            const currentIdx = toIndex(x, y, gridWidth);
            if (Atomics.load(read, currentIdx) !== MATERIAL.Sand) continue;

            // calculate velocity
            let newV = Math.min(MAX_VELOCITY, velocities[currentIdx] + GRAVITY);
            let newX = x;
            let newY = y;
            let stopped = false;

            // substeps for velocity (keep stepping until hit)
            for (let _ = 1; _ <= Math.ceil(newV); _++) {
                const nextY = newY + 1;
                if (nextY >= gridHeight) {
                    stopped = true;
                    break;
                }

                const belowIdx = toIndex(newX, nextY, gridWidth);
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
                    const diagIdx = toIndex(newX + dir, nextY, gridWidth);

                    if (
                        newX + dir >= 0 &&
                        newX + dir < gridWidth &&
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

            const finalIdx = toIndex(newX, newY, gridWidth);
            const isMoved = finalIdx !== currentIdx;

            // write sand to new position
            Atomics.store(write, finalIdx, MATERIAL.Sand);

            // don't let other velocities affect other velocities (looks better if we dgaf)
            velocities[finalIdx] = Math.max(newV, velocities[finalIdx]);
            // reset velocity to 0 if we hit something, else keep speed
            // velocities[finalIdx] = stopped ? 0 : newV;

            if (isMoved) {
                // write new dirty marks into dirtyWrite (next frame's read)
                markTileAsDirty(dirtyWrite, x, y, tileSize, tileRows, tileCols);
                markTileAsDirty(
                    dirtyWrite,
                    newX,
                    newY,
                    tileSize,
                    tileRows,
                    tileCols,
                );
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
        gridWidth = e.data.gridWidth;
        gridHeight = e.data.gridHeight;
        tileSize = e.data.tileSize;
        tileRows = e.data.tileRows;
        tileCols = e.data.tileCols;
    } else if (e.data.type === "tick") {
        tick(e.data.phaseCounter);
    }
};
