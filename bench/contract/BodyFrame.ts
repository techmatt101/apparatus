/** How many numbers each body takes in a `BodyFrame`: its x, then its y. */
export const NUMBERS_PER_BODY : i32 = 2;
const FIRST_BODIES : i32 = 256;

/**
 * Where each of a bench's bodies is (`BodyBench.writeFrame`), for the client to draw (`BodyDrawing`): the middle of
 * each body's box, in world units, `count` of them. Its numbers grow as bodies are added and are kept between steps.
 */
export class BodyFrame {
    numbers : Float64Array = new Float64Array(FIRST_BODIES * NUMBERS_PER_BODY);
    count : i32 = 0;

    /** Makes room for `count` bodies, keeping what it has only when it needs no more room. */
    holdBodies(count : i32) : void {
        if (count * NUMBERS_PER_BODY <= this.numbers.length) return;
        let length = this.numbers.length;
        while (length < count * NUMBERS_PER_BODY) length *= 2;
        this.numbers = new Float64Array(length);
    }
}
