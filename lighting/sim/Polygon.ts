const FIRST_FLOATS : i32 = 128;

/**
 * A polygon's points at float precision, x then y for each, in a typed array kept and grown (doubling) as needed: cleared and
 * filled again without allocating once it's big enough. The first `floats` numbers of `points` are its own.
 */
export class Polygon {
    points : Float32Array = new Float32Array(FIRST_FLOATS);
    floats : i32 = 0;

    /** How many points it has. */
    get pointCount() : i32 {
        return this.floats >> 1;
    }

    /** No points, its room kept. */
    clear() : void {
        this.floats = 0;
    }

    /** Room for at least `floats` numbers, keeping those it has. */
    reserve(floats : i32) : void {
        if (this.points.length >= floats) return;
        let capacity = this.points.length;
        while (capacity < floats) capacity *= 2;
        const grown = new Float32Array(capacity);
        const points = this.points;
        for (let i = 0; i < this.floats; i++) grown[i] = points[i];
        this.points = grown;
    }

    /** Adds a point after the last, at float precision. */
    add(x : number, y : number) : void {
        this.reserve(this.floats + 2);
        this.points[this.floats++] = x as f32;
        this.points[this.floats++] = y as f32;
    }

    /** Takes another polygon's points in place of its own. */
    copy(other : Polygon) : void {
        this.reserve(other.floats);
        const points = this.points, from = other.points;
        for (let i = 0; i < other.floats; i++) points[i] = from[i];
        this.floats = other.floats;
    }
}
