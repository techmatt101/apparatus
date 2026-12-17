// The dialect's own runtime prelude, in place of assemblyscript/std/portable/index.js: defines only
// what dialect.d.ts (beside it) declares, as JavaScript's conversions. It touches nothing else (no
// Array.prototype.sort, no Math). Loaded before any dialect module runs as JavaScript: first in
// app/main.ts, and by vitest as a setup file; asc never sees it (it has these names built in).
const scope = globalThis as unknown as Record<string, unknown>;

if (scope.ASC_TARGET === undefined) {
    scope.ASC_TARGET = 0;
    // Wrapped to 32 bits as `| 0` does, which Math.trunc doesn't.
    // oxlint-disable-next-line unicorn/prefer-math-trunc
    scope.i32 = (value : number) => value | 0;
    scope.u32 = (value : number) => value >>> 0;
    scope.f64 = (value : number) => +value;
    scope.bool = (value : unknown) => !!value;
    scope.unchecked = <T>(value : T) => value;
    scope.changetype = <T>(value : T) => value;
}

export {};
