/**
 * The page's web fonts, for the paint worker, which has none of its own: it's told the address of the stylesheet the page
 * links (Google Fonts' `css2`), fetches it, makes a `FontFace` from each `@font-face` block (its family, weight, style,
 * `unicode-range` and `src`), adds each to its own font set, and loads the faces a picture of the game's words can need
 * (those covering Latin and Latin Extended-A) before it paints anything. Text drawn while a face isn't loaded is drawn
 * in the fallback, as on the page. If the stylesheet can't be had (offline), everything is painted in the fallback, as
 * the page's own text would be. A face that loads only after the wait has given up is told (`onLate`), so what was
 * painted in the fallback can be painted again.
 */

/** One `@font-face` block, as plain data. */
export interface FontFaceRule {
    readonly family : string;
    readonly style : string;
    readonly weight : string;
    readonly unicodeRange : string;
    readonly url : string;
}

/** What the worker needs to load fonts: its font set, a way to fetch, and a clock. */
export interface FontPlace {
    readonly fonts : { add(face : FontFace) : unknown };
    fetch(url : string) : Promise<{ ok : boolean; text() : Promise<string> }>;
    makeFace(family : string, source : string, descriptors : FontFaceDescriptors) : FontFace;
    later(run : () => void, ms : number) : void;
}

/** How long the worker waits for its fonts before it paints in the fallback anyway (ms). */
export const FONT_WAIT_MS = 4000;

/** The code points a face must cover some of to be loaded at the start: Latin and Latin Extended-A. */
const WANTED_FROM = 0x20;
const WANTED_TO = 0x17f;

/** Every `@font-face` block of a stylesheet, with what's needed to make it. Blocks missing a family or a url are left out. */
export function fontFaceRules(css : string) : FontFaceRule[] {
    const rules : FontFaceRule[] = [];
    for (const block of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
        const body = block[1];
        const field = (name : string) => new RegExp(`${name}\\s*:\\s*([^;]+);?`).exec(body)?.[1].trim() ?? '';
        const family = field('font-family').replace(/^['"]|['"]$/g, '');
        const url = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(field('src'))?.[1] ?? '';
        if (family === '' || url === '') continue;
        rules.push({ family, style: field('font-style') || 'normal', weight: field('font-weight') || '400', unicodeRange: field('unicode-range'), url });
    }
    return rules;
}

/** Whether a `unicode-range` (empty: everything) covers any of the code points the game's words are written in. */
export function coversWanted(unicodeRange : string) : boolean {
    if (unicodeRange === '') return true;
    for (const part of unicodeRange.split(',')) {
        const range = /U\+([0-9A-F?]+)(?:-([0-9A-F]+))?/i.exec(part.trim());
        if (range === null) continue;
        const from = Number.parseInt(range[1].replace(/\?/g, '0'), 16), to = range[2] !== undefined ? Number.parseInt(range[2], 16) : Number.parseInt(range[1].replace(/\?/g, 'F'), 16);
        if (from <= WANTED_TO && to >= WANTED_FROM) return true;
    }
    return false;
}

/**
 * Adds the stylesheet's faces to the worker's fonts and loads those the game's words need. Resolves once they've loaded,
 * failed, or `FONT_WAIT_MS` has gone by: true if every one loaded in time (so words are painted in the game's fonts, and
 * what's painted can be stored), false otherwise. `onLate` is called once if any finished loading only after the wait.
 */
export async function loadFonts(stylesheet : string, place : FontPlace, onLate : () => void) : Promise<boolean> {
    let css : string;
    try {
        const response = await place.fetch(stylesheet);
        if (!response.ok) throw new Error('not ok');
        css = await response.text();
    } catch {
        console.warn(`The paint worker couldn't fetch the page's fonts (${stylesheet}): it paints words in the fallback`);
        return false;
    }
    const loads : Promise<unknown>[] = [];
    for (const rule of fontFaceRules(css)) {
        const descriptors : FontFaceDescriptors = { style: rule.style, weight: rule.weight };
        if (rule.unicodeRange !== '') descriptors.unicodeRange = rule.unicodeRange;
        const face = place.makeFace(rule.family, `url(${rule.url})`, descriptors);
        place.fonts.add(face);
        if (coversWanted(rule.unicodeRange)) loads.push(face.load().then(() => true, () => false));
    }
    let isDone = false, isWhole = false;
    const all = Promise.all(loads).then((loaded) => {
        isDone = true;
        isWhole = loaded.every((isLoaded) => isLoaded);
    });
    await Promise.race([all, new Promise<void>((resolve) => place.later(resolve, FONT_WAIT_MS))]);
    // Gave up waiting: whatever is painted meanwhile is in the fallback, so say when the faces do come.
    if (!isDone) void all.then(onLate);
    return isWhole;
}
