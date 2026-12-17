// fails: asc. A parameter or local named `of` (and other words asc's parser treats as keywords there): rename it.
function state(of : i32) : i32 {
    return of * 2;
}

export function keywordName() : i32 {
    return state(3);
}
