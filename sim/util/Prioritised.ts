/** Something kept in priority order (see Prioritised): lowest number first. */
export abstract class HasPriority {
    readonly priority : number;

    constructor(priority : number) {
        this.priority = priority;
    }
}

/**
 * Things kept in priority order, lowest number first (so an enum read top to bottom is the order they
 * come in). Equal priorities keep the order they were added in.
 *
 * Adding or removing while walking through them doesn't change the walk under way: it carries on over
 * the things as they were, and the change shows from the next walk. Walking allocates no copy.
 */
export class Prioritised<T extends HasPriority> {
    /** Never changed in place: each add or remove puts a new array here, so a walk under way keeps the old one. */
    private list : T[] = [];

    /** Walk it as `const items = p.items; for (let i = 0; i < items.length; i++)`. Never change it. */
    get items() : T[] {
        return this.list;
    }

    /** Puts it after everything with the same priority or less, and before everything with more. */
    add(item : T) : void {
        const items = this.list;
        let index = items.length;
        while (index > 0 && items[index - 1].priority > item.priority) index--;
        const next = items.slice(0, index);
        next.push(item);
        for (let i = index; i < items.length; i++) next.push(items[i]);
        this.list = next;
    }

    /** Takes it out (the first time it was added, if more than once). Does nothing if it isn't here. */
    remove(item : T) : void {
        const index = this.list.indexOf(item);
        if (index === -1) return;
        const next = this.list.slice();
        next.splice(index, 1);
        this.list = next;
    }
}
