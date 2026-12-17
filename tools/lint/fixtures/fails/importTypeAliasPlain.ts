// fails: tsc. A type alias (or interface) imported without `type` is refused under `verbatimModuleSyntax: true` (TS1484); asc takes it. A dialect tsconfig with `verbatimModuleSyntax: false` accepts it (test/importElision.test.ts).
import { ShapeKind } from '../lib/importShapesLib';

export function plainImportOfAlias() : i32 {
    const kind : ShapeKind = 2;
    return kind;
}
