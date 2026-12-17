import { Wire } from '../contract/host/Wire';

/** A saved value's kind on the wire, as the module's SaveKind numbers them (`sim/engine/save/SaveWriter.ts`; `WireReader.test.ts` holds them equal). */
export const enum SavedKind {
    OBJECT = 0,
    ARRAY = 1,
    NUMBER = 2,
    STRING = 3,
    BOOL = 4,
}

/**
 * The page's side of the wire (see Wire): reads back, in order, what the module wrote (`sim/host/wasm/WireWriter.ts`),
 * into the records `contract/host/eventWire.ts` builds; and a saved value as the plain data `JSON.stringify` writes
 * the device's text from, the same as the TypeScript host's `saveText` gives.
 */
export class WireReader extends Wire {
    #numbers : Float64Array = new Float64Array(0);
    #texts : string[] = [];
    #at = 0;
    #textAt = 0;

    /** Starts reading what the module last wrote. */
    load(numbers : Float64Array, texts : string[]) : void {
        this.#numbers = numbers;
        this.#texts = texts;
        this.#at = 0;
        this.#textAt = 0;
    }

    isReading() : boolean {
        return true;
    }

    num(_value : number) : number {
        return this.#numbers[this.#at++];
    }

    flag(_value : boolean) : boolean {
        return this.#numbers[this.#at++] !== 0;
    }

    text(_value : string) : string {
        return this.#texts[this.#textAt++];
    }

    count(_length : number) : number {
        return this.#numbers[this.#at++];
    }

    /** A saved value (see WireWriter.save) as plain data. */
    saved() : unknown {
        const kind = this.#numbers[this.#at++];
        switch (kind) {
            case SavedKind.OBJECT: {
                const fields = this.#numbers[this.#at++];
                const object : Record<string, unknown> = {};
                for (let i = 0; i < fields; i++) {
                    const key = this.#texts[this.#textAt++];
                    object[key] = this.saved();
                }
                return object;
            }
            case SavedKind.ARRAY: {
                const items = this.#numbers[this.#at++];
                const array : unknown[] = [];
                for (let i = 0; i < items; i++) array.push(this.saved());
                return array;
            }
            case SavedKind.NUMBER: return this.#numbers[this.#at++];
            case SavedKind.STRING: return this.#texts[this.#textAt++];
            case SavedKind.BOOL: return this.#numbers[this.#at++] !== 0;
            default: return null;
        }
    }

    /** A saved value as the JSON text the device keeps. */
    savedText() : string {
        return JSON.stringify(this.saved());
    }
}
