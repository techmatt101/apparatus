// fails: asc. `?.` is not parsed by asc 0.28.20: copy to a local and check `!== null`.
class Node {
    next : Node | null = null;
    value : f64 = 0;

    nudge() : void {
        this.value++;
    }
}

export function optionalChainCall() : f64 {
    const lone = new Node();
    lone.next?.nudge();
    return lone.value;
}
