// The Math a game's WebAssembly build uses (`--use Math=EngineMath`, `tools/asc/wasm.ts`), read by asc alone as a
// library file (`--lib tools/asc/lib`): never imported, and never run as JavaScript.
//
// What IEEE 754 makes exact (floor, ceil, trunc, round, sign, abs, min, max, sqrt, imul) is done by WebAssembly's own
// instructions (asc's NativeMath), which give the very bits the browser's Math gives, in every browser. What the
// standard leaves to each engine (sin, cos, tan, asin, atan2, exp, pow, hypot) is the browser's own (asc's JSMath, an
// import), so the build plays exactly as the TypeScript game would in that same browser. Calling into JavaScript for
// a floor or a max cost more than the floor itself, and the rules call them often.
// Not TypeScript as tsc knows it (asc's decorators): left out of the engine's tsconfig.json and its linter.

export namespace EngineMath {
    @lazy export const PI : f64 = 3.141592653589793;
    @lazy export const SQRT2 : f64 = 1.4142135623730951;
    @lazy export const E : f64 = 2.718281828459045;

    @inline export function floor(x : f64) : f64 { return NativeMath.floor(x); }
    @inline export function ceil(x : f64) : f64 { return NativeMath.ceil(x); }
    @inline export function trunc(x : f64) : f64 { return NativeMath.trunc(x); }
    @inline export function round(x : f64) : f64 { return NativeMath.round(x); }
    @inline export function sign(x : f64) : f64 { return NativeMath.sign(x); }
    @inline export function abs(x : f64) : f64 { return NativeMath.abs(x); }
    @inline export function min(a : f64, b : f64) : f64 { return NativeMath.min(a, b); }
    @inline export function max(a : f64, b : f64) : f64 { return NativeMath.max(a, b); }
    @inline export function sqrt(x : f64) : f64 { return NativeMath.sqrt(x); }
    @inline export function imul(a : f64, b : f64) : f64 { return NativeMath.imul(a, b); }

    @inline export function sin(x : f64) : f64 { return JSMath.sin(x); }
    @inline export function cos(x : f64) : f64 { return JSMath.cos(x); }
    @inline export function tan(x : f64) : f64 { return JSMath.tan(x); }
    @inline export function asin(x : f64) : f64 { return JSMath.asin(x); }
    @inline export function atan2(y : f64, x : f64) : f64 { return JSMath.atan2(y, x); }
    @inline export function exp(x : f64) : f64 { return JSMath.exp(x); }
    @inline export function pow(x : f64, y : f64) : f64 { return JSMath.pow(x, y); }
    @inline export function hypot(a : f64, b : f64) : f64 { return JSMath.hypot(a, b); }
}
