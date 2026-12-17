// Typed arrays: Uint8Array, Int32Array, Float32Array, Float64Array: indexing, overflow, fill, subarray, set.
export function uint8Wraps() : i32 {
    const bytes = new Uint8Array(4);
    bytes[0] = 255;
    bytes[1] = 256 & 0xff;
    bytes[0] += 1;
    return bytes[0] * 1000 + bytes[1] + bytes.length * 10;
}

export function int32Store() : i32 {
    const ints = new Int32Array(3);
    ints[0] = -5;
    ints[1] = 0x7fffffff;
    ints.fill(9, 2);
    return ints[0] + ints[2];
}

export function float32Rounds() : f64 {
    const floats = new Float32Array(1);
    floats[0] = 0.1;
    return floats[0];
}

export function float64Keeps() : f64 {
    const floats = new Float64Array(2);
    floats[1] = 0.1;
    return floats[1] + f64(floats.length);
}

export function subarrayAndSet() : f64 {
    const floats = new Float64Array(5);
    for (let i = 0; i < floats.length; i++) floats[i] = f64(i);
    const middle = floats.subarray(1, 4);
    middle[0] = 50;
    const copy = new Float64Array(3);
    copy.set(middle);
    return floats[1] + copy[0] + copy[2] + f64(middle.length) * 1000;
}
