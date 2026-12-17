/**
 * One side of a record crossing between the game built as WebAssembly and the page: the module writes each
 * field as it is (numbers and flags into one list, texts into another) and the page reads them back in the
 * same order into a fresh record of the same class. A record's fields are walked once, by one function both
 * sides run (`eventWire.ts`): each call gives back the value to keep, the one written or the one read.
 */
export abstract class Wire {
    /** True on the page's side, which builds records from what it reads; false on the module's, which writes them. */
    abstract isReading() : bool;

    abstract num(value : f64) : f64;

    abstract flag(value : bool) : bool;

    abstract text(value : string) : string;

    /** How many items a list has: the list's own length written, or the length read. */
    abstract count(length : i32) : i32;
}

/** A list of texts across the wire: the list itself as written, or a new one read. */
export function wireTexts(wire : Wire, values : string[]) : string[] {
    const count = wire.count(values.length);
    if (!wire.isReading()) {
        for (let i = 0; i < count; i++) wire.text(values[i]);
        return values;
    }
    const read : string[] = [];
    for (let i = 0; i < count; i++) read.push(wire.text(''));
    return read;
}
