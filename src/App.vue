<template>
    <div class="flex bg-stone-900 text-white">
        <span>{{ fps }}</span>
        <div ref="containerRef" class="h-screen w-screen"></div>
    </div>
</template>
<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef, ref } from "vue";
import * as PIXI from "pixi.js";
import {
    GRID_WIDTH,
    GRID_HEIGHT,
    CELL_COUNT,
    MATERIAL,
    WORKER_COUNT,
    TILE_COUNT,
    TILE_ROWS,
    TILE_COLS,
    TILE_SIZE,
    DEBUG_DIRTY,
} from "./const";
import { markTileAsDirty, rgbaToWord, toIndex } from "./helpers";
import { useCanvasMouse } from "./composables/use-canvas-mouse";
import { useFps } from "./composables/use-fps";
import SandWorker from "./worker?worker";

// cell buffers (double-buffered)
const bufferA = new SharedArrayBuffer(CELL_COUNT);
const bufferB = new SharedArrayBuffer(CELL_COUNT);
const cellTypesA = new Uint8Array(bufferA);
const cellTypesB = new Uint8Array(bufferB);
const velocityBuffer = new SharedArrayBuffer(CELL_COUNT * 4);
const velocities = new Float32Array(velocityBuffer);

// dirty buffers (double-buffered)
const dirtyBufferA = new SharedArrayBuffer(TILE_COUNT);
const dirtyBufferB = new SharedArrayBuffer(TILE_COUNT);
const dirtyTilesA = new Uint8Array(dirtyBufferA).fill(1); // start fully dirty
const dirtyTilesB = new Uint8Array(dirtyBufferB).fill(1);

// cell colors
const palette = new Uint32Array(256);
palette[MATERIAL.Empty] = rgbaToWord(0, 0, 0);
palette[MATERIAL.Sand] = rgbaToWord(225, 193, 110);

// component states
const containerRef = useTemplateRef("containerRef");
const { fps, updateFps } = useFps();
const {
    mouseX,
    mouseY,
    isActive: isMouseInCanvas,
    attach: trackCanvasMouse,
} = useCanvasMouse(undefined, {
    objectPosition: "center bottom",
    contained: true,
});
const isMouse1Down = ref(false);
const isMouse2Down = ref(false);

const app = new PIXI.Application();
const workers: Worker[] = [];
const tileTextures: PIXI.Texture[] = [];
const tileSprites: PIXI.Sprite[] = [];
const tileBuffers: Uint8Array[] = [];
const tileWords: Uint32Array[] = [];
let phaseCounter = 0;

function initTextures() {
    for (let ty = 0; ty < TILE_ROWS; ty++) {
        for (let tx = 0; tx < TILE_COLS; tx++) {
            const tileIdx = toIndex(tx, ty, TILE_COLS);
            const x0 = tx * TILE_SIZE;
            const y0 = ty * TILE_SIZE;
            const tileWidth = Math.min(TILE_SIZE, GRID_WIDTH - x0);
            const tileHeight = Math.min(TILE_SIZE, GRID_HEIGHT - y0);
            const buf = new Uint8Array(tileWidth * tileHeight * 4);
            tileBuffers[tileIdx] = buf;
            tileWords[tileIdx] = new Uint32Array(buf.buffer);
            const texture = PIXI.Texture.from({
                resource: buf,
                width: tileWidth,
                height: tileHeight,
                format: "rgba8unorm",
            });
            const sprite = new PIXI.Sprite(texture);
            sprite.x = x0;
            sprite.y = y0;
            tileTextures[tileIdx] = texture;
            tileSprites[tileIdx] = sprite;
        }
    }
    for (const s of tileSprites) {
        app.stage.addChild(s);
    }
}

function initWorkers() {
    const workerHeight = Math.floor(GRID_HEIGHT / WORKER_COUNT);
    let reportsFinished = 0;

    for (let i = 0; i < WORKER_COUNT; i++) {
        const worker = new SandWorker();
        const startY = i * workerHeight;
        const endY =
            i === WORKER_COUNT - 1 ? GRID_HEIGHT : (i + 1) * workerHeight;

        worker.postMessage({
            bufferA,
            bufferB,
            dirtyBufferA,
            dirtyBufferB,
            velocityBuffer,
            startX: 0,
            startY,
            endX: GRID_WIDTH,
            endY,
        });

        worker.onmessage = () => {
            reportsFinished++;
            if (reportsFinished === WORKER_COUNT) {
                reportsFinished = 0;
                // dirtyRead = the buffer workers just READ this phase (has the dirty flags for rendering)
                const resultView =
                    phaseCounter % 2 === 0 ? cellTypesB : cellTypesA;
                const dirtyRead =
                    phaseCounter % 2 === 0 ? dirtyTilesA : dirtyTilesB;
                rebuildPixelsFromCells(resultView, dirtyRead);
                phaseCounter++;
                updateFps();
                requestAnimationFrame(tickAll);
            }
        };
        workers.push(worker);
    }
    tickAll();
}

function tickAll() {
    const write = phaseCounter % 2 === 0 ? cellTypesB : cellTypesA;
    const dirtyRead = phaseCounter % 2 === 0 ? dirtyTilesA : dirtyTilesB;
    const dirtyWrite = phaseCounter % 2 === 0 ? dirtyTilesB : dirtyTilesA;
    dirtyWrite.fill(0);

    // reset dirty tiles
    for (let ty = 0; ty < TILE_ROWS; ty++) {
        for (let tx = 0; tx < TILE_COLS; tx++) {
            const tileIdx = toIndex(tx, ty, TILE_COLS);
            if (dirtyRead[tileIdx] === 0) continue;
            const startX = tx * TILE_SIZE;
            const startY = ty * TILE_SIZE;
            const endX = Math.min(startX + TILE_SIZE, GRID_WIDTH);
            const endY = Math.min(startY + TILE_SIZE, GRID_HEIGHT);
            for (let y = startY; y < endY; y++) {
                const rowStart = y * GRID_WIDTH;
                write.fill(MATERIAL.Empty, rowStart + startX, rowStart + endX);
            }
        }
    }

    if ((isMouse1Down.value || isMouse2Down.value) && isMouseInCanvas.value) {
        addSandAtMouse();
    }
    workers.forEach((w) => w.postMessage({ type: "tick", phaseCounter }));
}

function rebuildPixelsFromCells(view: Uint8Array, dirtyRead: Uint8Array) {
    for (let ty = 0; ty < TILE_ROWS; ty++) {
        for (let tx = 0; tx < TILE_COLS; tx++) {
            const tileIdx = toIndex(tx, ty, TILE_COLS);
            const isDirty = dirtyRead[tileIdx] === 1;
            if (!isDirty && !DEBUG_DIRTY) continue;

            const startX = tx * TILE_SIZE;
            const startY = ty * TILE_SIZE;
            const endX = Math.min(startX + TILE_SIZE, GRID_WIDTH);
            const endY = Math.min(startY + TILE_SIZE, GRID_HEIGHT);

            const tileWidth = endX - startX;
            const words = tileWords[tileIdx];

            for (let y = startY; y < endY; y++) {
                for (let x = startX; x < endX; x++) {
                    const gridIdx = x + y * GRID_WIDTH;
                    const localIdx = x - startX + (y - startY) * tileWidth;
                    words[localIdx] =
                        DEBUG_DIRTY && !isDirty
                            ? rgbaToWord(255, 0, 0)
                            : palette[view[gridIdx]];
                }
            }
            tileTextures[tileIdx].source.update();
            // clear so next frame's dirtyRead starts clean
            // (workers are done reading this buffer for the frame so it's safe)
            dirtyRead[tileIdx] = 0;
        }
    }
}

function addSandAtMouse() {
    const radius = 10;
    const centerX = Math.floor(mouseX.value);
    const centerY = Math.floor(mouseY.value);

    for (let i = -radius; i <= radius; i++) {
        for (let j = -radius; j <= radius; j++) {
            if (i * i + j * j > radius * radius) continue;

            const x = centerX + i;
            const y = centerY + j;

            if (x < 0 || x >= GRID_WIDTH || y < 0 || y >= GRID_HEIGHT) continue;
            const idx = toIndex(x, y, GRID_WIDTH);
            const prev = cellTypesA[idx];
            let next = prev;

            if (isMouse1Down.value) next = MATERIAL.Sand;
            else if (isMouse2Down.value) next = MATERIAL.Empty;
            else continue;

            if (prev === next) continue;

            cellTypesA[idx] = next;
            cellTypesB[idx] = next;
            velocities[idx] = 0;

            // mark BOTH dirty buffers
            markTileAsDirty(dirtyTilesA, x, y);
            markTileAsDirty(dirtyTilesB, x, y);
        }
    }
}

onMounted(async () => {
    const container = containerRef.value;
    if (!container) return;

    await app.init({
        antialias: false,
        width: GRID_WIDTH,
        height: GRID_HEIGHT,
        autoDensity: true,
        backgroundAlpha: 0,
    });

    container.appendChild(app.canvas);

    trackCanvasMouse(app.canvas);

    app.canvas.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
    });
    app.canvas.addEventListener("pointerdown", (e) => {
        if (e.button === 2) isMouse2Down.value = true;
        if (e.button === 0) isMouse1Down.value = true;
    });
    window.addEventListener("pointerup", () => {
        isMouse1Down.value = false;
        isMouse2Down.value = false;
    });

    initWorkers();
    initTextures();
});

onBeforeUnmount(() => {
    app.destroy(true);
});
</script>

<style>
canvas {
    image-rendering: pixelated;
}
</style>
