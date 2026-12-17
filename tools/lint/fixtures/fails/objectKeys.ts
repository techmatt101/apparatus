// fails: asc. `Object.keys`, `Object.entries`, `Object.assign`: no reflection; walk an array of rows.
class Row {
    x : f64 = 1;
}

export function keys() : i32 {
    return Object.keys(new Row()).length;
}
