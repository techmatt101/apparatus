// fails: asc. An arrow function that reads `this` captures it: a listener class given the owner.
class Owner {
    count : f64 = 1;

    make() : () => f64 {
        return () : f64 => this.count;
    }
}

export function capturingThis() : f64 {
    return new Owner().make()();
}
