// fails: asc. A nullable field is not narrowed by a check on it: copy it to a local first, or write `this.next!` after the check.
class Node {
    value : f64 = 0;
    next : Node | null = null;

    nextValue() : f64 {
        if (this.next !== null) return this.next.value;
        return -1;
    }
}

export function fieldNarrowing() : f64 {
    return new Node().nextValue();
}
