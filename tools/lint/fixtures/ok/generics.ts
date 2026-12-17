// Generic functions, generic classes, constraints (`T extends Base`).
abstract class HasPriority {
    priority : f64 = 0;
}

class Job extends HasPriority {
    id : i32;

    constructor(id : i32, priority : f64) {
        super();
        this.id = id;
        this.priority = priority;
    }
}

function firstOf<T>(items : T[]) : T {
    return items[0];
}

function lowest<T extends HasPriority>(items : T[]) : T {
    let best = items[0];
    for (let i = 1; i < items.length; i++) if (items[i].priority < best.priority) best = items[i];
    return best;
}

class Box<T> {
    value : T;

    constructor(value : T) {
        this.value = value;
    }
}

export function genericFunction() : f64 {
    const numbers : f64[] = [4, 5];
    return firstOf<f64>(numbers) + firstOf(numbers);
}

export function genericConstraint() : i32 {
    const jobs : Job[] = [new Job(1, 3), new Job(2, -1), new Job(3, 0)];
    return lowest(jobs).id;
}

export function genericClass() : string {
    return new Box<string>('in a box').value + new Box<f64>(2).value.toString();
}
