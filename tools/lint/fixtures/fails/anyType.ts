// fails: asc. `any`: the real type.
export function anyType() : f64 {
    const value : any = 1;
    return value;
}
