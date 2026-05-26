// https://github.com/kylehue/kylehue.github.io/blob/main/src/composables/use-canvas-mouse.ts

import { ref, watch, onBeforeUnmount, type Ref } from "vue";

type InstanceHandlers = {
    onPointerMove(e: PointerEvent): void;
    onScroll(): void;
};

interface UseCanvasMouseOptions {
    contained?: boolean;
    objectPosition?: string;
}

const registry = new Set<InstanceHandlers>();
let rafPending = false;
let lastEvent: PointerEvent | null = null;

function flushPointer() {
    rafPending = false;
    if (!lastEvent) return;

    const e = lastEvent;
    lastEvent = null;

    for (const inst of registry) inst.onPointerMove(e);
}

function onGlobalPointerMove(e: PointerEvent) {
    lastEvent = e;

    if (!rafPending && typeof window !== "undefined") {
        rafPending = true;
        requestAnimationFrame(flushPointer);
    }
}

function onGlobalPointerDown(e: PointerEvent) {
    for (const inst of registry) inst.onPointerMove(e);
}

function onGlobalScroll() {
    for (const inst of registry) inst.onScroll();
}

function registerInstance(handlers: InstanceHandlers) {
    if (typeof window === "undefined") return;

    if (registry.size === 0) {
        window.addEventListener("pointermove", onGlobalPointerMove, {
            passive: true,
        });
        window.addEventListener("pointerdown", onGlobalPointerDown, {
            passive: true,
        });
        window.addEventListener("scroll", onGlobalScroll, {
            capture: true,
            passive: true,
        });
    }

    registry.add(handlers);
}

function unregisterInstance(handlers: InstanceHandlers) {
    registry.delete(handlers);

    if (typeof window === "undefined") return;

    if (registry.size === 0) {
        window.removeEventListener("pointermove", onGlobalPointerMove);
        window.removeEventListener("pointerdown", onGlobalPointerDown);
        window.removeEventListener("scroll", onGlobalScroll, { capture: true });

        rafPending = false;
        lastEvent = null;
    }
}

function getPosRatio(value: string): number {
    const map: Record<string, number> = {
        left: 0,
        top: 0,
        center: 0.5,
        right: 1,
        bottom: 1,
    };

    if (value in map) return map[value];
    if (value.includes("%")) return parseFloat(value) / 100;

    const num = parseFloat(value);
    return isNaN(num) ? 0.5 : num;
}

export function useCanvasMouse(
    canvasRef?: Ref<HTMLCanvasElement | null>,
    options: UseCanvasMouseOptions = {},
) {
    const opts: Required<UseCanvasMouseOptions> = {
        contained: false,
        objectPosition: "50% 50%",
        ...options,
    };

    const mouseX = ref(0);
    const mouseY = ref(0);
    const isActive = ref(false);

    let rectLeft = 0;
    let rectTop = 0;
    let scale = 1;
    let offsetX = 0;
    let offsetY = 0;

    let ro: ResizeObserver | null = null;
    let attachedCanvas: HTMLCanvasElement | null = null;
    let registered = false;

    function updateTransform() {
        if (!attachedCanvas) return;
        if (typeof window === "undefined") return;

        const rect = attachedCanvas.getBoundingClientRect();

        scale = Math[opts.contained ? "min" : "max"](
            rect.width / attachedCanvas.width,
            rect.height / attachedCanvas.height,
        );

        const contentWidth = attachedCanvas.width * scale;
        const contentHeight = attachedCanvas.height * scale;

        const parts = opts.objectPosition.trim().split(/\s+/);
        const posX = parts[0] || "center";
        const posY = parts[1] || "center";

        offsetX = (rect.width - contentWidth) * getPosRatio(posX);
        offsetY = (rect.height - contentHeight) * getPosRatio(posY);

        rectLeft = rect.left;
        rectTop = rect.top;
    }

    const handlers: InstanceHandlers = {
        onPointerMove(e: PointerEvent) {
            if (!attachedCanvas) return;

            const lx = (e.clientX - rectLeft - offsetX) / scale;
            const ly = (e.clientY - rectTop - offsetY) / scale;

            // Check if mouse is within the actual canvas content bounds
            if (
                lx < 0 ||
                lx > attachedCanvas.width ||
                ly < 0 ||
                ly > attachedCanvas.height
            ) {
                if (isActive.value) isActive.value = false;
                return;
            }

            isActive.value = true;
            mouseX.value = lx;
            mouseY.value = ly;
        },

        onScroll: updateTransform,
    };

    function attach(canvas: HTMLCanvasElement) {
        if (typeof window === "undefined") return;
        detach();
        attachedCanvas = canvas;

        // ensure canvas fills its container so getBoundingClientRect() is correct
        canvas.style.width = "100%";
        canvas.style.height = "100%";
        canvas.style.objectFit = opts.contained ? "contain" : "cover";
        canvas.style.objectPosition = opts.objectPosition;

        updateTransform();

        ro = new ResizeObserver(updateTransform);
        ro.observe(canvas);

        registerInstance(handlers);
        registered = true;
    }

    function detach() {
        ro?.disconnect();
        ro = null;
        attachedCanvas = null;

        if (registered) {
            unregisterInstance(handlers);
            registered = false;
        }

        if (isActive.value) isActive.value = false;
    }

    if (canvasRef) {
        watch(canvasRef, (canvas) => {
            if (canvas) attach(canvas);
            else detach();
        });
    }

    onBeforeUnmount(detach);

    return { mouseX, mouseY, isActive, attach, detach };
}
