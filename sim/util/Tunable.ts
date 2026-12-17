/** Scales a Tunable while its reason holds, asked afresh each time it's read: 1 for "not now". No side effects. */
export abstract class Scale {
    abstract by() : number;
}

/**
 * A number its owner reads when it needs it; others scale it while their reason holds (a friend
 * about, a coffee drunk). The owner never knows who.
 */
export class Tunable {
    readonly base : number;
    private scales : Scale[] = [];

    constructor(base : number) {
        this.base = base;
    }

    scale(scale : Scale) : void {
        const next = this.scales.slice();
        next.push(scale);
        this.scales = next;
    }

    /** Stops it scaling. */
    unscale(scale : Scale) : void {
        const index = this.scales.indexOf(scale);
        if (index === -1) return;
        const next = this.scales.slice();
        next.splice(index, 1);
        this.scales = next;
    }

    /** The base times every scale, multiplied on one at a time in the order they were added (so the same numbers always give the same float). */
    get value() : number {
        const scales = this.scales;
        let value = this.base;
        for (let i = 0; i < scales.length; i++) value *= scales[i].by();
        return value;
    }
}
