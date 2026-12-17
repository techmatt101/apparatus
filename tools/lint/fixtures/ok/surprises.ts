// Constructs the asc docs list as missing that 0.28.20 compiled, each checked for parity with JavaScript.

// A numeric enum's reverse mapping.
enum Zone {
    HOME,
    CASTLE,
}

export function enumReverseLookup() : string {
    return Zone[Zone.CASTLE];
}

// A static getter.
class Settings {
    static stored : f64 = 2;

    static get doubled() : f64 {
        return Settings.stored * 2;
    }
}

export function staticGetter() : f64 {
    return Settings.doubled;
}

// A field declared in an interface, and a class implementing it with a field.
interface HasSize {
    size : f64;
}

class Cake implements HasSize {
    size : f64 = 3;
}

class Tower implements HasSize {
    size : f64 = 10;
}

export function interfaceField() : f64 {
    const things : HasSize[] = [new Cake(), new Tower()];
    return things[0].size + things[1].size;
}

// Rest parameters.
function sum(...values : f64[]) : f64 {
    let total : f64 = 0;
    for (let i = 0; i < values.length; i++) total += values[i];
    return total;
}

export function restParameters() : f64 {
    return sum(1, 2, 3) + sum() * 10 + sum(5) * 100;
}

// `typeof` on a value of a known type.
export function typeofNumber() : bool {
    const n : f64 = 1;
    return typeof n === 'number';
}

export function typeofString() : bool {
    const s = 'x';
    return typeof s === 'string';
}

// A function declared inside a function that captures nothing.
export function nestedFunctionNoCapture() : f64 {
    function inner(x : f64) : f64 {
        return x * 2;
    }
    return inner(3);
}

// A generic parameter with a default.
class Box<T = f64> {
    value : T;

    constructor(value : T) {
        this.value = value;
    }
}

export function genericDefault() : f64 {
    const box : Box = new Box(2);
    return box.value;
}
