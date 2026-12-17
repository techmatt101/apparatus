// fails: asc. A function declared inside a function that reads the outer function's parameters or locals.
function outer(base : f64) : f64 {
    function inner(x : f64) : f64 {
        return x * base;
    }
    return inner(3);
}

export function nested() : f64 {
    return outer(2);
}
