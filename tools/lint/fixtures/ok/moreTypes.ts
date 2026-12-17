// More of today's spellings: `protected`, `readonly T[]` as a type, a class's static readonly table,
// `boolean`/`number` as type names, `void` arrow bodies, the comma in for headers.
class Base {
    protected count : f64 = 2;
}

class Child extends Base {
    doubled() : f64 {
        return this.count * 2;
    }
}

function total(values : readonly f64[]) : f64 {
    let sum : f64 = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    return sum;
}

class Table {
    static readonly WEIGHTS : f64[] = [1, 2, 3];
}

export function protectedField() : f64 {
    return new Child().doubled();
}

export function readonlyArrayParameter() : f64 {
    const values : f64[] = [1, 2, 3.5];
    return total(values);
}

export function staticTable() : f64 {
    return Table.WEIGHTS[2];
}

export function booleanAndNumberNames() : boolean {
    const n : number = 3;
    const b : boolean = n > 2;
    return b;
}

export function twoCounters() : i32 {
    let sum = 0;
    for (let i = 0, j = 10; i < j; i++, j--) sum += j - i;
    return sum;
}

export function whileAndDoWhile() : i32 {
    let n = 0;
    while (n < 5) n++;
    do {
        n += 10;
    } while (n < 30);
    return n;
}

export function ternaryChains() : i32 {
    const x : f64 = 0.4;
    return x < 0.2 ? 1 : x < 0.5 ? 2 : 3;
}

export function arrayMethodsMore() : string {
    const numbers : i32[] = [3, 1, 4, 1, 5];
    numbers.forEach((n : i32) : void => {
        n;
    });
    const total = numbers.reduce<i32>((acc : i32, n : i32) : i32 => acc + n, 0);
    const allPositive = numbers.every((n : i32) : bool => n > 0);
    return total.toString() + (allPositive ? 'y' : 'n') + numbers.lastIndexOf(1).toString() + numbers.join('');
}
