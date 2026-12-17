import type { Moves } from '../standing';

/**
 * A 2×3 matrix kept as a canvas keeps its transform (a, b, c, d, e, f: x' = a·x + c·y + e, y' = b·x + d·y + f),
 * moved as a canvas moves it (`translate`, `rotate`, `scale` each on the right), so the canvas's sums
 * (`standUpright`) can be played into one. Reused, never made per command.
 */
export class Affine implements Moves {
    a = 1;
    b = 0;
    c = 0;
    d = 1;
    e = 0;
    f = 0;

    set(a : number, b : number, c : number, d : number, e : number, f : number) : this {
        this.a = a;
        this.b = b;
        this.c = c;
        this.d = d;
        this.e = e;
        this.f = f;
        return this;
    }

    copy(from : Affine) : this {
        return this.set(from.a, from.b, from.c, from.d, from.e, from.f);
    }

    /** This times (a, b, c, d, e, f), as a canvas's `transform`. */
    transform(a : number, b : number, c : number, d : number, e : number, f : number) : this {
        const a1 = this.a, b1 = this.b, c1 = this.c, d1 = this.d;
        this.a = a1 * a + c1 * b;
        this.b = b1 * a + d1 * b;
        this.c = a1 * c + c1 * d;
        this.d = b1 * c + d1 * d;
        this.e = a1 * e + c1 * f + this.e;
        this.f = b1 * e + d1 * f + this.f;
        return this;
    }

    /** This times another. */
    times(m : Affine) : this {
        return this.transform(m.a, m.b, m.c, m.d, m.e, m.f);
    }

    /** This times six numbers of an array from `at` (a list's matrices). */
    transformBy(numbers : ArrayLike<number>, at : number) : this {
        return this.transform(numbers[at], numbers[at + 1], numbers[at + 2], numbers[at + 3], numbers[at + 4], numbers[at + 5]);
    }

    translate(x : number, y : number) {
        this.e += this.a * x + this.c * y;
        this.f += this.b * x + this.d * y;
    }

    rotate(angle : number) {
        const cos = Math.cos(angle), sin = Math.sin(angle);
        this.transform(cos, sin, -sin, cos, 0, 0);
    }

    scale(x : number, y : number) {
        this.a *= x;
        this.b *= x;
        this.c *= y;
        this.d *= y;
    }

    /** How much it scales an area: the square of how many of its outputs one of its units is across, on average. */
    get determinant() : number {
        return this.a * this.d - this.b * this.c;
    }
}
