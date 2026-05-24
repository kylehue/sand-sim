<template>
    <div ref="containerRef" class="h-screen w-screen"></div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, useTemplateRef } from "vue";
import * as PIXI from "pixi.js";
import { GRID_WIDTH, GRID_HEIGHT, CELL_COUNT, MATERIAL } from "./const";
import { rgbaToWord, toIndex } from "./helpers";
import SandWorker from "./worker?worker";

const workerSize = 1;
const workers = Array.from({ length: workerSize ** 2 }, () => new SandWorker());
const workerWidth = GRID_WIDTH / workerSize;
const workerHeight = GRID_HEIGHT / workerSize;

const app = new PIXI.Application();
const containerRef = useTemplateRef("containerRef");

const sharedCellBuffer = new SharedArrayBuffer(CELL_COUNT);
const cellTypes = new Uint8Array(sharedCellBuffer);
const pixelBytes = new Uint8Array(CELL_COUNT * 4); // 1 channel per byte
const pixelWords = new Uint32Array(pixelBytes.buffer); // all 4 channels per word

const palette = new Uint32Array(256);
palette[MATERIAL.Empty] = rgbaToWord(0, 0, 0);
palette[MATERIAL.Sand] = rgbaToWord(225, 193, 110);

for (let i = 0; i < workerSize; i++) {
    for (let j = 0; j < workerSize; j++) {
        const worker = workers[j * workerSize + i];
        const startX = Math.max(0, Math.floor(i * workerWidth) - 10);
        const startY = Math.max(0, Math.floor(j * workerHeight) - 10);
        const endX = Math.min(
            GRID_WIDTH,
            Math.floor((i + 1) * workerWidth) + 10,
        );
        const endY = Math.min(
            GRID_HEIGHT,
            Math.floor((j + 1) * workerHeight) + 10,
        );

        worker.postMessage({
            buffer: sharedCellBuffer,
            startX,
            startY,
            endX,
            endY,
        });
    }
}

function rebuildPixelsFromCells(): void {
    for (let i = 0; i < CELL_COUNT; i++) {
        pixelWords[i] = palette[cellTypes[i]];
    }
}

onMounted(async () => {
    const container = containerRef.value;
    if (!container) {
        return;
    }

    await app.init({
        antialias: false,
        width: 1920,
        height: 1080,
        background: "#000000",
    });
    app.canvas.classList.add("size-full", "object-contain");
    container.appendChild(app.canvas);

    const texture = PIXI.Texture.from({
        resource: pixelBytes,
        width: GRID_WIDTH,
        height: GRID_HEIGHT,
        format: "rgba8unorm",
    });
    texture.source.scaleMode = "nearest";

    const sprite = new PIXI.Sprite(texture);
    sprite.scale.set(
        app.canvas.width / GRID_WIDTH,
        app.canvas.height / GRID_HEIGHT,
    );
    app.stage.addChild(sprite);

    function tick() {
        const thickness = 10;
        for (let i = GRID_WIDTH / 2; i < GRID_WIDTH / 2 + thickness; i++) {
            for (let j = 0; j < thickness; j++) {
                cellTypes[toIndex(i, j)] = MATERIAL.Sand;
            }
        }
        rebuildPixelsFromCells();
        texture.source.update();
        requestAnimationFrame(tick);
    }

    tick();
});

onBeforeUnmount(() => {
    app.destroy(true);
});
</script>
