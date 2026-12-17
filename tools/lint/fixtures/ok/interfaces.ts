// Interfaces implemented by classes: one class implementing two, calls through the interface, an
// interface as a field and parameter type, an array of them.
interface Sized {
    size() : f64;
}

interface Named {
    name() : string;
}

class Cake implements Sized, Named {
    size() : f64 {
        return 3;
    }

    name() : string {
        return 'cake';
    }
}

class Tower implements Sized {
    size() : f64 {
        return 10;
    }
}

class Holder {
    held : Sized;

    constructor(held : Sized) {
        this.held = held;
    }
}

function total(things : Sized[]) : f64 {
    let sum : f64 = 0;
    for (let i = 0; i < things.length; i++) sum += things[i].size();
    return sum;
}

function nameOf(named : Named) : string {
    return named.name();
}

export function callThroughInterface() : f64 {
    const things : Sized[] = [new Cake(), new Tower(), new Cake()];
    return total(things) + new Holder(new Tower()).held.size();
}

export function twoInterfaces() : string {
    return nameOf(new Cake());
}
