// fails: asc. `unknown` (today's `save() : unknown`): a writer/reader, or the real type.
export function unknownType() : f64 {
    const value : unknown = 1;
    return value as f64;
}
