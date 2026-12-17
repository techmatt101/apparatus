// fails: asc. A union other than `T | null`: an abstract base with subclasses, or a class with a kind.
export function union(flag : bool) : f64 {
    const value : f64 | string = flag ? 1 : 'one';
    return flag ? 1 : 0;
}
