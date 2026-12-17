import { LocalPainter } from './LocalPainter';
import { type PictureTaker, PictureSupply } from './PictureSupply';

/**
 * A supply whose pictures are painted on this page and come at once (a `LocalPainter`), so every picture is ready as
 * it's first drawn. Only for the dev pages (the galleries) and the draw harness: the game's own page paints nothing and
 * takes every picture from the paint worker. Hears the executor's losses.
 */
export function picturesPaintedHere(taker : PictureTaker) : PictureSupply {
    const painter = new LocalPainter(() => {});
    const supply = new PictureSupply(() => painter, taker);
    taker.onPicturesLost = (keys) => supply.lost(keys);
    return supply;
}
