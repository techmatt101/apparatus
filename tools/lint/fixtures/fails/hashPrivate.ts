// fails: asc. `#private` fields and methods (the repo has 2,700 of them).
class Counter {
    #count : f64 = 0;

    bump() : f64 {
        this.#count += this.#next();
        return this.#count;
    }

    #next() : f64 {
        return 1;
    }
}

export function hashPrivate() : f64 {
    return new Counter().bump();
}
