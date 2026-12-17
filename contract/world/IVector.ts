export interface IVector {
    x : number;
    y : number;
}

/**
 * A point as a plain record, for one kept or handed on as data (a save, a spot in a log): a literal of
 * it (`{ x, y }` typed Spot) is a plain object, as an IVector literal was.
 */
export class Spot implements IVector {
    x! : number;
    y! : number;
}
