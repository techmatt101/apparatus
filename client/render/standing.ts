import type { DrawList } from './draw/DrawList';
import type { Texture } from './Texture';

/**
 * Standing a sprite up in the world. A standing texture's anchor is its feet: the bottom middle of
 * its box, `texture.footY` below where it's placed (half its height, less its `liftY`). These sums
 * stand it there (the draw list's `stood`, and the GPU's batcher, by `standUpright`): the renderer for
 * every upright entity, and whatever draws a sprite standing outside an entity (a trolley ride, a
 * favour's onlookers, the cutscenes' fallers).
 */

/** What `standUpright` moves: a canvas, or anything else that keeps a matrix the same way (the GPU's batcher). */
export interface Moves {
    translate(x : number, y : number) : void;
    rotate(angle : number) : void;
    scale(x : number, y : number) : void;
}

/**
 * Moves the context's origin to a sprite's feet at (x, footLine), turned by `angle` about a point
 * `pivot` above them (the renderer turns a sprite about the middle of its unscaled box, half its
 * height; something tipped over on its feet passes 0), then scaled about the feet (a negative
 * `scaleX` mirrors it): its box goes from `stoodLeft` and `stoodTop` there.
 */
export function standUpright(ctx : Moves, x : number, footLine : number, angle : number, pivot : number, scaleX : number, scaleY : number) {
    ctx.translate(x, footLine);
    if (angle !== 0) {
        ctx.translate(0, -pivot);
        ctx.rotate(angle);
        ctx.translate(0, pivot);
    }
    ctx.scale(scaleX, scaleY);
}

/** A matrix built by `standUpright`'s moves, as a canvas's `transform` keeps it (a, b, c, d, e, f). */
class StandingMatrix implements Moves {
    a = 1;
    b = 0;
    c = 0;
    d = 1;
    e = 0;
    f = 0;

    reset() {
        this.a = 1;
        this.b = 0;
        this.c = 0;
        this.d = 1;
        this.e = 0;
        this.f = 0;
    }

    translate(x : number, y : number) {
        this.e += this.a * x + this.c * y;
        this.f += this.b * x + this.d * y;
    }

    rotate(angle : number) {
        const cos = Math.cos(angle), sin = Math.sin(angle);
        const a = this.a, b = this.b, c = this.c, d = this.d;
        this.a = a * cos + c * sin;
        this.b = b * cos + d * sin;
        this.c = c * cos - a * sin;
        this.d = d * cos - b * sin;
    }

    scale(x : number, y : number) {
        this.a *= x;
        this.b *= x;
        this.c *= y;
        this.d *= y;
    }
}

const standingMatrix = new StandingMatrix();

/**
 * Pushes onto the list the moves `standUpright` makes (the same sums, so whatever is drawn from the origin after it
 * lands where `list.stood` would put its texture's feet): for a picture stood as several (`ListedPicture`). Pop it after.
 */
export function pushStood(list : DrawList, x : number, footLine : number, angle : number, pivot : number, scaleX : number, scaleY : number) {
    const matrix = standingMatrix;
    matrix.reset();
    standUpright(matrix, x, footLine, angle, pivot, scaleX, scaleY);
    list.push(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
}

/** Where a stood texture's box begins, from the origin `standUpright` set: its left edge... */
export function stoodLeft(texture : Texture) : number {
    return -texture.width / 2;
}

/** ...and its top: the box's bottom middle is on the origin. */
export function stoodTop(texture : Texture) : number {
    return -texture.height;
}
