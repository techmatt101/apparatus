/**
 * Shares and curves on them. A share is 0 to 1; the curves take one and don't clamp it, so a caller
 * whose share may stray outside 0..1 clamps it first (`smoothstep(clamp01(x))`).
 */

/** `value` held to 0..1 (NaN stays NaN, and -0 comes out 0). */
export const clamp01 = (value : number) : number => Math.min(Math.max(value, 0), 1);

/** From `from` to `to` by `t`: `from` at 0, `to` at 1, and on past them outside 0..1. */
export const lerp = (from : number, to : number, t : number) : number => from + (to - from) * t;

/** How far `time` is through the span from `from` to `to`, 0 to 1. */
export const through = (time : number, from : number, to : number) : number => clamp01((time - from) / (to - from));

/** Fast, then slowing to a stop: a quadratic. */
export const easeOutQuad = (p : number) : number => 1 - (1 - p) * (1 - p);

/** Fast, then slowing to a stop, harder than `easeOutQuad`: a cubic. */
export const easeOutCubic = (p : number) : number => 1 - (1 - p) ** 3;

/** Slow in, slow out: flat at 0 and at 1. */
export const smoothstep = (p : number) : number => p * p * (3 - 2 * p);
