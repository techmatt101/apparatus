import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { repaintSprites, sprite } from './spriteCache';
import { keepCountOfPainted, letPaintedGo, Texture, type TextureSource } from './Texture';
import { trackingDocument } from '../testing/fakeCanvas';

describe("a texture's version", () => {
    beforeEach(() => {
        vi.stubGlobal('document', trackingDocument);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('moves on when its picture is replaced or painted over in place, and only then', () => {
        const picture = { width: 2, height: 2 } as unknown as TextureSource;
        const texture = new Texture(picture, 1, 1);
        expect(texture.version).toBe(0);
        expect(texture.footY).toBe(0.5);
        texture.img = { width: 4, height: 4 } as unknown as TextureSource;
        expect(texture.version).toBe(1);
        expect(texture.sourceWidth).toBe(4);
        texture.repainted();
        expect(texture.version).toBe(2);
    });

    it('moves on for every sprite painted afresh at a new resolution', () => {
        const texture = sprite('texture-version-test', 10, 10, 0, () => {});
        const before = texture.version;
        const picture = texture.img;
        repaintSprites();
        expect(texture.img).not.toBe(picture);
        expect(texture.version).toBe(before + 1);
    });
});

describe('letting painted pictures go', () => {
    beforeEach(() => {
        vi.stubGlobal('document', trackingDocument);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('lets go of every picture painted since it last ran, handing back their canvases, and paints one again if it is asked for', () => {
        const released : unknown[] = [];
        expect(letPaintedGo((canvas) => released.push(canvas))).toBe(0);
        keepCountOfPainted();
        const one = sprite('let-go-one', 10, 10, 0, () => {}), two = sprite('let-go-two', 5, 4, 0, () => {});
        const pictures = [one.img, two.img];
        const bytes = letPaintedGo((canvas) => released.push(canvas));
        expect(released).toEqual(pictures);
        expect(bytes).toBe((pictures[0].width * pictures[0].height + pictures[1].width * pictures[1].height) * 4);
        expect([one.hasPixels, two.hasPixels]).toEqual([false, false]);
        // Asked for again: painted again, and let go of again next time.
        expect(one.img).not.toBe(pictures[0]);
        expect(letPaintedGo((canvas) => released.push(canvas))).toBeGreaterThan(0);
        expect(one.hasPixels).toBe(false);
        expect(letPaintedGo((canvas) => released.push(canvas))).toBe(0);
    });
});
