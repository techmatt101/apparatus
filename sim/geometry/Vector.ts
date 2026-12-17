import { IVector } from '../../contract/world/IVector';

/** A position that something else can move (a Route, stepTowards). */
export interface Movable {
    readonly x : number;
    readonly y : number;
    set(x : number, y : number) : void;
}

export class Vector implements IVector, Movable {
    x : number;
    y : number;

    static From(other : IVector) : Vector {
        return new Vector(other.x, other.y);
    }

    constructor(x : number, y : number) {
        this.x = x;
        this.y = y;
    }

    traject(speed : number, direction : number) : void {
        this.x += speed * Math.cos(direction);
        this.y += speed * Math.sin(direction);
    }

    reverse() : Vector {
        this.x = -this.x;
        this.y = -this.y;

        return this;
    }

    offset(offset : IVector) : Vector {
        this.x += offset.x;
        this.y += offset.y;
        return this;
    }

    scale(n : number) : Vector {
        this.x *= n;
        this.y *= n;

        return this;
    }

    min(other : IVector) : Vector {
        this.x = Math.min(this.x, other.x);
        this.y = Math.min(this.y, other.y);

        return this;
    }

    max(other : IVector) : Vector {
        this.x = Math.max(this.x, other.x);
        this.y = Math.max(this.y, other.y);

        return this;
    }

    equal(other : IVector) : boolean {
        return (other.x === this.x && other.y === this.y);
    }

    set(x : number, y : number) : void {
        this.x = x;
        this.y = y;
    }

    copy(other : IVector) : Vector {
        this.x = other.x;
        this.y = other.y;
        return this;
    }

    reset() : void {
        this.x = 0;
        this.y = 0;
    }

    add(other : IVector) : Vector {
        this.x += other.x;
        this.y += other.y;

        return this;
    }

    sub(other : IVector) : Vector {
        this.x -= other.x;
        this.y -= other.y;

        return this;
    }

    multiply(other : IVector) : Vector {
        this.x *= other.x;
        this.y *= other.y;

        return this;
    }

    divide(other : IVector) : Vector {
        this.x /= other.x;
        this.y /= other.y;

        return this;
    }

    floor() : void {
        this.x = Math.floor(this.x);
        this.y = Math.floor(this.y);
    }

    clamp(min : IVector, max : IVector) : Vector {
        this.x = Math.min(Math.max(this.x, min.x), max.x);
        this.y = Math.min(Math.max(this.y, min.y), max.y);

        return this;
    }

    normalize() : Vector {
        const d = this.len();
        if (d > 0) {
            this.x = this.x / d;
            this.y = this.y / d;
        }
        return this;
    }

    dot(other : IVector) : number {
        return this.x * other.x + this.y * other.y;
    }

    len() : number {
        return Math.sqrt(this.dot(this));
    }

    /** How far it is to `other`, by `Math.hypot` (which can differ in the last place from `sub(...).len()`). */
    distanceTo(other : IVector) : number {
        return Math.hypot(other.x - this.x, other.y - this.y);
    }
}
