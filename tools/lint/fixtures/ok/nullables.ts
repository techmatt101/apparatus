// `T | null`: narrowing a local copy, and `!` after a check on the field.
class Node {
    value : f64;
    next : Node | null = null;

    constructor(value : f64) {
        this.value = value;
    }

    /** Copied to a local first. */
    nextValueByLocal() : f64 {
        const next = this.next;
        if (next !== null) return next.value;
        return -1;
    }

    nextValueByBang() : f64 {
        return this.next !== null ? this.next!.value : -1;
    }
}

function chain() : Node {
    const a = new Node(1);
    a.next = new Node(2);
    return a;
}

export function localNarrowing() : f64 {
    const a = chain();
    return a.nextValueByLocal() * 100 + new Node(5).nextValueByLocal();
}

export function nonNullAssertion() : f64 {
    return chain().nextValueByBang();
}
