import { describe, expect, it } from 'vitest';
import { Listener, Listener0, Signal, Signal0 } from './Signal';

class Heard extends Listener<number> {
    readonly said : string[];
    readonly name : string;

    constructor(said : string[], name : string) {
        super();
        this.said = said;
        this.name = name;
    }

    hear(value : number) {
        this.said.push(`${this.name}${value}`);
    }
}

describe('Signal', () => {
    it('tells every listener in the order they began listening, and not one that stopped', () => {
        const said : string[] = [], signal = new Signal<number>();
        const a = new Heard(said, 'a'), b = new Heard(said, 'b');
        signal.on(a);
        signal.on(b);
        signal.emit(1);
        signal.off(a);
        signal.emit(2);
        expect(said).toEqual(['a1', 'b1', 'b2']);
    });

    it('tells those listening as it began though one stops as another hears, and none that begins as it goes', () => {
        const said : string[] = [], signal = new Signal<number>();
        const late = new Heard(said, 'late'), second = new Heard(said, 'second');
        signal.onClosure((value) => {
            said.push(`first${value}`);
            signal.off(second);
            signal.on(late);
        });
        signal.on(second);
        signal.emit(1);
        signal.emit(2);
        expect(said).toEqual(['first1', 'second1', 'first2', 'late2']);
    });

    it('allocates nothing to emit while no one starts or stops listening', () => {
        const signal = new Signal<number>(), said : string[] = [];
        signal.on(new Heard(said, 'a'));
        const slice = Array.prototype.slice;
        let slices = 0;
        Array.prototype.slice = function (this : unknown[], start? : number, end? : number) {
            slices++;
            return slice.call(this, start, end);
        };
        try {
            signal.emit(1);
        } finally {
            Array.prototype.slice = slice;
        }
        expect(slices).toBe(0);
    });
});

describe('Signal0', () => {
    it('tells those listening as it began, as Signal does', () => {
        const said : string[] = [], signal = new Signal0();
        class Named extends Listener0 {
            hear() {
                said.push('named');
            }
        }
        const named = new Named();
        signal.onClosure(() => {
            said.push('first');
            signal.off(named);
        });
        signal.on(named);
        signal.emit();
        signal.emit();
        expect(said).toEqual(['first', 'named', 'first']);
    });
});
