import { describe, expect, it } from 'vitest';
import { coversWanted, fontFaceRules } from './workerFonts';

/** Two blocks as Google Fonts' css2 writes them: one face's Latin Extended subset, then its Latin one. */
const CSS = `
/* latin-ext */
@font-face {
  font-family: 'Baloo 2';
  font-style: normal;
  font-weight: 800;
  font-display: swap;
  src: url(https://fonts.gstatic.com/s/baloo2/v21/ext.woff2) format('woff2');
  unicode-range: U+0100-02BA, U+02BD-02C5, U+1E00-1E9F;
}
/* devanagari */
@font-face {
  font-family: 'Baloo 2';
  font-style: normal;
  font-weight: 500;
  src: url("https://fonts.gstatic.com/s/baloo2/v21/deva.woff2") format('woff2');
  unicode-range: U+0900-097F, U+1CD0-1CF9;
}
`;

describe("the page's fonts for the paint worker", () => {
    it('reads each @font-face block: its family without quotes, style, weight, range and source', () => {
        expect(fontFaceRules(CSS)).toEqual([
            { family: 'Baloo 2', style: 'normal', weight: '800', unicodeRange: 'U+0100-02BA, U+02BD-02C5, U+1E00-1E9F', url: 'https://fonts.gstatic.com/s/baloo2/v21/ext.woff2' },
            { family: 'Baloo 2', style: 'normal', weight: '500', unicodeRange: 'U+0900-097F, U+1CD0-1CF9', url: 'https://fonts.gstatic.com/s/baloo2/v21/deva.woff2' },
        ]);
    });

    it('loads at the start only the faces covering the Latin letters the game writes in', () => {
        expect(coversWanted('U+0000-00FF, U+0131')).toBe(true);
        expect(coversWanted('U+0100-02BA, U+1E00-1E9F')).toBe(true);
        expect(coversWanted('U+0900-097F, U+1CD0-1CF9')).toBe(false);
        expect(coversWanted('U+04??')).toBe(false);
        expect(coversWanted('')).toBe(true);
    });
});
