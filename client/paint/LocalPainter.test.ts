import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDocument } from '../testing/fakeCanvas';
import { sprite } from '../render/spriteCache';
import { art } from './artRegistry';
import { pictureRequest } from './PictureRequest';
import { LocalPainter } from './LocalPainter';
import type { PaintAnswer, PiecesAnswer } from './Painter';
import { registerPiecework } from './piecework';
import { paintSheet } from './paintSheet';

beforeEach(() => {
    vi.stubGlobal('document', fakeDocument);
});

afterEach(() => {
    vi.unstubAllGlobals();
});

const paintNothing = () => {};

art('test-local-pair', (n : number) => {
    sprite(`test-local-a-${n}`, 2, 3, 1, paintNothing);
    sprite(`test-local-b-${n}`, 4, 1, 0, paintNothing);
});

registerPiecework('test-local-pieces', (data) => {
    let painted = 0;
    const picture = { width: 5, height: 6 } as HTMLCanvasElement;
    return {
        get isDone() { return painted >= (data as number); },
        get picture() { return picture; },
        paintNext: () => painted++ < (data as number),
        release: () => {},
    };
});

describe('the painter in this thread', () => {
    it('paints piecework whole before askPieces returns, or says why it could not', () => {
        const painter = new LocalPainter(() => {});
        const answers : PiecesAnswer[] = [];
        painter.askPieces({ art: 'test-local-pieces', data: 4 }, 0, (answer) => answers.push(answer));
        painter.askPieces({ art: 'test-local-nowhere', data: 4 }, 0, (answer) => answers.push(answer));
        expect(answers[0]).toMatchObject({ width: 5, height: 6, slices: 1, error: null });
        expect(answers[1]).toMatchObject({ picture: null, error: "No piecework is named 'test-local-nowhere'" });
    });

    it('answers before ask returns, with the sheet and records paintSheet gives', () => {
        const painter = new LocalPainter(() => {});
        let answer : PaintAnswer | null = null;
        const id = painter.ask(pictureRequest('test-local-pair', [1]), 0, (given) => answer = given);
        expect(answer).not.toBeNull();
        expect(answer!.id).toBe(id);
        expect(answer!.error).toBeNull();
        expect([answer!.sheet!.width, answer!.sheet!.height]).toEqual([answer!.width, answer!.height]);
        expect(answer!.pictures).toEqual(paintSheet(pictureRequest('test-local-pair', [1])).pictures);
    });

    it('gives each ask an id of its own', () => {
        const painter = new LocalPainter(() => {});
        const ids = [0, 1, 2].map(() => painter.ask(pictureRequest('test-local-pair', [2]), 0, () => {}));
        expect(new Set(ids).size).toBe(3);
    });

    it('answers a request it cannot paint with the error', () => {
        const painter = new LocalPainter(() => {});
        let answer : PaintAnswer | null = null;
        painter.ask(pictureRequest('test-local-nowhere', []), 0, (given) => answer = given);
        expect(answer).toMatchObject({ sheet: null, pictures: [], error: "No art is named 'test-local-nowhere'" });
    });

    it('sets the resolution with what it was handed', () => {
        const set : number[] = [];
        new LocalPainter((resolution) => set.push(resolution)).setResolution(1.5);
        expect(set).toEqual([1.5]);
    });
});
