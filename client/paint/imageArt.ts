import { canvasOfPart } from '../render/canvas2d';
import { isDescribing, picture } from '../render/spriteCache';
import type { Texture } from '../render/Texture';
import type { PlainValue } from './PictureRequest';

/*
 * Pictures from image files: `{ art: 'image', args: [url, frames, planeUrl?] }` (`EngineArt.IMAGE`, `imagePictures`), one
 * picture for each frame of a table, `[x, y, width, height]` in the file's pixels (a sheet of animation frames: `frameGrid`;
 * the whole file: one frame). Each is as big in the world as it is in the file, at any sprites' resolution. With a plane file
 * (normals, the same size), each picture's companion plane is that file's pixels at the frame's place.
 *
 * The files are decoded once, wherever pictures are painted, before anything is painted (`loadImages`): in the paint worker
 * from the page's list (`WorkerPainter`'s `images`), on a page that paints its own by the game before it does. They're decoded
 * as they are, with no colour conversion and not premultiplied (`IMAGE_DECODING`). The page that only describes its pictures
 * never decodes them: the frame table says how big each is.
 */

/** A frame of an image file: its left, top, width and height in the file's pixels. */
export type ImageFrame = readonly [number, number, number, number];

/** How image files are decoded: as they are, so a plane's numbers come through untouched. */
export const IMAGE_DECODING : ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

/** Decodes an image file (by default fetched and decoded as `IMAGE_DECODING` says). */
export type ImageDecoder = (url : string) => Promise<CanvasImageSource & { readonly width : number; readonly height : number }>;

const decoded = new Map<string, CanvasImageSource & { readonly width : number; readonly height : number }>();

async function fetchAndDecode(url : string) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`The image file ${url} could not be fetched: ${response.status}`);
    return createImageBitmap(await response.blob(), IMAGE_DECODING);
}

/** Decodes every image file not decoded yet, for the image art to paint from: done before anything is painted. */
export async function loadImages(urls : readonly string[], decode : ImageDecoder = fetchAndDecode) : Promise<void> {
    const wanted = urls.filter((url) => !decoded.has(url));
    const images = await Promise.all(wanted.map((url) => decode(url)));
    for (let i = 0; i < wanted.length; i++) decoded.set(wanted[i], images[i]);
}

/**
 * A decoded image file (`loadImages`), for a game's own art that paints from one (a tile sheet cut into its pictures, a
 * sheet's normals worked out from its colours): decoded as `IMAGE_DECODING` says. An error if it was never loaded.
 */
export function imageOf(url : string) : CanvasImageSource & { readonly width : number; readonly height : number } {
    const image = decoded.get(url);
    if (image === undefined) throw new Error(`The image file ${url} was never loaded (loadImages)`);
    return image;
}

/** A frame table cutting a file `width` by `height` pixels into frames `frameWidth` by `frameHeight`, row by row. */
export function frameGrid(width : number, height : number, frameWidth : number, frameHeight : number) : ImageFrame[] {
    const frames : ImageFrame[] = [];
    for (let y = 0; y + frameHeight <= height; y += frameHeight) {
        for (let x = 0; x + frameWidth <= width; x += frameWidth) frames.push([x, y, frameWidth, frameHeight]);
    }
    return frames;
}

/** The key of an image file's picture of one frame (with its plane file's, if it has one). */
export function imageKey(url : string, frame : ImageFrame, planeUrl : string | null = null) : string {
    return `image ${url}${planeUrl === null ? '' : ` + ${planeUrl}`} ${frame.join(',')}`;
}

/**
 * The image art (`EngineArt.IMAGE`): each frame's picture, made and recorded under the request being answered. Called
 * by the art registry (`runRequest`) and by `imagePictures` inside the request.
 */
export function paintImage(url : PlainValue, frames : PlainValue, planeUrl : PlainValue = null) : Texture[] {
    if (typeof url !== 'string' || !Array.isArray(frames) || (planeUrl !== null && typeof planeUrl !== 'string')) {
        throw new Error('An image request is [url, frames, planeUrl?]');
    }
    const table = frames as readonly ImageFrame[];
    const plane = planeUrl as string | null;
    const pictures : Texture[] = [];
    for (let i = 0; i < table.length; i++) {
        const frame = table[i];
        // Kept by its key (`picture`): made once, and handed back after.
        const texture = picture(imageKey(url, frame, plane), frame[2], frame[3], 0, () => cut(url, frame));
        if (plane !== null && texture.plane === null && !isDescribing()) texture.plane = cut(plane, frame);
        pictures.push(texture);
    }
    return pictures;
}

/** A frame of a decoded file on a canvas of its own. */
function cut(url : string, frame : ImageFrame) : HTMLCanvasElement {
    return canvasOfPart(imageOf(url), frame[0], frame[1], frame[2], frame[3]);
}
