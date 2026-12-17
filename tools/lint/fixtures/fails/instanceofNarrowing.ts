// fails: asc. `instanceof` does not narrow under asc: after the check, cast (`(a as Cat).purr()`).
class Animal {
    legs() : i32 {
        return 4;
    }
}

class Cat extends Animal {
    purr() : i32 {
        return 7;
    }
}

export function narrowedByInstanceOf() : i32 {
    const a : Animal = new Cat();
    if (a instanceof Cat) return a.purr();
    return 0;
}
