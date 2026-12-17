import { describe, expect, it } from 'vitest';
import { channels, colourAlpha, colourBlue, colourCss, colourGreen, colourRed, colourRgb, cssColour, cssOf, rgb, rgba } from './colour';

describe('colours as numbers', () => {
    it('packs red, green, blue and an alpha kept to a thousandth, and reads them back', () => {
        const colour = rgba(0x96506e, 0.16);
        expect(colourRgb(colour)).toBe(0x96506e);
        expect([colourRed(colour), colourGreen(colour), colourBlue(colour)]).toEqual([150, 80, 110]);
        expect(colourAlpha(colour)).toBe(0.16);
        expect(colourAlpha(rgb(0xffffff))).toBe(1);
        expect(colourAlpha(rgba(0, 0.0004))).toBe(0);
        expect(colourAlpha(rgba(0, 1.5))).toBe(1);
        expect(channels(150, 80, 110, 0.16)).toBe(colour);
    });

    it('parses every CSS colour form the client writes, the same as made by hand', () => {
        expect(cssColour('#d7f0cb')).toBe(rgb(0xd7f0cb));
        expect(cssColour('#D7F0CB')).toBe(rgb(0xd7f0cb));
        expect(cssColour('#fff')).toBe(rgb(0xffffff));
        expect(cssColour('#f008')).toBe(rgba(0xff0000, 0x88 / 255));
        expect(cssColour('#ff000080')).toBe(rgba(0xff0000, 0x80 / 255));
        expect(cssColour('rgba(150, 80, 110, 0.16)')).toBe(rgba(0x96506e, 0.16));
        expect(cssColour('rgba(150,80,110,.16)')).toBe(rgba(0x96506e, 0.16));
        expect(cssColour('rgb(150 80 110 / 50%)')).toBe(rgba(0x96506e, 0.5));
        expect(cssColour('rgb(150, 80, 110)')).toBe(rgb(0x96506e));
        expect(cssColour('white')).toBe(rgb(0xffffff));
        expect(cssColour('transparent')).toBe(rgba(0, 0));
        expect(() => cssColour('hsl(0, 50%, 50%)')).toThrow(/Not a colour/);
    });

    it('keeps what it parsed: the same string gives the same number without parsing again', () => {
        const text = 'rgba(1, 2, 3, 0.5)';
        expect(cssColour(text)).toBe(cssColour(text));
    });

    it('writes a colour back as a browser serialises a fill style', () => {
        expect(cssOf(0xd7 / 255, 0xf0 / 255, 0xcb / 255, 1)).toBe('#d7f0cb');
        expect(cssOf(150 / 255, 80 / 255, 110 / 255, 0.16)).toBe('rgba(150, 80, 110, 0.16)');
        expect(cssOf(0, 0, 0, 0.1 + 0.2)).toBe('rgba(0, 0, 0, 0.3)');
        expect(colourCss(rgba(0x96506e, 0.16))).toBe('rgba(150, 80, 110, 0.16)');
        expect(colourCss(rgb(0x00000a))).toBe('#00000a');
    });
});
