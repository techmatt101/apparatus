/** How many items each first run is sorted by insertion before the runs are merged. */
const RUN : i32 = 16;

/**
 * Sorts `items` in place by `order` (a sign: below zero puts `a` first) and returns them, keeping items it
 * calls equal in the order they came: what JavaScript's own sort does (stable since ES2019), and the same in
 * both builds. The game never calls `Array.sort` itself: asc's is not stable past 48 items (when one run of
 * its merge is used up it takes the later of two equal items first), so the TypeScript and the WebAssembly
 * would draw, search and pick in different orders. Insertion sort in short runs, then merges, each skipped
 * where the runs are already in order, so a list sorted last step costs one pass.
 */
export function sortStably<T>(items : T[], order : (a : T, b : T) => i32) : T[] {
    return sortWith(items, order, []);
}

/**
 * Sorts as `sortStably` does, keeping the merge's second list from sort to sort instead of making one each time: for a
 * list sorted every step (the draw order), which would otherwise leave a list's worth of garbage a step. A sort started
 * from inside another's comparison (it never is, but nothing stops it) gets a list of its own.
 */
export class StableSorter<T> {
    private kept : T[] = [];
    private isSorting : boolean = false;

    sort(items : T[], order : (a : T, b : T) => i32) : T[] {
        if (this.isSorting) return sortWith(items, order, []);
        this.isSorting = true;
        const sorted = sortWith(items, order, this.kept);
        this.isSorting = false;
        return sorted;
    }
}

/** The sort itself, merging through `to` (any length: it's filled to the items' count before it's read; it holds the items until it's used again). */
function sortWith<T>(items : T[], order : (a : T, b : T) => i32, to : T[]) : T[] {
    const count : i32 = items.length;
    if (count < 2) return items;
    for (let start : i32 = 0; start < count; start += RUN) {
        const end : i32 = start + RUN < count ? start + RUN : count;
        for (let i : i32 = start + 1; i < end; i++) {
            const item = items[i];
            let j : i32 = i - 1;
            while (j >= start && order(items[j], item) > 0) {
                items[j + 1] = items[j];
                j--;
            }
            items[j + 1] = item;
        }
    }
    if (count <= RUN) return items;
    let from : T[] = items;
    // The second list as long as the items, each place filled (what was there before is written over in the first merge).
    for (let i : i32 = 0; i < count; i++) {
        if (i < to.length) to[i] = items[i];
        else to.push(items[i]);
    }
    to.length = count;
    for (let width : i32 = RUN; width < count; width *= 2) {
        for (let left : i32 = 0; left < count; left += 2 * width) {
            const middle : i32 = left + width < count ? left + width : count;
            const right : i32 = left + 2 * width < count ? left + 2 * width : count;
            let i : i32 = left;
            let j : i32 = middle;
            let k : i32 = left;
            // Already in order across the join: copied straight over.
            if (middle < right && order(from[middle - 1], from[middle]) > 0) {
                while (i < middle && j < right) {
                    if (order(from[j], from[i]) < 0) {
                        to[k++] = from[j++];
                    } else {
                        to[k++] = from[i++];
                    }
                }
            }
            while (i < middle) to[k++] = from[i++];
            while (j < right) to[k++] = from[j++];
        }
        const sorted = to;
        to = from;
        from = sorted;
    }
    if (from !== items) {
        for (let i : i32 = 0; i < count; i++) items[i] = from[i];
    }
    return items;
}
