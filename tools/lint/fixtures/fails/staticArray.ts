// fails: tsc. `StaticArray<T>` is asc-only: the portable types do not declare it. Use `T[]` or a typed array.
export function staticArray() : i32 {
    const fixed = new StaticArray<i32>(3);
    fixed[1] = 4;
    return fixed[1] + fixed.length;
}
