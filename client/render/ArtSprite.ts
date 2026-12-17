import type { DrawList, SpriteEdit } from './draw/DrawList';
import { type Painter, sprite } from './spriteCache';
import type { Texture } from './Texture';
import type { PictureRequest } from '../paint/PictureRequest';
import { currentRequest, withRequest } from '../paint/requestContext';
import { noteUsed } from '../paint/pictureRecords';
import { fixedRequest, noteBuilt, registerFixed } from '../paint/artRegistry';

/**
 * A piece of fixed art (a bag, a cane, a bubble) as a picture painted once through `sprite()`, placed by
 * the point its art is drawn round, its origin: where a canvas painter translated to before drawing it.
 * `paint` draws the art round (0, 0), exactly as the canvas painter drew it after its `translate`;
 * the box (`left`, `top`, `width`, `height`, in the art's own units, from that origin) holds all of it,
 * strokes and outlines included. The picture is made the first time it is drawn and kept.
 *
 * What makes its picture, as plain data (see client/paint): one made while no request is being answered (at a module's
 * top level) is fixed art, registered by its key, which no other may share; one made inside a named art function
 * belongs to that function's request, and is painted when the request is run.
 */
export class ArtSprite {
    readonly key : string;
    readonly left : number;
    readonly top : number;
    readonly width : number;
    readonly height : number;
    readonly #paint : Painter;
    /** The request its picture is made by: its own key's as fixed art, or the request it was made inside. */
    readonly #request : PictureRequest;
    #texture : Texture | null = null;

    constructor(key : string, left : number, top : number, width : number, height : number, paint : Painter) {
        this.key = key;
        this.left = left;
        this.top = top;
        this.width = width;
        this.height = height;
        this.#paint = paint;
        const inside = currentRequest();
        if (inside === null) {
            this.#request = fixedRequest(key);
            registerFixed(this);
        } else {
            this.#request = inside;
            noteBuilt(this);
        }
    }

    /** The request its picture is made by. */
    get request() : PictureRequest {
        return this.#request;
    }

    /** The picture, painted the first time it's asked for (and repainted in place with every sprite, `repaintSprites`). */
    texture() : Texture {
        let texture = this.#texture;
        if (texture === null) {
            const paint = this.#paint, left = this.left, top = this.top;
            texture = this.#texture = withRequest(this.#request, () => sprite(this.key, this.width, this.height, 0, (ctx) => {
                ctx.translate(-left, -top);
                paint(ctx);
            }));
        } else {
            // Made before: still one of the pictures of the request running now (see client/paint).
            noteUsed(texture);
        }
        return texture;
    }

    /**
     * Draws it with its origin at (x, y), turned by `turn` about that origin and scaled about it (a negative
     * scale mirrors it): what a canvas did with `translate(x, y)`, `rotate(turn)`, `scale(scaleX, scaleY)`
     * before painting the art. Hands back the sprite's options, for its alpha or blend; leave its own turn
     * and scale alone, as they'd turn it about its box's middle instead.
     */
    draw(list : DrawList, x : number, y : number, turn = 0, scaleX = 1, scaleY = scaleX) : SpriteEdit {
        const width = this.width, height = this.height;
        // Where the box's middle goes: its offset from the origin, scaled, then turned.
        const middleX = (this.left + width / 2) * scaleX, middleY = (this.top + height / 2) * scaleY;
        const cos = turn === 0 ? 1 : Math.cos(turn), sin = turn === 0 ? 0 : Math.sin(turn);
        const centreX = x + middleX * cos - middleY * sin, centreY = y + middleX * sin + middleY * cos;
        const edit = list.sprite(this.texture(), centreX - width / 2, centreY - height / 2, width, height);
        if (turn !== 0) edit.turn(turn);
        if (scaleX !== 1 || scaleY !== 1) edit.scale(scaleX, scaleY);
        return edit;
    }
}
