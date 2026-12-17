// `private` fields and methods (TypeScript's keyword, not `#private`).
class Counter {
    private count : f64 = 0;
    private readonly step : f64;

    constructor(step : f64) {
        this.step = step;
    }

    bump() : f64 {
        this.count += this.next();
        return this.count;
    }

    private next() : f64 {
        return this.step;
    }
}

export function privateFieldsAndMethods() : f64 {
    const counter = new Counter(2.5);
    counter.bump();
    return counter.bump();
}
