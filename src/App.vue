<template>
    <div ref="containerRef" class="h-screen w-screen bg-stone-900"></div>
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
import { markDirty, rgbaToWord, toIndex } from "./helpers";
import { useCanvasMouse } from "./use-canvas-mouse";
import SandWorker from "./worker?worker";

const workers: Worker[] = [];

// buffers
const bufferA = new SharedArrayBuffer(CELL_COUNT); // double-buffer
const bufferB = new SharedArrayBuffer(CELL_COUNT);
const cellTypesA = new Uint8Array(bufferA);
const cellTypesB = new Uint8Array(bufferB);
const velocityBuffer = new SharedArrayBuffer(CELL_COUNT * 4);
const velocities = new Float32Array(velocityBuffer);
const dirtyTileBuffer = new SharedArrayBuffer(TILE_COUNT);
const dirtyTiles = new Uint8Array(dirtyTileBuffer).fill(1);

const pixelBytes = new Uint8Array(CELL_COUNT * 4); // 1 channel per byte
const pixelWords = new Uint32Array(pixelBytes.buffer); // all channels per word

const palette = new Uint32Array(256);
palette[MATERIAL.Empty] = rgbaToWord(0, 0, 0);
palette[MATERIAL.Sand] = rgbaToWord(225, 193, 110);

const app = new PIXI.Application();
const texture = PIXI.Texture.from({
    resource: pixelBytes,
    width: GRID_WIDTH,
    height: GRID_HEIGHT,
    format: "rgba8unorm",
});
const containerRef = useTemplateRef("containerRef");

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

let frameCount = 0;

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
            velocityBuffer,
            dirtyTileBuffer,
            startX: 0,
            startY,
            endX: GRID_WIDTH,
            endY,
        });

        worker.onmessage = () => {
            reportsFinished++;
            if (reportsFinished === WORKER_COUNT) {
                reportsFinished = 0;

                // buffer to read from (the one that was just written)
                const resultView =
                    frameCount % 2 === 0 ? cellTypesB : cellTypesA;

                rebuildPixelsFromCells(resultView);
                texture.source.update();

                frameCount++;

                requestAnimationFrame(tickAll);
            }
        };
        workers.push(worker);
    }
    tickAll();
}

function tickAll() {
    const read = frameCount % 2 === 0 ? cellTypesA : cellTypesB;
    const write = frameCount % 2 === 0 ? cellTypesB : cellTypesA;

    write.fill(MATERIAL.Empty);

    if ((isMouse1Down.value || isMouse2Down.value) && isMouseInCanvas.value) {
        addSandAtMouse();
    }

    workers.forEach((w) => w.postMessage({ type: "tick", frameCount }));
}

function rebuildPixelsFromCells(view: Uint8Array) {
    for (let ty = 0; ty < TILE_ROWS; ty++) {
        for (let tx = 0; tx < TILE_COLS; tx++) {
            const tileIdx = tx + ty * TILE_COLS;

            const isDirty = dirtyTiles[tileIdx] === 1;

            if (!isDirty && !DEBUG_DIRTY) continue;

            const startX = tx * TILE_SIZE;
            const startY = ty * TILE_SIZE;

            const endX = Math.min(startX + TILE_SIZE, GRID_WIDTH);
            const endY = Math.min(startY + TILE_SIZE, GRID_HEIGHT);

            for (let y = startY; y < endY; y++) {
                for (let x = startX; x < endX; x++) {
                    const idx = x + y * GRID_WIDTH;

                    if (DEBUG_DIRTY) {
                        pixelWords[idx] = isDirty
                            ? palette[view[idx]]
                            : rgbaToWord(255, 0, 0);
                    } else {
                        pixelWords[idx] = palette[view[idx]];
                    }
                }
            }

            dirtyTiles[tileIdx] = 0;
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

            const idx = toIndex(x, y);
            const prev = cellTypesA[idx]; // or view[idx], same idea
            let next = prev;

            if (isMouse1Down.value) next = MATERIAL.Sand;
            else if (isMouse2Down.value) next = MATERIAL.Empty;
            else continue;

            if (prev === next) continue;

            cellTypesA[idx] = next;
            cellTypesB[idx] = next;

            velocities[idx] = 0;

            markDirty(dirtyTiles, x, y);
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

    texture.source.scaleMode = "nearest";
    const sprite = new PIXI.Sprite(texture);

    app.stage.addChild(sprite);

    initWorkers();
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
