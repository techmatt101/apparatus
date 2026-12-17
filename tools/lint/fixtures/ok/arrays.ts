// Array literals and methods with non-capturing arrow functions.
class Item {
    weight : f64;

    constructor(weight : f64) {
        this.weight = weight;
    }
}

export function numberLiterals() : f64 {
    const numbers : f64[] = [3, 1, 2];
    const ints : i32[] = [7, 8];
    return numbers[0] + f64(ints[1]) + f64(numbers.length);
}

export function classLiterals() : f64 {
    const items : Item[] = [new Item(2), new Item(5)];
    return items[1].weight;
}

export function sortWithComparator() : string {
    const numbers : f64[] = [3, 1, 10, 2];
    numbers.sort((a : f64, b : f64) : i32 => i32(a - b));
    return numbers.join(',');
}

export function sortClassesWithComparator() : f64 {
    const items : Item[] = [new Item(3), new Item(1), new Item(2)];
    items.sort((a : Item, b : Item) : i32 => a.weight < b.weight ? -1 : a.weight > b.weight ? 1 : 0);
    return items[0].weight * 100 + items[1].weight * 10 + items[2].weight;
}

export function mapAndFilter() : string {
    const numbers : f64[] = [1, 2, 3, 4];
    const doubled = numbers.map<f64>((n : f64) : f64 => n * 2);
    const evens = numbers.filter((n : f64) : bool => n % 2 === 0);
    return doubled.join(',') + ';' + evens.join(',');
}

export function findIndexAndSome() : i32 {
    const numbers : f64[] = [1, 2, 3, 4];
    const index = numbers.findIndex((n : f64) : bool => n > 2);
    const any = numbers.some((n : f64) : bool => n > 3);
    return index * 10 + (any ? 1 : 0);
}

export function indexOfAndIncludes() : i32 {
    const items : Item[] = [new Item(2), new Item(5)];
    const second = items[1];
    const stranger = new Item(5);
    const numbers : f64[] = [1, 2, 3];
    return items.indexOf(second) * 1000 + (items.includes(stranger) ? 100 : 0) + numbers.indexOf(3) * 10 + (numbers.includes(9) ? 1 : 0);
}

export function spliceSliceFill() : string {
    const numbers : f64[] = [1, 2, 3, 4, 5];
    const removed = numbers.splice(1, 2);
    const copy = numbers.slice(1);
    const filled = new Array<f64>(3).fill(7);
    return numbers.join(',') + ';' + removed.join(',') + ';' + copy.join(',') + ';' + filled.join(',');
}

export function pushPopShiftLength() : f64 {
    const numbers : f64[] = [];
    numbers.push(1);
    numbers.push(2);
    numbers.push(3);
    const popped = numbers.pop()!;
    const shifted = numbers.shift()!;
    numbers.unshift(9);
    numbers.length = 1;
    return popped * 100 + shifted * 10 + numbers[0] + f64(numbers.length) * 1000;
}

export function reverseAndConcat() : string {
    const a : f64[] = [1, 2];
    const b : f64[] = [3];
    const c = a.concat(b);
    c.reverse();
    return c.join('-');
}

export function stringArrayJoin() : string {
    const words : string[] = ['a', 'b'];
    words.push('c');
    return words.join('+');
}
