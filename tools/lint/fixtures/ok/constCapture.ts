// A closure reading a module-level const, or a local `const` with a constant initialiser, compiles under asc
// (the value is inlined, nothing is captured). Not a pattern to rely on: a linter cannot tell it apart.
const FACTOR : f64 = 3;

export function readsModuleConst() : f64 {
    const scale = (x : f64) : f64 => x * FACTOR;
    return scale(2);
}

export function readsLocalConstant() : f64 {
    const by : f64 = 4;
    const scale = (x : f64) : f64 => x * by;
    return scale(2);
}
