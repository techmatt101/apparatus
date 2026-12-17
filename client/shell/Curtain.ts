import type { CurtainCounts } from '../debug/HitchMeter';

/** How long the curtain takes to fall to black, and to rise again (ms). */
export const FALL_MS = 120;
export const RISE_MS = 200;
/** How long it waits down before it gives up and rises anyway (ms), so the game can never be stuck behind it. */
export const GIVE_UP_MS = 5000;

/** What the game should do this frame, by what the view is waiting for (see `Curtain.hold`). */
export enum CurtainHold {
    /** Play on: step as ever. */
    PLAY,
    /** Behind the curtain, chunks in view still loading: step as ever, so the streamer loads them, unseen. */
    STEP_UNSEEN,
    /** Behind the curtain, every chunk in view loaded and waiting for its floor: don't step. */
    STILL,
}

/**
 * The black curtain over the game while what's on screen isn't ready to draw (with floors painted by the paint worker):
 * every chunk the view touches loaded, and its floor picture there. The logic only: how dark it is, and what the game
 * should do meanwhile (`hold`); the page's layer shows it (`CurtainLayer`).
 *
 * It starts down, as a level starts, and rises once the first view is ready and a frame has been drawn with no picture
 * left out as not ready (its sprites' pictures come from the paint worker too). It falls the moment the view isn't
 * ready (FALL_MS to black), or when told to (`fall`: a change of graphics, a lost GPU), and rises once it is ready and
 * drawn whole (RISE_MS). A late sprite in play doesn't make it fall: it shows a frame or two late. While it's falling
 * or down, the game is held (see CurtainHold).
 * Down for GIVE_UP_MS (not counting time the game is paused) it gives up: it rises, says so once (`gaveUp` true from
 * that frame), and doesn't fall again until the view has been ready. Each fall is counted in `counts`, the level's
 * first wait apart.
 */
export class Curtain {
    /** 0 clear, 1 black. */
    opacity = 1;
    readonly #counts : CurtainCounts;
    /** Down (or falling) since this time, or null while it's up (or rising). */
    #downSince : number | null = 0;
    #isStart = true;
    #hasGivenUp = false;
    #now = 0;
    #steps = 0;
    #stepMs = 0;
    /** True on the frame it gave up, for whoever warns of it. */
    gaveUp = false;

    constructor(counts : CurtainCounts) {
        this.#counts = counts;
    }

    /** Whether it's falling or down, waiting for the view. */
    get isWaiting() : boolean {
        return this.#downSince !== null;
    }

    /** What the game should do now, by whether every chunk in view is loaded. */
    hold(isAllLoaded : boolean) : CurtainHold {
        if (this.#downSince === null) return CurtainHold.PLAY;
        return isAllLoaded ? CurtainHold.STILL : CurtainHold.STEP_UNSEEN;
    }

    /** Falls now, whatever the view: everything on screen is being painted again (a change of graphics, a lost GPU). */
    fall() {
        if (this.#downSince !== null) return;
        this.#downSince = this.#now;
        this.#hasGivenUp = false;
        this.#steps = 0;
        this.#stepMs = 0;
    }

    /** The game stepped behind the curtain, covering `ms` of game time. */
    steppedUnseen(ms : number) {
        this.#steps++;
        this.#stepMs += ms;
    }

    /**
     * `ms` went by since the last update, and the view is ready or not. `isPaused`: the game is stopped (the pause menu,
     * a dialog), so chunks still to load wait for it: that time isn't counted towards giving up, nor as time down.
     * `isDrawnWhole`: the frame just drawn left no picture out as not ready; once down, it rises only on such a frame.
     */
    update(ms : number, isReady : boolean, isPaused = false, isDrawnWhole = true) {
        this.#now += ms;
        if (isPaused && this.#downSince !== null) this.#downSince += ms;
        this.gaveUp = false;
        const now = this.#now;
        if (isReady && (isDrawnWhole || this.#downSince === null)) {
            this.#hasGivenUp = false;
            if (this.#downSince !== null) this.#rise(now - this.#downSince);
        } else if (this.#downSince === null && !this.#hasGivenUp && !isReady) {
            this.#downSince = now;
            this.#steps = 0;
            this.#stepMs = 0;
        } else if (this.#downSince !== null && now - this.#downSince >= GIVE_UP_MS) {
            this.#hasGivenUp = true;
            this.gaveUp = true;
            this.#counts.gaveUp++;
            this.#rise(now - this.#downSince);
        }
        const isDown = this.#downSince !== null;
        this.opacity = isDown ? Math.min(1, this.opacity + ms / FALL_MS) : Math.max(0, this.opacity - ms / RISE_MS);
    }

    #rise(downMs : number) {
        const counts = this.#counts;
        this.#downSince = null;
        if (this.#isStart) {
            this.#isStart = false;
            counts.startMs = downMs;
            return;
        }
        counts.falls++;
        counts.downMs += downMs;
        counts.longestMs = Math.max(counts.longestMs, downMs);
        counts.lastMs = downMs;
        counts.lastSteps = this.#steps;
        counts.lastStepMs = this.#stepMs;
    }
}
