// fails: asc. `import type { X }` (the repo has 1,500 such lines): asc does not parse it. Write `import { X }` (fine under verbatimModuleSyntax: the import stays, harmlessly) or, for a type alias or interface, `import { type X }`.
import type { Shape } from '../lib/importShapesLib';
import { makeShape } from '../lib/importShapesLib';

function area(shape : Shape) : f64 {
    return shape.width * shape.height;
}

export function importType() : f64 {
    return area(makeShape(2, 3));
}
