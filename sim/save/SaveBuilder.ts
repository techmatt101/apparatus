import { SaveKind, SaveValue } from './SaveWriter';

/**
 * A saved value built from outside the WebAssembly module a value at a time, as a host sends in plain data it has
 * read (a device's saved game, parsed from its JSON): an object is `object()`, each field a `key` then its value, then
 * `end()`; an array likewise. The value last finished at the outermost level is `built`, which the game's entry keeps
 * wherever it belongs.
 */
export class SaveBuilder {
    /** The values being built, innermost last, with the key each field waits to go under. */
    private readonly building : SaveValue[] = [];
    private readonly keys : string[] = [];
    /** The last value finished at the outermost level. */
    built : SaveValue = new SaveValue(SaveKind.NULL);

    private put(value : SaveValue) : void {
        const building = this.building;
        if (building.length === 0) {
            this.built = value;
            return;
        }
        const into = building[building.length - 1];
        if (into.kind === SaveKind.OBJECT) into.keys.push(this.keys.pop()!);
        into.items.push(value);
    }

    /** Starts an object: each field a `key` then its value, then `end`. */
    object() : void {
        this.building.push(new SaveValue(SaveKind.OBJECT));
    }

    array() : void {
        this.building.push(new SaveValue(SaveKind.ARRAY));
    }

    key(key : string) : void {
        this.keys.push(key);
    }

    end() : void {
        this.put(this.building.pop()!);
    }

    number(value : f64) : void {
        const saved = new SaveValue(SaveKind.NUMBER);
        saved.number = value;
        this.put(saved);
    }

    string(value : string) : void {
        const saved = new SaveValue(SaveKind.STRING);
        saved.text = value;
        this.put(saved);
    }

    bool(value : bool) : void {
        const saved = new SaveValue(SaveKind.BOOL);
        saved.flag = value;
        this.put(saved);
    }

    null() : void {
        this.put(new SaveValue(SaveKind.NULL));
    }
}
