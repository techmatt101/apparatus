// Bit operations, `Math.imul`, `>>> 0`, and getting an unsigned 32-bit value out as a number.
export function imulOnI32() : i32 {
    const a : i32 = 0x9e3779b1;
    const b : i32 = 0x85ebca6b;
    return i32(Math.imul(a, b));
}

export function xorShift() : i32 {
    let h : i32 = 0x811c9dc5;
    h ^= h >>> 15;
    h = (h << 5) | (h >>> 27);
    return h & 0x7fffffff;
}

export function unsignedRightShiftOnNegative() : f64 {
    // JavaScript: (-8 >>> 1) is 2147483644. asc: i32 >>> gives the same bits as an i32, which
    // f64() reads as signed: write f64(u32(x >>> 1)) to read them as unsigned on both.
    const x : i32 = -8;
    return f64(u32(x >>> 1));
}

export function toUnsignedNumber() : f64 {
    // `(h >>> 0)` is how JavaScript reads an int as unsigned; asc needs u32() for the same.
    const h : i32 = -1;
    return f64(u32(h));
}

export function unsignedDivision() : f64 {
    const h : i32 = -123456789;
    return f64(u32(h)) / 4294967296;
}

export function shiftsAndMasks() : i32 {
    const x : i32 = 0x12345678;
    return ((x >> 4) & 0xff) | ((x << 8) & 0xff00) | (~x & 0xf0000);
}

export function hexAndBinaryLiterals() : i32 {
    return 0xff + 0b1010 + 0o17;
}

export function clz32() : f64 {
    return Math.clz32(1);
}
