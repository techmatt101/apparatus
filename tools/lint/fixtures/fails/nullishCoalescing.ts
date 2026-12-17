// fails: asc. `??` is not parsed by asc 0.28.20: write `x !== null ? x : fallback` (copy a field to a local first).
class Node {
    next : Node | null = null;
    value : f64 = 0;
}

export function nullishOnReference() : f64 {
    const lone = new Node();
    const fallback = new Node();
    const got : Node = lone.next ?? fallback;
    return got.value;
}
