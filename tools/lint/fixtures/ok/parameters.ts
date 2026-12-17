// Default parameters (including ones that read earlier parameters) and optional parameters of a
// value type (`x? : f64` works under asc: it is the type's zero when absent).
function scaled(value : f64, by : f64 = 2, plus : f64 = by * 10) : f64 {
    return value * by + plus;
}

function withName(name : string = 'none') : string {
    return name;
}

function optionalNumber(x? : f64) : f64 {
    return x! + 1;
}

export function defaultParameters() : f64 {
    return scaled(1) + scaled(1, 3) + scaled(1, 3, 0);
}

export function defaultStringParameter() : string {
    return withName() + withName('bubu');
}

/** Called with nothing: 0 + 1 under asc, but `undefined + 1` = NaN in JavaScript. Parity breaks. */
export function optionalNumberGiven() : f64 {
    return optionalNumber(4);
}
