/** A point on the screen (css pixels, from the canvas's top left): where the pointer is, where a thumb came down. */
export class ScreenPoint {
    x : number;
    y : number;

    constructor(x = 0, y = 0) {
        this.x = x;
        this.y = y;
    }

    set(x : number, y : number) {
        this.x = x;
        this.y = y;
        return this;
    }

    equals(other : ScreenPoint) {
        return this.x === other.x && this.y === other.y;
    }

    copy(other : ScreenPoint) {
        return this.set(other.x, other.y);
    }
}
