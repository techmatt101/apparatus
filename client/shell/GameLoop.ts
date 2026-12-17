const MAX_FRAME_STEP = 1;
/** Milliseconds of game time in one unit of a step's dt. */
export const MS_PER_STEP = 100;

export class GameLoop {
    isRunning = false;
    #lastFrameTime = 0;
    #frameRequest = 0;
    #update : (dt : number) => void;


    constructor(update : (dt : number) => void) {
        this.#update = update;
    }

    start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this.#lastFrameTime = performance.now();
        this.#frameRequest = requestAnimationFrame(this.#loop);
    }

    pause() {
        this.isRunning = false;
        cancelAnimationFrame(this.#frameRequest);
    }

    #loop = (now : DOMHighResTimeStamp) => {
        const elapsed = Math.max(now - this.#lastFrameTime, 0);
        const dt = Math.min(elapsed / MS_PER_STEP, MAX_FRAME_STEP);
        this.#lastFrameTime = now;
        this.#frameRequest = requestAnimationFrame(this.#loop);
        this.#update(dt);
    };
}
