// fails: asc. The inline form `import { type X }` is not parsed by asc either.
import { type ShapeKind } from '../lib/importShapesLib';

export function inlineTypeModifier() : i32 {
    const kind : ShapeKind = 2;
    return kind;
}
