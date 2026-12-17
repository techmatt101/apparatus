// Import forms under `verbatimModuleSyntax: true`: a plain named import of a class used only as a
// type: tsc keeps it as a value import, which is allowed, and asc is happy.
import { Shape, makeShape } from '../lib/importShapesLib';

function area(shape : Shape) : f64 {
    return shape.width * shape.height;
}

export function plainImportUsedAsType() : f64 {
    return area(makeShape(2, 3));
}

