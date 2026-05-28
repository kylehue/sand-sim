import { ref } from "vue";

export function useFps() {
    const fps = ref(0);

    let lastFpsUpdate = performance.now();
    let frames = 0;

    function updateFps() {
        frames++;

        const now = performance.now();

        if (now - lastFpsUpdate >= 1000) {
            fps.value = frames;

            frames = 0;
            lastFpsUpdate = now;
        }
    }

    return { fps, updateFps };
}
