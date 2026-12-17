import { remainderOf } from '../../contract/math/remainder';

/** Its step before it has shown any frame since it was last played. */
const NOT_SHOWN : i32 = -1;

/** One frame of a sprite animation: the sprite it shows (a sprite reference, such as a frame of a sheet), until when. */
export class AnimationFrame {
    sprite : number;
    /** The time into the animation it's shown until (in game time); the last frame shows to the end. */
    shownUntil : number;

    constructor(sprite : number, shownUntil : number) {
        this.sprite = sprite;
        this.shownUntil = shownUntil;
    }
}

/** A sprite animation's frames, how long it runs, and whether it plays once (and rests on its last frame) or loops. */
export class SpriteAnimationData {
    animationTime : number;
    frames : AnimationFrame[];
    playsOnce : boolean;

    constructor(animationTime : number, frames : AnimationFrame[], playsOnce : boolean = false) {
        this.animationTime = animationTime;
        this.frames = frames;
        this.playsOnce = playsOnce;
    }
}

/**
 * Where a sprite animation is: its frame, stepped on by game time. One that loops starts on its first frame; one that
 * plays once rests on its last until it's played. It says which frame to show only when that changes (`update`).
 */
export class SpriteAnimation {
    private step : i32 = 0;
    private time : number = 0;
    private data : SpriteAnimationData;

    constructor(data : SpriteAnimationData) {
        this.data = data;
        if (data.playsOnce) {
            this.time = data.animationTime;
            this.step = data.frames.length - 1;
        }
    }

    /** The frame it's on. */
    get frame() : AnimationFrame {
        return this.data.frames[this.step < 0 ? 0 : this.step];
    }

    /** Starts it again from its first frame. */
    play() : void {
        this.time = 0;
        this.step = NOT_SHOWN;
    }

    /** Steps it on by `dt`: whether it's on a different frame now (see `frame`). */
    update(dt : number) : boolean {
        const data = this.data;
        this.time += dt;
        let step : i32 = this.step > 0 ? this.step : 0;
        if (this.time > data.animationTime) {
            if (data.playsOnce) {
                this.time = data.animationTime;
            } else {
                this.time = remainderOf(this.time, data.animationTime);
                step = 0;
            }
        }
        const frames = data.frames;
        const lastStep = frames.length - 1;
        while (step < lastStep && this.time > frames[step].shownUntil) {
            step++;
        }
        if (step === this.step) return false;
        this.step = step;
        return true;
    }
}
