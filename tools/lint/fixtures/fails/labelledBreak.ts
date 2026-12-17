// fails: asc. Labelled statements (`outer: for (...) { ... break outer; }`): a flag, or a helper that returns.
export function labelled() : i32 {
    let found = -1;
    outer: for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            if (i * j === 2) {
                found = i * 10 + j;
                break outer;
            }
        }
    }
    return found;
}
