import { describe, expect, it } from 'vitest';
import { pictureRequest, requestText } from './PictureRequest';

describe("a request's text", () => {
    it('is the same for equal requests, whatever order their fields were written in', () => {
        const a = pictureRequest('glow', [{ size: 64, rgb: '255, 0, 0' }, [1, 2]]);
        const b = pictureRequest('glow', [{ rgb: '255, 0, 0', size: 64 }, [1, 2]]);
        expect(requestText(a)).toBe(requestText(b));
        expect(requestText({ args: [1], art: 'x' })).toBe(requestText({ art: 'x', args: [1] }));
    });

    it('differs for different art or arguments', () => {
        const texts = [
            pictureRequest('glow', [1]), pictureRequest('glows', [1]), pictureRequest('glow', ['1']), pictureRequest('glow', [1, null]),
            pictureRequest('glow', [[1]]), pictureRequest('glow', [true]), pictureRequest('glow', [{ a: 1 }]), pictureRequest('glow', [{ a: '1' }]),
        ].map(requestText);
        expect(new Set(texts).size).toBe(texts.length);
    });

    it('carries a nested request as an argument', () => {
        const face = pictureRequest('sprite', [12]);
        const text = requestText(pictureRequest('circled-face', [{ key: 'bubu-0', request: face }, 22]));
        expect(text).toBe('{"args":[{"key":"bubu-0","request":{"args":[12],"art":"sprite"}},22],"art":"circled-face"}');
        expect(JSON.parse(text)).toEqual({ art: 'circled-face', args: [{ key: 'bubu-0', request: face }, 22] });
    });
});
