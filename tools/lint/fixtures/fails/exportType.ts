// fails: asc. `export type { X } from` (a re-export of types only).
export type { Shape } from '../lib/importShapesLib';

export function nothing() : f64 {
    return 0;
}
