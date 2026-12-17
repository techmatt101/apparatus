// Template literals, concatenation, `String(n)`, `n.toString()`, and how numbers print.
export function templateWithStrings() : string {
    const name = 'Bubu';
    const place = 'kitchen';
    return `${name} is in the ${place}`;
}

export function concatenation() : string {
    const name = 'Bubu';
    return name + ' has ' + 'cake';
}

export function integerAsI32() : string {
    const count : i32 = 3;
    return `${count} cakes, ` + count.toString();
}

export function integralF64Template() : string {
    const whole : f64 = 3;
    return `${whole}`;
}

export function integralF64ToString() : string {
    const whole : f64 = 3;
    return whole.toString();
}

export function fractionalF64() : string {
    const tenth : f64 = 0.1 + 0.2;
    return tenth.toString();
}

export function bigF64() : string {
    const big : f64 = 1e21;
    return big.toString();
}

export function smallF64() : string {
    const small : f64 = 1e-7;
    return small.toString();
}

export function negativeZero() : string {
    const zero : f64 = -0;
    return zero.toString();
}

export function stringMethods() : string {
    const s = 'Cake Adventure';
    return s.slice(0, 4).toUpperCase() + s.indexOf('Ad').toString() + s.charAt(5) + (s.startsWith('Cake') ? 'y' : 'n')
        + s.split(' ').length.toString() + s.substring(5) + s.replaceAll('e', 'E');
}

export function stringEquality() : bool {
    const a = 'ca' + 'ke';
    return a === 'cake' && a == 'cake';
}

export function stringCompare() : bool {
    return 'apple' < 'banana';
}

export function charCode() : i32 {
    return 'A'.charCodeAt(0);
}
