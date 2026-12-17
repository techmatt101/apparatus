import { describe, expect, it } from 'vitest';
import { Texture } from '../render/Texture';
import type { HeldSource } from '../render/draw/HeldPicture';
import type { SheetPicture } from '../render/SheetPicture';
import type { PaintAnswered, Painter } from './Painter';
import type { PictureRequest } from './PictureRequest';
import { noteUsed, recordPicture } from './pictureRecords';
import { withRequest } from './requestContext';
import { PictureSupply, type PictureTaker } from './PictureSupply';

/** A painter that keeps each ask for the test to answer by hand. */
class HeldPainter implements Painter {
    readonly asks : { id : number; request : PictureRequest; answered : PaintAnswered }[] = [];
    readonly cancelled : number[] = [];
    resolution = 0;
    readonly error = null;
    #nextId = 0;

    ask(request : PictureRequest, _priority : number, answered : PaintAnswered) : number {
        const id = this.#nextId++;
        this.asks.push({ id, request, answered });
        return id;
    }

    askPieces() : number {
        throw new Error('no floors here');
    }

    askImage() : number {
        throw new Error('no images here');
    }

    cancel(id : number) {
        this.cancelled.push(id);
    }

    setResolution(resolution : number) {
        this.resolution = resolution;
    }

    stop() {}

    /** Answers the ask at `at` with a sheet of these keys. */
    answer(at : number, keys : readonly string[]) {
        const ask = this.asks[at];
        const pictures : SheetPicture[] = keys.map((key) => ({ key, width: 10, height: 10, liftY: 0, x: 1, y: 1, pixelWidth: 10, pixelHeight: 10, base: { centreX: 0, lift: 1, halfWidth: 4 }, measures: [], isTransient: false, hasPlane: false }));
        ask.answered({ id: ask.id, sheet: SHEET, planes: null, width: 12, height: 12, pictures, ms: 3, isStored: false, error: null });
    }

    fail(at : number) {
        const ask = this.asks[at];
        ask.answered({ id: ask.id, sheet: null, planes: null, width: 0, height: 0, pictures: [], ms: 0, isStored: false, error: 'broke' });
    }
}

const SHEET = { width: 12, height: 12, close: () => {} } as unknown as ImageBitmap;

/** What the supply hands sheets to: notes the keys taken. */
class Taker implements PictureTaker {
    readonly taken : string[] = [];
    onPicturesLost : ((keys : readonly string[]) => void) | null = null;

    takeSheet(_sheet : HeldSource, pictures : readonly SheetPicture[], done : () => void) {
        for (const picture of pictures) this.taken.push(picture.key);
        done();
    }
}

/** A described texture recorded under `key`, made while answering `request`. */
function described(key : string, request : PictureRequest) : Texture {
    const texture = Texture.described(10, 10, 0, () => {
        throw new Error('never painted here');
    });
    withRequest(request, () => recordPicture(key, texture));
    return texture;
}

function supplied() {
    const painter = new HeldPainter(), taker = new Taker();
    const supply = new PictureSupply(() => painter, taker, { now: () => 0 });
    taker.onPicturesLost = (keys) => supply.lost(keys);
    return { painter, taker, supply };
}

describe('the picture supply', () => {
    it('resolves a wait for some pictures once they have all come, or once one can no longer come', async () => {
        const { painter, supply } = supplied();
        const chair = described('test-chair', { art: 'test-prop', args: [30] });
        const table = described('test-table', { art: 'test-prop', args: [31] });
        let isIn = false;
        void supply.whenReady([chair, table]).then(() => {
            isIn = true;
        });
        expect(painter.asks).toHaveLength(2);
        painter.answer(0, ['test-chair']);
        await Promise.resolve();
        expect(isIn).toBe(false);
        painter.fail(1);
        painter.fail(2);
        await Promise.resolve();
        expect(isIn).toBe(true);
        await supply.whenReady([chair]);
    });

    it('asks for a picture once while it is in flight, and has it ready once its sheet comes', () => {
        const { painter, taker, supply } = supplied();
        const vase = described('test-vase', { art: 'test-prop', args: [1] });
        expect(supply.isReady(vase)).toBe(false);
        expect(supply.isReady(vase)).toBe(false);
        expect(painter.asks).toHaveLength(1);
        painter.answer(0, ['test-vase', 'test-vase-broken']);
        expect(taker.taken).toEqual(['test-vase', 'test-vase-broken']);
        expect(supply.isReady(vase)).toBe(true);
        expect(supply.baseOf(vase)).toEqual({ centreX: 0, lift: 1, halfWidth: 4 });
        expect(supply.counts.arrived).toBe(1);
        expect(supply.counts.pictures).toBe(2);
    });

    it('has a key that came before the page described it ready the moment it does', () => {
        const { painter, supply } = supplied();
        supply.ask({ art: 'test-prop', args: [2] });
        painter.answer(0, ['test-lamp', 'test-lamp-lit']);
        const lit = described('test-lamp-lit', { art: 'test-prop', args: [2] });
        expect(supply.isReady(lit)).toBe(true);
        expect(painter.asks).toHaveLength(1);
    });

    it('asks for the widened request in place of a picture\'s own', () => {
        const painter = new HeldPainter();
        const supply = new PictureSupply(() => painter, new Taker(), { widen: () => ({ art: 'test-group', args: [0] }) });
        supply.isReady(described('test-face', { art: 'test-prop', args: [3] }));
        expect(painter.asks[0].request).toEqual({ art: 'test-group', args: [0] });
    });

    it('asks again for a picture the GPU lost', () => {
        const { painter, taker, supply } = supplied();
        const chair = described('test-chair', { art: 'test-prop', args: [4] });
        supply.isReady(chair);
        painter.answer(0, ['test-chair']);
        taker.onPicturesLost?.(['test-chair']);
        expect(supply.isReady(chair)).toBe(false);
        expect(painter.asks).toHaveLength(2);
        expect(supply.counts.lost).toBe(1);
    });

    it('at a new resolution tells the painter, cancels what is in flight, drops its answer, and has nothing ready', () => {
        const { painter, taker, supply } = supplied();
        const rug = described('test-rug', { art: 'test-prop', args: [5] });
        const bed = described('test-bed', { art: 'test-prop', args: [6] });
        supply.isReady(rug);
        painter.answer(0, ['test-rug']);
        supply.isReady(bed);
        supply.setResolution(3);
        expect(painter.resolution).toBe(3);
        expect(painter.cancelled).toEqual([1]);
        painter.answer(1, ['test-bed']);
        expect(taker.taken).toEqual(['test-rug']);
        expect(supply.isReady(rug)).toBe(false);
        expect(supply.isReady(bed)).toBe(false);
        expect(painter.asks).toHaveLength(4);
    });

    it('asks a failed request once more, then gives it up', () => {
        const { painter, supply } = supplied();
        const clock = described('test-clock', { art: 'test-prop', args: [7] });
        supply.isReady(clock);
        painter.fail(0);
        supply.isReady(clock);
        painter.fail(1);
        supply.isReady(clock);
        expect(painter.asks).toHaveLength(2);
        expect(supply.counts.failed).toBe(2);
    });

    it('gives up on a picture its request did not bring, rather than asking every frame', () => {
        const { painter, supply } = supplied();
        const lamp = described('test-lost-lamp', { art: 'test-prop', args: [8] });
        supply.isReady(lamp);
        painter.answer(0, ['test-something-else']);
        supply.isReady(lamp);
        supply.isReady(lamp);
        expect(painter.asks).toHaveLength(1);
    });

    it('asks for a picture first made with no request by the request that next hands it back', () => {
        const { painter, supply } = supplied();
        // Made outside any request (an image for the page's HTML), then handed back while its sprite's request runs.
        const cake = Texture.described(10, 10, 0, () => {
            throw new Error('never painted here');
        });
        recordPicture('test-orphan-cake', cake, null);
        withRequest({ art: 'test-prop', args: [9] }, () => noteUsed(cake));
        supply.isReady(cake);
        expect(painter.asks.map((ask) => ask.request)).toEqual([{ art: 'test-prop', args: [9] }]);
    });

    it('takes a texture with a canvas of its own as ready, and never asks for it', () => {
        const { painter, supply } = supplied();
        expect(supply.isReady(new Texture({ width: 4, height: 4 } as HTMLCanvasElement, 4, 4))).toBe(true);
        expect(painter.asks).toHaveLength(0);
    });
});
