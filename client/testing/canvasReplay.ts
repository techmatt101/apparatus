import { Blend } from '../render/draw/Blend';
import { cssOf } from '../render/draw/colour';
import type { DrawList } from '../render/draw/DrawList';
import { At, FillAt, MatrixAt, Op, ShapeAt, SpriteAt, StoodAt } from '../render/draw/DrawRecord';
import { Shape } from '../render/draw/Shape';
import { standUpright, stoodLeft, stoodTop } from '../render/standing';
import type { Texture, TextureSource } from '../render/Texture';

/*
 * The renderer's placement pins were written as the canvas calls a frame made when the canvas drew it. This plays the few
 * commands they look at onto a 2D context (a tracking one) as the canvas played them: a space as the context's transform, a
 * push and pop as a save, a transform and a restore, a fill over the whole canvas, a plain ellipse, disc or rectangle filled
 * in its colour, a sprite of a texture's picture (turned and scaled about its box's middle, cropped), and a stood sprite stood by
 * `standUpright`'s sums (the GPU's batcher's own), faded, blended and, given a grey copy, greyed as its record says. So the
 * pins keep their numbers while the list is what they read. Anything else in the list throws: it isn't the pins' to say.
 */

const COMPOSITE : readonly GlobalCompositeOperation[] = [/* Blend.NORMAL */ 'source-over', /* Blend.ADD */ 'lighter', /* Blend.MULTIPLY */ 'multiply', /* Blend.SCREEN */ 'screen'];

/** The colour kept from `field` on, at the command's alpha, as CSS. */
function cssAt(list : DrawList, i : number, field : number) : string {
    return cssOf(list.number(i, field), list.number(i, field + 1), list.number(i, field + 2), list.number(i, field + 3) * list.number(i, At.ALPHA));
}

/** Draws a stood texture's picture (or its grey copy) on the origin `standUpright` set. */
function drawStood(ctx : CanvasRenderingContext2D, texture : Texture, image : TextureSource) {
    ctx.drawImage(image, 0, 0, texture.sourceWidth, texture.sourceHeight, stoodLeft(texture), stoodTop(texture), texture.width, texture.height);
}

/** A sprite of a texture's picture as the canvas drew one: where it was asked to be, unless turned or scaled, then about its box's middle. */
function sprite(ctx : CanvasRenderingContext2D, list : DrawList, i : number) {
    const image = (list.side(i) as Texture).img;
    const x = list.number(i, SpriteAt.X), y = list.number(i, SpriteAt.Y), width = list.number(i, SpriteAt.WIDTH), height = list.number(i, SpriteAt.HEIGHT);
    const turn = list.number(i, SpriteAt.TURN), scaleX = list.number(i, SpriteAt.SCALE_X), scaleY = list.number(i, SpriteAt.SCALE_Y);
    const blend : Blend = list.number(i, At.BLEND);
    ctx.save();
    ctx.globalAlpha = list.number(i, At.ALPHA);
    if (blend !== Blend.NORMAL) ctx.globalCompositeOperation = COMPOSITE[blend];
    let left = x, top = y;
    if (turn !== 0 || scaleX !== 1 || scaleY !== 1) {
        ctx.translate(x + width / 2, y + height / 2);
        if (turn !== 0) ctx.rotate(turn);
        ctx.scale(scaleX, scaleY);
        left = -width / 2;
        top = -height / 2;
    }
    const cropWidth = list.number(i, SpriteAt.CROP_WIDTH);
    if (cropWidth < 0) {
        ctx.drawImage(image, left, top, width, height);
    } else {
        ctx.drawImage(image, list.number(i, SpriteAt.CROP_X) * image.width, list.number(i, SpriteAt.CROP_Y) * image.height,
            cropWidth * image.width, list.number(i, SpriteAt.CROP_HEIGHT) * image.height, left, top, width, height);
    }
    ctx.restore();
}

/**
 * Plays `list` onto `ctx`, `width` by `height` of its pixels, as the canvas drew those commands. With `greyCopy`, a stood
 * sprite's grey is drawn as that copy of its picture over it, as strongly as its grey (all of it at 1).
 */
export function replayOnCanvas(ctx : CanvasRenderingContext2D, list : DrawList, width : number, height : number,
    greyCopy : ((image : TextureSource) => TextureSource) | null = null) {
    let inSpace = false;
    for (let i = 0; i < list.count; i++) {
        const op = list.op(i);
        if (op === Op.SPACE) {
            inSpace = true;
            ctx.setTransform(list.number(i, MatrixAt.A), list.number(i, MatrixAt.B), list.number(i, MatrixAt.C),
                list.number(i, MatrixAt.D), list.number(i, MatrixAt.E), list.number(i, MatrixAt.F));
        } else if (op === Op.PUSH) {
            ctx.save();
            ctx.transform(list.number(i, MatrixAt.A), list.number(i, MatrixAt.B), list.number(i, MatrixAt.C),
                list.number(i, MatrixAt.D), list.number(i, MatrixAt.E), list.number(i, MatrixAt.F));
        } else if (op === Op.POP) {
            ctx.restore();
        } else if (op === Op.SPRITE) {
            sprite(ctx, list, i);
        } else if (op === Op.FILL) {
            if (inSpace) ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = COMPOSITE[list.number(i, At.BLEND)];
            ctx.fillStyle = cssAt(list, i, FillAt.COLOUR);
            ctx.fillRect(0, 0, width, height);
            if (inSpace) ctx.restore();
        } else if (op === Op.SHAPE) {
            const kind : Shape = list.number(i, ShapeAt.KIND);
            const x = list.number(i, ShapeAt.P0), y = list.number(i, ShapeAt.P1), p2 = list.number(i, ShapeAt.P2), p3 = list.number(i, ShapeAt.P3);
            ctx.beginPath();
            ctx.fillStyle = cssAt(list, i, ShapeAt.COLOUR_0);
            if (kind === Shape.ELLIPSE) ctx.ellipse(x, y, p2, p3, list.number(i, ShapeAt.P4), 0, Math.PI * 2);
            else if (kind === Shape.DISC) ctx.arc(x, y, p2, 0, Math.PI * 2);
            else if (kind === Shape.RECT) ctx.rect(x, y, p2, p3);
            else throw new Error(`No ${Shape[kind]} in the pins' canvas`);
            ctx.fill();
        } else if (op === Op.STOOD) {
            const texture = list.side(i) as Texture;
            const alpha = list.number(i, At.ALPHA), blend : Blend = list.number(i, At.BLEND);
            ctx.save();
            ctx.globalAlpha = alpha;
            if (blend !== Blend.NORMAL) ctx.globalCompositeOperation = COMPOSITE[blend];
            standUpright(ctx, list.number(i, StoodAt.X), list.number(i, StoodAt.FOOT_LINE), list.number(i, StoodAt.ANGLE),
                list.number(i, StoodAt.PIVOT), list.number(i, StoodAt.SCALE_X), list.number(i, StoodAt.SCALE_Y));
            const grey = greyCopy === null ? 0 : list.number(i, StoodAt.GREY);
            if (grey < 1) drawStood(ctx, texture, texture.img);
            if (grey > 0) {
                ctx.globalAlpha = grey < 1 ? alpha * grey : alpha;
                drawStood(ctx, texture, greyCopy!(texture.img));
            }
            ctx.restore();
        } else {
            throw new Error(`No ${Op[op]} in the pins' canvas`);
        }
    }
}
