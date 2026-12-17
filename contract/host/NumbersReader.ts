import { Wire } from './Wire';

/**
 * The reading side of a wire that carries numbers and flags only (a chunk made by another instance of the game, see
 * `contract/world/chunkWire.ts`): each read from the list in the order written. Either build reads with it, from what
 * either build wrote (`sim/host/wasm/WireWriter.ts`).
 */
export class NumbersReader extends Wire {
    private numbers : Float64Array = new Float64Array(0);
    private at : i32 = 0;

    /** Reads from the start of these numbers. */
    load(numbers : Float64Array) : NumbersReader {
        this.numbers = numbers;
        this.at = 0;
        return this;
    }

    /** Whether every number has been read. */
    get isDone() : bool {
        return this.at >= this.numbers.length;
    }

    isReading() : bool {
        return true;
    }

    num(value : f64) : f64 {
        const read = this.numbers[this.at];
        this.at++;
        return read;
    }

    flag(value : bool) : bool {
        return this.num(0) !== 0;
    }

    /** Never a text on this wire: none is read. */
    text(value : string) : string {
        return '';
    }

    count(length : i32) : i32 {
        return i32(this.num(0));
    }
}
