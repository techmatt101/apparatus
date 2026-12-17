import { Wire } from '../../../contract/host/Wire';
import { SaveKind, SaveValue } from '../../save/SaveWriter';

/**
 * The module's side of the wire (see Wire): every number and flag into one list (kept from use to use, which the page
 * reads where it lies), every text into another, for the page to read back in order (`app/wasm/WireReader.ts`). A
 * saved value goes on it walked depth first, each value's SaveKind then what it holds, for the page to write as the
 * JSON text the device keeps.
 */
export class WireWriter extends Wire {
    /** The numbers written, the first `length` of them this time's. */
    numbers : Float64Array = new Float64Array(256);
    length : i32 = 0;
    readonly texts : string[] = [];

    isReading() : bool {
        return false;
    }

    num(value : f64) : f64 {
        this.put(value);
        return value;
    }

    flag(value : bool) : bool {
        this.put(value ? 1 : 0);
        return value;
    }

    private put(value : f64) : void {
        if (this.length === this.numbers.length) {
            const grown = new Float64Array(this.numbers.length * 2);
            grown.set(this.numbers);
            this.numbers = grown;
        }
        this.numbers[this.length] = value;
        this.length++;
    }

    text(value : string) : string {
        this.texts.push(value);
        return value;
    }

    count(length : i32) : i32 {
        this.put(length);
        return length;
    }

    /** A saved value, walked depth first: its kind, then its fields (each name, then its value), its items, or its number, text or flag. */
    save(value : SaveValue) : void {
        this.put(value.kind);
        switch (value.kind) {
            case SaveKind.OBJECT:
                this.put(value.keys.length);
                for (let i = 0; i < value.keys.length; i++) {
                    this.texts.push(value.keys[i]);
                    this.save(value.items[i]);
                }
                break;
            case SaveKind.ARRAY:
                this.put(value.items.length);
                for (let i = 0; i < value.items.length; i++) this.save(value.items[i]);
                break;
            case SaveKind.NUMBER:
                this.put(value.number);
                break;
            case SaveKind.STRING:
                this.texts.push(value.text);
                break;
            case SaveKind.BOOL:
                this.put(value.flag ? 1 : 0);
                break;
            default:
                break;
        }
    }

    clear() : void {
        this.length = 0;
        this.texts.length = 0;
    }
}
