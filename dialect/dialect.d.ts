// The dialect's own ambient types, in place of assemblyscript/std/portable/index.d.ts: just the
// names the dialect uses. asc never reads this file (it is never imported), and has these built in.

declare type bool = boolean;
declare type i32 = number;
declare type u32 = number;
/** A 32-bit float: only as a Float32Array's element (`out[i] = x as f32`), which rounds the same either way. */
declare type f32 = number;
declare type f64 = number;
declare type usize = number;

/** 0 when the file runs as JavaScript, 1 under asc. */
declare const ASC_TARGET : i32;

/** To a 32-bit signed integer, as `x | 0` does. Under asc it saturates instead: in range only. */
declare function i32(value : number | boolean) : i32;
/** To a 32-bit unsigned integer, as `x >>> 0` does. Under asc it saturates instead: in range only. */
declare function u32(value : number | boolean) : u32;
/** To a number. */
declare function f64(value : number | boolean) : f64;
/** To a boolean. */
declare function bool(value : number | boolean) : bool;
/** Leaves out asc's bounds check; nothing in JavaScript. */
declare function unchecked<T>(value : T) : T;
/** Reinterprets a reference (asc); nothing in JavaScript. Only in an ASC_TARGET branch. */
declare function changetype<T>(value : unknown) : T;
