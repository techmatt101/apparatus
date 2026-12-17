// fails: tsc. Under asc `map.keys()`/`values()` (and a Set's `values()`) are arrays; in JavaScript they are iterators. Use `keysOf`/`valuesOf` from lib/portable.ts.
export function mapKeys() : string {
    const map = new Map<string, i32>();
    map.set('z', 1);
    const keys = map.keys();
    let out = '';
    for (let i = 0; i < keys.length; i++) out += keys[i];
    return out;
}
