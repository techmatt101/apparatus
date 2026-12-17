import type { Texture } from '../render/Texture';
import type { Painter } from './Painter';
import { requestText } from './PictureRequest';
import { requestOf } from './pictureRecords';

/**
 * Pictures the page's HTML shows (portraits, the HUD's icons, the scrapbook's cakes), painted by the paint worker as PNGs
 * and shown by object URL. The HTML asks for a picture's URL as it renders (`pictureUrl`), and gets one at once: the
 * picture's own once its PNG has come, and until then a placeholder of its own (a blank image tagged with the picture),
 * which every `<img>` showing it has swapped for the picture's URL as the PNG comes, whether it's on the page then or
 * put there later (a dialog built before it came). A picture painted again (fonts that came late) gets a new URL, swapped
 * in the same way, and the old one is revoked.
 */

/** Canvas pixels to each of a picture's own units for the HTML: crisp at any size it's shown at. */
export const HTML_RESOLUTION = 4;

/** A see-through image a pixel square: what an `<img>` shows until its picture comes. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** One picture the HTML has asked for: its placeholder, and its URL once its PNG has come. */
class HtmlPicture {
    url : string | null = null;
    isAsked = false;

    constructor(readonly texture : Texture, readonly resolution : number, readonly placeholder : string) {}
}

let painter : (() => Painter) | null = null;
const pictures = new Map<string, HtmlPicture>();
const byPlaceholder = new Map<string, HtmlPicture>();
let observer : MutationObserver | null = null;
const warned = new Set<string>();

/** Who paints the HTML's pictures (the paint worker): pictures asked for before it's given are asked for then. */
export function paintHtmlPicturesWith(painted : () => Painter) {
    painter = painted;
    for (const picture of pictures.values()) ask(picture);
}

/** The URL of a picture for the HTML, painted at `resolution` canvas pixels to its unit: its own once it has come, its placeholder till then. */
export function pictureUrl(texture : Texture, resolution = HTML_RESOLUTION) : string {
    const key = texture.key;
    if (key === null) throw new Error('A picture for the HTML must have a key');
    const id = `${key}@${resolution}`;
    let picture = pictures.get(id);
    if (picture === undefined) {
        picture = new HtmlPicture(texture, resolution, `${BLANK}#${pictures.size}`);
        pictures.set(id, picture);
        byPlaceholder.set(picture.placeholder, picture);
        watch();
    }
    if (!picture.isAsked) ask(picture);
    return picture.url ?? picture.placeholder;
}

/** Every picture painted again (fonts came late): each asked for afresh, its new URL swapped in for the old as it comes. */
export function repaintHtmlPictures() {
    for (const picture of pictures.values()) {
        picture.isAsked = false;
        ask(picture);
    }
}

function ask(picture : HtmlPicture) {
    if (painter === null || picture.isAsked) return;
    const key = picture.texture.key!, request = requestOf(picture.texture);
    // Made with no request yet (an orphan, see pictureRecords): it may be adopted by one later, so it's asked again on its next use.
    if (request === null) {
        if (!warned.has(key)) {
            warned.add(key);
            console.warn(`The picture '${key}' has no request yet, so the HTML can't show it till it has one`);
        }
        return;
    }
    picture.isAsked = true;
    painter().askImage(request, key, picture.resolution, (png, error) => {
        if (png === null) {
            console.warn(`The HTML's picture '${key}' couldn't be painted (${requestText(request)}): ${error}`);
            return;
        }
        const old = picture.url;
        picture.url = URL.createObjectURL(png);
        swap(picture.placeholder, picture.url);
        if (old !== null) {
            swap(old, picture.url);
            URL.revokeObjectURL(old);
        }
    });
}

/** Every `<img>` on the page showing `from` shows `to` instead. */
function swap(from : string, to : string) {
    if (typeof document === 'undefined') return;
    for (const image of document.querySelectorAll('img')) {
        if (image.getAttribute('src') === from) image.setAttribute('src', to);
    }
}

/** Watches for images put on the page showing a placeholder whose picture has come already (a dialog built before it came). */
function watch() {
    if (observer !== null || typeof MutationObserver === 'undefined' || typeof document === 'undefined') return;
    observer = new MutationObserver((changes) => {
        for (const change of changes) {
            if (change.target instanceof HTMLImageElement) {
                fix(change.target);
                continue;
            }
            for (const node of change.addedNodes) {
                fix(node);
                if (node instanceof Element) for (const image of node.querySelectorAll('img')) fix(image);
            }
        }
    });
    observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
}

function fix(node : Node) {
    if (!(node instanceof HTMLImageElement)) return;
    const src = node.getAttribute('src');
    if (src === null || !src.startsWith(BLANK)) return;
    const picture = byPlaceholder.get(src);
    if (picture !== undefined && picture.url !== null) node.setAttribute('src', picture.url);
}
