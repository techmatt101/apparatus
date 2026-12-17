// fails: asc. `try`/`catch`: a `throw` aborts the whole module under asc (see ok/throwAborts.ts); validate before calling.
export function tryCatch() : f64 {
    try {
        throw new Error('no');
    } catch (e) {
        return 1;
    }
}
