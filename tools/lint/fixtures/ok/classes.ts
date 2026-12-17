// `instanceof`, `as` and `<T>` casts up and down a hierarchy, abstract generic classes, a class
// extending a generic abstract base with an enum argument.
export enum CakeKind {
    SPONGE,
    CHOCOLATE,
}

abstract class Animal {
    abstract sound() : i32;

    legs() : i32 {
        return 4;
    }
}

class Cat extends Animal {
    sound() : i32 {
        return 1;
    }

    purr() : i32 {
        return 7;
    }
}

class Bird extends Animal {
    sound() : i32 {
        return 2;
    }

    legs() : i32 {
        return 2;
    }
}

function pick(cat : bool) : Animal {
    return cat ? new Cat() : new Bird();
}

export function virtualCalls() : i32 {
    return pick(true).sound() * 1000 + pick(false).sound() * 100 + pick(true).legs() * 10 + pick(false).legs();
}

export function instanceOf() : i32 {
    const a = pick(true);
    const b = pick(false);
    return (a instanceof Cat ? 1 : 0) + (b instanceof Cat ? 10 : 0) + (b instanceof Bird ? 100 : 0) + (a instanceof Animal ? 1000 : 0);
}

export function downcastWithAs() : i32 {
    const a = pick(true);
    if (a instanceof Cat) return (a as Cat).purr();
    return 0;
}

export function downcastWithAngle() : i32 {
    const a = pick(true);
    return (<Cat>a).purr();
}

export function upcast() : i32 {
    const cat = new Cat();
    const animal = cat as Animal;
    const other = <Animal>cat;
    return animal.sound() + other.sound();
}

abstract class Listener<T> {
    abstract hear(value : T) : void;
}

class CountCakes extends Listener<CakeKind> {
    heard : i32 = 0;

    hear(kind : CakeKind) : void {
        this.heard += kind === CakeKind.CHOCOLATE ? 10 : 1;
    }
}

class Shout<T> {
    private listeners : Listener<T>[] = [];

    on(listener : Listener<T>) : void {
        this.listeners.push(listener);
    }

    emit(value : T) : void {
        for (let i = 0; i < this.listeners.length; i++) this.listeners[i].hear(value);
    }
}

export function genericAbstractBase() : i32 {
    const shout = new Shout<CakeKind>();
    const counter = new CountCakes();
    shout.on(counter);
    shout.emit(CakeKind.SPONGE);
    shout.emit(CakeKind.CHOCOLATE);
    return counter.heard;
}
