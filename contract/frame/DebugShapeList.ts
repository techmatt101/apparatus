/** What a debug shape is (DebugShapeList). */
export enum DebugShapeKind {
    /** An outline round (`a`, `b`), radius `c`. */
    CIRCLE,
    /** A filled circle round (`a`, `b`), radius `c`. */
    DOT,
    /** An outlined box from (`a`, `b`), `c` wide and `d` high. */
    BOX,
    /** A line from (`a`, `b`) to (`c`, `d`). */
    LINE,
    /** A wedge from (`a`, `b`), radius `c`, between the angles `d` and `e` (radians, clockwise from +x). */
    CONE,
    /** A filled square centred on (`a`, `b`), `c` across. */
    MARKER,
    /** Words at (`a`, `b`): `labels[c]`. */
    LABEL,
}

/** Where each number of a shape is: its kind, colour and alpha, then up to five numbers its kind reads (`A` to `E`). */
export enum DebugShapeAt {
    KIND,
    COLOUR,
    ALPHA,
    A,
    B,
    C,
    D,
    E,
}

/** Numbers a shape takes in `DebugShapeList.numbers`. */
export const DEBUG_SHAPE_STRIDE : i32 = 8;
const FIRST_SHAPES : i32 = 64;
const WHITE : number = 0xffffff;
const OPAQUE : number = 1;

/**
 * What a debug view draws over the world, in world units: circles, dots, boxes, lines, cones, markers and labels, each
 * in a colour (0xRRGGBB) and an alpha, in the order they were said. A game's sim fills one (`Component.drawDebug`,
 * `Entity.drawDebug`) only when its debug view is on, and the client draws it (`drawDebugShapes` in
 * `client/debug/DebugOverlay.ts`). Its numbers grow as needed and are kept between frames: `clear` starts it again
 * with nothing made.
 */
export class DebugShapeList {
    /** Every shape's numbers, DEBUG_SHAPE_STRIDE apiece (DebugShapeAt), the first `count` in use. */
    numbers : Float64Array = new Float64Array(FIRST_SHAPES * DEBUG_SHAPE_STRIDE);
    count : i32 = 0;
    /** The words of every LABEL said since `clear`. */
    labels : string[] = [];
    /** The colour and alpha the shapes said next are drawn in (`use`). */
    colour : number = WHITE;
    alpha : number = OPAQUE;

    /** Nothing said: ready for the next frame's shapes. */
    clear() : void {
        this.count = 0;
        this.labels.length = 0;
        this.colour = WHITE;
        this.alpha = OPAQUE;
    }

    /** The shapes said next are drawn in this colour (0xRRGGBB) and alpha. */
    use(colour : number, alpha : number = OPAQUE) : DebugShapeList {
        this.colour = colour;
        this.alpha = alpha;
        return this;
    }

    circle(x : number, y : number, radius : number) : void {
        this.add(DebugShapeKind.CIRCLE, x, y, radius, 0, 0);
    }

    dot(x : number, y : number, radius : number) : void {
        this.add(DebugShapeKind.DOT, x, y, radius, 0, 0);
    }

    box(left : number, top : number, width : number, height : number) : void {
        this.add(DebugShapeKind.BOX, left, top, width, height, 0);
    }

    line(fromX : number, fromY : number, toX : number, toY : number) : void {
        this.add(DebugShapeKind.LINE, fromX, fromY, toX, toY, 0);
    }

    cone(x : number, y : number, radius : number, fromAngle : number, toAngle : number) : void {
        this.add(DebugShapeKind.CONE, x, y, radius, fromAngle, toAngle);
    }

    marker(x : number, y : number, size : number) : void {
        this.add(DebugShapeKind.MARKER, x, y, size, 0, 0);
    }

    label(x : number, y : number, words : string) : void {
        this.labels.push(words);
        this.add(DebugShapeKind.LABEL, x, y, this.labels.length - 1, 0, 0);
    }

    /** Shape `i`'s number at `at`. */
    numberAt(i : i32, at : DebugShapeAt) : number {
        return this.numbers[i * DEBUG_SHAPE_STRIDE + at];
    }

    private add(kind : DebugShapeKind, a : number, b : number, c : number, d : number, e : number) : void {
        const offset = this.count * DEBUG_SHAPE_STRIDE;
        if (offset + DEBUG_SHAPE_STRIDE > this.numbers.length) {
            const grown = new Float64Array(this.numbers.length * 2);
            grown.set(this.numbers);
            this.numbers = grown;
        }
        const numbers = this.numbers;
        numbers[offset + DebugShapeAt.KIND] = kind;
        numbers[offset + DebugShapeAt.COLOUR] = this.colour;
        numbers[offset + DebugShapeAt.ALPHA] = this.alpha;
        numbers[offset + DebugShapeAt.A] = a;
        numbers[offset + DebugShapeAt.B] = b;
        numbers[offset + DebugShapeAt.C] = c;
        numbers[offset + DebugShapeAt.D] = d;
        numbers[offset + DebugShapeAt.E] = e;
        this.count++;
    }
}
