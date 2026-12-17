import { SpriteInstance } from './SpriteInstance';

/**
 * Everything standing or lying in the world this frame, in the order it's drawn: first the flat things
 * (before `firstStanding`), then everything standing. Kept from frame to frame and never shrunk, so once
 * it has grown, building a frame makes nothing new. Read it only through `count`, `firstStanding` and
 * `at(i)`, as the client's renderer does, so it can become a flat buffer later.
 */
export class SpriteList {
    /** How many instances this frame has: those past it are left over from a busier frame. */
    count : i32 = 0;
    /** Instances before this are drawn flat on the floor, the rest standing (Renderer). */
    firstStanding : number = 0;
    items : SpriteInstance[] = [];

    at(i : number) : SpriteInstance {
        return this.items[i32(i)];
    }

    /** The next instance to fill in this frame, made only the first time the list grows this long. */
    next() : SpriteInstance {
        if (this.count === this.items.length) this.items.push(new SpriteInstance());
        const instance = this.items[this.count];
        this.count++;
        return instance;
    }
}
