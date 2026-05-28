<template>
    <section
        class="flex gap-4 items-start justify-between bg-stone-900 text-white w-screen h-screen"
    >
        <div class="flex flex-col flex-none">
            <h1 class="font-bold text-[2em]">Sand Simulation</h1>
            <h2 class="font-bold text-[1.2em]">Stats</h2>
            <h3>FPS: {{ fps }}</h3>
            <h3>Cells: {{ GRID_COUNT.toLocaleString() }}</h3>
            <h2 class="font-bold text-[1.2em] mt-2">Options</h2>
            <div class="flex flex-col items-start">
                <label for="dimensions">Dimensions:</label>
                <div class="flex items-center gap-2">
                    <input
                        id="dimensions"
                        title="width"
                        type="number"
                        class="border border-stone-700 w-16"
                        min="1"
                        max="10000"
                        v-model="gridWidth"
                    />
                    &times;
                    <input
                        title="height"
                        type="number"
                        class="border border-stone-700 w-16"
                        min="1"
                        max="10000"
                        v-model="gridHeight"
                    />
                    <button
                        class="bg-stone-700 px-2 cursor-pointer"
                        @click="saveDimensions"
                    >
                        Save
                    </button>
                </div>
            </div>
            <div class="flex flex-col items-start mt-2">
                <label for="threads-input">Threads:</label>
                <div class="flex items-center gap-2">
                    <input
                        id="threads-input"
                        type="number"
                        class="border border-stone-700 w-12"
                        min="1"
                        max="256"
                        v-model="threads"
                    />
                    <button
                        class="bg-stone-700 px-2 cursor-pointer"
                        @click="saveThreads"
                    >
                        Save
                    </button>
                </div>
            </div>
            <div class="flex items-center gap-1 mt-2">
                <input
                    id="debug-input"
                    type="checkbox"
                    v-model="debugMode"
                    class="cursor-pointer"
                />
                <label for="debug-input" class="cursor-pointer">
                    Render Debug
                </label>
            </div>
            <h2 class="font-bold mt-2 text-[1.2em]">Controls</h2>
            <ul>
                <li>Left click - add sand</li>
                <li>Wheel click - add rock</li>
                <li>Right click - erase</li>
            </ul>
        </div>
        <div ref="containerRef" class="h-[90vh]"></div>
        <svg
            v-if="isMouseInCanvas"
            class="pointer-events-none absolute top-0 left-0 z-9999 w-screen h-screen"
        >
            <circle
                :cx="mouseScreenX"
                :cy="mouseScreenY"
                :r="brushRadiusWorld"
                fill="none"
                stroke="white"
                stroke-width="1"
                opacity="0.8"
            />
        </svg>
    </section>
</template>
<script setup lang="ts">
import {
    onBeforeUnmount,
    onMounted,
    useTemplateRef,
    ref,
    watch,
    computed,
} from "vue";
import * as PIXI from "pixi.js";
import { MATERIAL } from "./const";
import { markTileAsDirty, rgbaToWord, toIndex } from "./helpers";
import { useCanvasMouse } from "./composables/use-canvas-mouse";
import { useFps } from "./composables/use-fps";
import SandWorker from "./worker?worker";

// options
const GRID_WIDTH = Number.isInteger(Number(localStorage["gridWidth"]))
    ? Number(localStorage["gridWidth"])
    : 1000;
const GRID_HEIGHT = Number.isInteger(Number(localStorage["gridHeight"]))
    ? Number(localStorage["gridHeight"])
    : 500;
const GRID_COUNT = GRID_WIDTH * GRID_HEIGHT;
const WORKER_COUNT = Number.isInteger(Number(localStorage["threads"]))
    ? Number(localStorage["threads"])
    : navigator.hardwareConcurrency;
const TILE_SIZE = 50;
const TILE_COLS = Math.ceil(GRID_WIDTH / TILE_SIZE);
const TILE_ROWS = Math.ceil(GRID_HEIGHT / TILE_SIZE);
const TILE_COUNT = TILE_COLS * TILE_ROWS;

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
const mouseScreenX = ref(0);
const mouseScreenY = ref(0);
const isMouse1Down = ref(false);
const isMouse2Down = ref(false);
const isMouse3Down = ref(false);
const debugMode = ref(false);
const gridWidth = ref(GRID_WIDTH);
const gridHeight = ref(GRID_HEIGHT);
const threads = ref(WORKER_COUNT);
const brushRadius = ref(10);
const brushRadiusWorld = computed(() => {
    const rect = app.canvas?.getBoundingClientRect();
    if (!rect) return brushRadius.value;
    const scale = Math.min(rect.width / GRID_WIDTH, rect.height / GRID_HEIGHT);
    return brushRadius.value * scale;
});

const app = new PIXI.Application();
const workers: Worker[] = [];
const tileTextures: PIXI.Texture[] = [];
const tileSprites: PIXI.Sprite[] = [];
const tileBuffers: Uint8Array[] = [];
const tileWords: Uint32Array[] = [];
let phaseCounter = 0;

// cell buffers (double-buffered)
const bufferA = new SharedArrayBuffer(GRID_COUNT);
const bufferB = new SharedArrayBuffer(GRID_COUNT);
const cellTypesA = new Uint8Array(bufferA);
const cellTypesB = new Uint8Array(bufferB);
const velocityBuffer = new SharedArrayBuffer(GRID_COUNT * 4);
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
palette[MATERIAL.Rock] = rgbaToWord(120, 120, 120);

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
    const workerCount = threads.value;
    const workerHeight = Math.floor(GRID_HEIGHT / workerCount);
    let reportsFinished = 0;

    for (let i = 0; i < workerCount; i++) {
        const worker = new SandWorker();
        const startY = i * workerHeight;
        const endY =
            i === workerCount - 1 ? GRID_HEIGHT : (i + 1) * workerHeight;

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
            gridWidth: GRID_WIDTH,
            gridHeight: GRID_HEIGHT,
            tileSize: TILE_SIZE,
            tileRows: TILE_ROWS,
            tileCols: TILE_COLS,
        });

        worker.onmessage = () => {
            reportsFinished++;
            if (reportsFinished === workerCount) {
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
    const read = phaseCounter % 2 === 0 ? cellTypesA : cellTypesB;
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
                for (let x = startX; x < endX; x++) {
                    const idx = toIndex(x, y, GRID_WIDTH);

                    // preserve static solids
                    if (read[idx] === MATERIAL.Rock) {
                        write[idx] = MATERIAL.Rock;
                    } else {
                        write[idx] = MATERIAL.Empty;
                    }
                }
            }
        }
    }

    if (
        (isMouse1Down.value || isMouse2Down.value || isMouse3Down.value) &&
        isMouseInCanvas.value
    ) {
        addStuffAtMouse();
    }
    workers.forEach((w) => w.postMessage({ type: "tick", phaseCounter }));
}

function rebuildPixelsFromCells(view: Uint8Array, dirtyRead: Uint8Array) {
    for (let ty = 0; ty < TILE_ROWS; ty++) {
        for (let tx = 0; tx < TILE_COLS; tx++) {
            const tileIdx = toIndex(tx, ty, TILE_COLS);
            const isDirty = dirtyRead[tileIdx] === 1;
            if (!isDirty && !debugMode.value) continue;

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
                        debugMode.value && !isDirty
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

function addStuffAtMouse() {
    const radius = brushRadius.value;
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
            else if (isMouse3Down.value) next = MATERIAL.Rock;
            else continue;

            if (prev === next) continue;

            cellTypesA[idx] = next;
            cellTypesB[idx] = next;
            velocities[idx] = 0;

            // mark BOTH dirty buffers
            markTileAsDirty(dirtyTilesA, x, y, TILE_SIZE, TILE_ROWS, TILE_COLS);
            markTileAsDirty(dirtyTilesB, x, y, TILE_SIZE, TILE_ROWS, TILE_COLS);
        }
    }
}

function saveThreads() {
    localStorage["threads"] = String(threads.value);
    window.location.reload();
}

function saveDimensions() {
    localStorage["gridWidth"] = String(gridWidth.value);
    localStorage["gridHeight"] = String(gridHeight.value);
    window.location.reload();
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
    app.canvas.addEventListener("mousedown", (e) => {
        if (e.button === 1) {
            e.preventDefault();
        }
    });
    app.canvas.addEventListener("pointerdown", (e) => {
        if (e.button === 0) isMouse1Down.value = true;
        if (e.button === 1) isMouse3Down.value = true;
        if (e.button === 2) isMouse2Down.value = true;
    });
    app.canvas.addEventListener("pointermove", (e) => {
        mouseScreenX.value = e.clientX;
        mouseScreenY.value = e.clientY;
    });
    window.addEventListener("pointerup", () => {
        isMouse1Down.value = false;
        isMouse2Down.value = false;
        isMouse3Down.value = false;
    });
    window.addEventListener(
        "wheel",
        (e: WheelEvent) => {
            if (!isMouseInCanvas.value) return;
            e.preventDefault();
            const delta = Math.sign(e.deltaY);
            brushRadius.value = Math.max(
                1,
                Math.min(100, brushRadius.value - delta),
            );
        },
        { passive: false },
    );

    initWorkers();
    initTextures();
});

onBeforeUnmount(() => {
    app.destroy(true);
});

watch(debugMode, () => {
    dirtyTilesA.fill(1);
    dirtyTilesB.fill(1);
});
</script>

<style>
canvas {
    image-rendering: pixelated;
}
</style>
