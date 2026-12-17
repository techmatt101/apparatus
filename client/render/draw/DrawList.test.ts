import { describe, expect, it } from 'vitest';
import { Texture, type TextureSource } from '../Texture';
import { Blend } from './Blend';
import { rgb, rgba } from './colour';
import { DrawList, type SideEdit } from './DrawList';
import { At, BackdropAt, ClipAt, FanAt, FillAt, MatrixAt, Op, RibbonAt, ShapeAt, SideAt, SpriteAt, StoodAt, StripAt, STRIDE, TargetAt } from './DrawRecord';
import { DataPicture } from './DataPicture';
import { DrawTarget } from './DrawTarget';
import { HeldPicture } from './HeldPicture';
import { Effect } from './Effect';
import { Shape } from './Shape';
import { Space } from './Space';

const picture = (width : number, height : number) => new Texture({ width: width * 2, height: height * 2 } as unknown as TextureSource, width, height, 4);
const TEXTURE = picture(40, 60);
const RED = rgb(0xff0000), SEE_THROUGH_BLUE = rgba(0x0000ff, 0.25), GREEN = rgb(0x00ff00);

/** Numbers `from` on, `count` of them. */
function numbers(list : DrawList, i : number, from : number, count : number) : number[] {
    return Array.from({ length: count }, (_, k) => list.number(i, from + k));
}

describe('the draw list', () => {
    it('keeps where each space begins, with its matrix, and which space every command is in', () => {
        const list = new DrawList();
        list.fill(rgb(0xd7f0cb));
        list.space(Space.WORLD, 2.5, 0, 0, 2.5, -450, -275);
        list.disc(1, 2, 3, RED);
        list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
        list.disc(4, 5, 6, RED);
        expect([0, 1, 2, 3, 4].map((i) => list.op(i))).toEqual([Op.FILL, Op.SPACE, Op.SHAPE, Op.SPACE, Op.SHAPE]);
        expect(numbers(list, 1, MatrixAt.A, 6)).toEqual([2.5, 0, 0, 2.5, -450, -275]);
        expect(list.number(1, At.SPACE)).toBe(Space.WORLD);
        expect(list.number(2, At.SPACE)).toBe(Space.WORLD);
        expect(list.number(3, At.SPACE)).toBe(Space.SCREEN);
        expect(list.number(4, At.SPACE)).toBe(Space.SCREEN);
        expect(list.colour(0, FillAt.COLOUR)).toBe(rgb(0xd7f0cb));
    });

    it('records a sprite with its box and every option, and reads them back', () => {
        const list = new DrawList();
        list.sprite(TEXTURE, 10, 20, 40, 60);
        list.sprite(TEXTURE, 1, 2, 3, 4).turn(0.5).scale(1.5, 0.75).flip().alpha(0.4).blend(Blend.ADD)
            .tint(SEE_THROUGH_BLUE).crop(0.25, 0, 0.5, 1).grey(0.3);
        expect(list.side(0)).toBe(TEXTURE);
        expect(numbers(list, 0, SpriteAt.X, 7)).toEqual([10, 20, 40, 60, 0, 1, 1]);
        expect(list.number(0, SpriteAt.CROP_WIDTH)).toBe(-1);
        expect(list.number(0, SpriteAt.TINT_ALPHA)).toBe(0);
        expect([list.number(0, At.ALPHA), list.number(0, At.BLEND), list.number(0, SpriteAt.GREY)]).toEqual([1, Blend.NORMAL, 0]);
        expect(numbers(list, 1, SpriteAt.X, 7)).toEqual([1, 2, 3, 4, 0.5, -1.5, 0.75]);
        expect(numbers(list, 1, SpriteAt.CROP_X, 4)).toEqual([0.25, 0, 0.5, 1]);
        expect(list.colour(1, SpriteAt.TINT_RED)).toBe(SEE_THROUGH_BLUE);
        expect([list.number(1, At.ALPHA), list.number(1, At.BLEND), list.number(1, SpriteAt.GREY)]).toEqual([0.4, Blend.ADD, 0.3]);
    });

    it('records a sprite greyed by a mask, the mask in the side table and its part over the box as shares; a held picture as any picture', () => {
        const list = new DrawList();
        const mask = new DataPicture(34, 34), held = new HeldPicture(1344, 1344);
        list.sprite(TEXTURE, 0, 0, 1, 1);
        list.sprite(held, 0, 0, 672, 672).crop(0.5, 0, 0.5, 0.5).greyBy(mask, 1 / 34, 2 / 34, 16 / 34, 16 / 34);
        expect(list.mask(0)).toBeNull();
        expect(list.number(0, SpriteAt.MASK)).toBe(-1);
        expect(list.side(1)).toBe(held);
        expect(list.mask(1)).toBe(mask);
        expect(numbers(list, 1, SpriteAt.MASK_X, 4)).toEqual([1 / 34, 2 / 34, 16 / 34, 16 / 34]);
        expect(() => (list.disc(0, 0, 1, RED) as unknown as { greyBy : (...n : unknown[]) => void }).greyBy(mask, 0, 0, 1, 1)).toThrow(/greyBy isn't an option of SHAPE/);
        list.reset();
        expect(list.sideCount).toBe(0);
    });

    it('keeps a data picture\'s version, moving on each time its pixels are said to change', () => {
        const mask = new DataPicture(2, 3);
        expect(mask.pixels.length).toBe(2 * 3 * 4);
        expect(mask.version).toBe(0);
        mask.pixels[3] = 255;
        mask.changed();
        mask.changed();
        expect(mask.version).toBe(2);
    });

    it('keeps a flip through a later scale', () => {
        const list = new DrawList();
        list.sprite(TEXTURE, 0, 0, 1, 1).flip().scale(2);
        expect(numbers(list, 0, SpriteAt.SCALE_X, 2)).toEqual([-2, 2]);
    });

    it('records a sprite stood up by standUpright\'s numbers, with alpha, blend, tint and grey', () => {
        const list = new DrawList();
        list.stood(TEXTURE, 520, 410, 0.3, 30, -1.5, 0.8).alpha(0.7).grey(0.5).blend(Blend.ADD).tint(RED);
        expect(list.op(0)).toBe(Op.STOOD);
        expect(list.side(0)).toBe(TEXTURE);
        expect(numbers(list, 0, StoodAt.X, 6)).toEqual([520, 410, 0.3, 30, -1.5, 0.8]);
        expect([list.number(0, At.ALPHA), list.number(0, At.BLEND), list.number(0, StoodAt.GREY)]).toEqual([0.7, Blend.ADD, 0.5]);
        expect(list.colour(0, StoodAt.TINT_RED)).toBe(RED);
    });

    it('records every shape with its numbers and colours as the table in DrawRecord has them', () => {
        const list = new DrawList();
        list.disc(1, 2, 3, RED);
        list.ellipse(1, 2, 3, 4, RED, 0.5);
        list.ring(1, 2, 3, 4, RED).dash(5, 6, 7);
        list.arc(1, 2, 3, 4, 5, 0.25, RED);
        list.wedge(1, 2, 3, 4, 5, RED);
        list.bar(1, 2, 3, 4, 5, 0.6, RED, SEE_THROUGH_BLUE);
        list.capsule(1, 2, 3, 4, 5, RED).alpha(0.5).blend(Blend.SCREEN);
        list.glow(1, 2, 3, RED, SEE_THROUGH_BLUE).middle(0.4, GREEN);
        list.glow(1, 2, 3, RED, SEE_THROUGH_BLUE);
        const kinds = Array.from({ length: list.count }, (_, i) => list.number(i, ShapeAt.KIND));
        expect(kinds).toEqual([Shape.DISC, Shape.ELLIPSE, Shape.RING, Shape.ARC, Shape.WEDGE, Shape.BAR, Shape.CAPSULE, Shape.GLOW, Shape.GLOW]);
        expect(numbers(list, 0, ShapeAt.P0, 3)).toEqual([1, 2, 3]);
        expect(numbers(list, 1, ShapeAt.P0, 5)).toEqual([1, 2, 3, 4, 0.5]);
        expect(numbers(list, 2, ShapeAt.P0, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
        expect(numbers(list, 3, ShapeAt.P0, 6)).toEqual([1, 2, 3, 4, 5, 0.25]);
        expect(numbers(list, 4, ShapeAt.P0, 5)).toEqual([1, 2, 3, 4, 5]);
        expect(numbers(list, 5, ShapeAt.P0, 6)).toEqual([1, 2, 3, 4, 5, 0.6]);
        expect([list.colour(5, ShapeAt.COLOUR_0), list.colour(5, ShapeAt.COLOUR_1)]).toEqual([RED, SEE_THROUGH_BLUE]);
        expect(numbers(list, 6, ShapeAt.P0, 5)).toEqual([1, 2, 3, 4, 5]);
        expect([list.number(6, At.ALPHA), list.number(6, At.BLEND)]).toEqual([0.5, Blend.SCREEN]);
        expect(numbers(list, 7, ShapeAt.P0, 6)).toEqual([1, 2, 3, 0, 0.4, 1]);
        expect([list.colour(7, ShapeAt.COLOUR_0), list.colour(7, ShapeAt.COLOUR_1), list.colour(7, ShapeAt.COLOUR_2)]).toEqual([RED, GREEN, SEE_THROUGH_BLUE]);
        expect(list.number(8, ShapeAt.P4)).toBe(-1);
        // A colour is kept as four floats, straight.
        expect(numbers(list, 5, ShapeAt.COLOUR_1, 4)).toEqual([0, 0, 1, 0.25]);
    });

    it('records a rect, an outline on a disc, ellipse, bar or rect, and a disc or wedge that fades, in the slots no shape uses', () => {
        const list = new DrawList();
        list.rect(1, 2, 3, 4, RED);
        list.rect(1, 2, 3, 4, RED).outline(2, SEE_THROUGH_BLUE);
        list.disc(1, 2, 3, RED).outline(1.5, GREEN).fadeTo(SEE_THROUGH_BLUE);
        list.ellipse(1, 2, 3, 4, RED, 0.5).outline(1, GREEN);
        list.bar(1, 2, 3, 4, 5, 0.6, RED, SEE_THROUGH_BLUE).outline(1, GREEN);
        list.wedge(1, 2, 3, 4, 5, RED).fadeTo(SEE_THROUGH_BLUE);
        expect(list.number(0, ShapeAt.KIND)).toBe(Shape.RECT);
        expect(numbers(list, 0, ShapeAt.P0, 4)).toEqual([1, 2, 3, 4]);
        expect(list.colour(0, ShapeAt.COLOUR_0)).toBe(RED);
        // Neither option unless asked for.
        expect([list.number(0, ShapeAt.OUTLINE_WIDTH), list.number(0, ShapeAt.FADES)]).toEqual([0, 0]);
        expect(list.number(1, ShapeAt.OUTLINE_WIDTH)).toBe(2);
        expect(list.colour(1, ShapeAt.OUTLINE_COLOUR)).toBe(SEE_THROUGH_BLUE);
        expect([list.number(2, ShapeAt.OUTLINE_WIDTH), list.number(2, ShapeAt.FADES)]).toEqual([1.5, 1]);
        expect([list.colour(2, ShapeAt.COLOUR_0), list.colour(2, ShapeAt.FADE_COLOUR), list.colour(2, ShapeAt.OUTLINE_COLOUR)]).toEqual([RED, SEE_THROUGH_BLUE, GREEN]);
        expect(numbers(list, 3, ShapeAt.P0, 5)).toEqual([1, 2, 3, 4, 0.5]);
        expect(list.colour(3, ShapeAt.OUTLINE_COLOUR)).toBe(GREEN);
        // A bar keeps its fill and back where they were.
        expect([list.colour(4, ShapeAt.COLOUR_0), list.colour(4, ShapeAt.COLOUR_1), list.colour(4, ShapeAt.OUTLINE_COLOUR)]).toEqual([RED, SEE_THROUGH_BLUE, GREEN]);
        expect(numbers(list, 4, ShapeAt.P0, 6)).toEqual([1, 2, 3, 4, 5, 0.6]);
        expect(numbers(list, 5, ShapeAt.P0, 5)).toEqual([1, 2, 3, 4, 5]);
        expect([list.number(5, ShapeAt.FADES), list.colour(5, ShapeAt.FADE_COLOUR)]).toEqual([1, SEE_THROUGH_BLUE]);
        expect(() => list.ring(0, 0, 1, 1, RED).outline(1, RED)).toThrow(/outline isn't an option of SHAPE/);
        expect(() => list.rect(0, 0, 1, 1, RED).fadeTo(RED)).toThrow(/fadeTo isn't an option of SHAPE/);
        expect(() => (list.sprite(TEXTURE, 0, 0, 1, 1) as unknown as { outline : (w : number, c : number) => void }).outline(1, RED)).toThrow(/outline/);
    });

    it('records an ellipse\'s outline dashed in the second colour\'s slots, a glow held to a share of its radius, and a backdrop kept to a box', () => {
        const list = new DrawList();
        list.ellipse(1, 2, 3, 4, SEE_THROUGH_BLUE).outline(2, GREEN).dash(8, 6, -3);
        list.ellipse(1, 2, 3, 4, RED).outline(2, GREEN);
        list.glow(1, 2, 3, RED, SEE_THROUGH_BLUE).from(0.55).middle(0.775, GREEN);
        list.backdrop(Effect.GREY, 0.2, 0, 0, 0).within(10, 20, 30, 40);
        list.backdrop(Effect.GREY, 0.2, 0, 0, 0);
        expect([list.number(0, ShapeAt.OUTLINE_DASH), list.number(0, ShapeAt.OUTLINE_GAP), list.number(0, ShapeAt.OUTLINE_DASH_OFFSET)]).toEqual([8, 6, -3]);
        expect([list.number(0, ShapeAt.OUTLINE_WIDTH), list.colour(0, ShapeAt.OUTLINE_COLOUR), list.colour(0, ShapeAt.COLOUR_0)]).toEqual([2, GREEN, SEE_THROUGH_BLUE]);
        // Solid unless dashed.
        expect(list.number(1, ShapeAt.OUTLINE_DASH)).toBe(0);
        expect(numbers(list, 2, ShapeAt.P0, 6)).toEqual([1, 2, 3, 0.55, 0.775, 1]);
        expect(numbers(list, 3, BackdropAt.LEFT, 4)).toEqual([10, 20, 30, 40]);
        expect(list.number(4, BackdropAt.WIDTH)).toBe(-1);
        expect(() => list.ring(0, 0, 1, 1, RED).from(0.5)).toThrow(/from isn't an option of SHAPE/);
        expect(() => list.rect(0, 0, 1, 1, RED).dash(1, 1)).toThrow(/dash isn't an option of SHAPE/);
        expect(() => (list.disc(0, 0, 1, RED) as unknown as { within : (...n : number[]) => void }).within(0, 0, 1, 1)).toThrow(/within isn't an option of SHAPE/);
    });

    it('refuses an option on a command that has none such', () => {
        const list = new DrawList();
        expect(() => list.disc(0, 0, 1, RED).dash(1, 1)).toThrow(/dash isn't an option of SHAPE/);
        expect(() => list.ring(0, 0, 1, 1, RED).middle(0.5, RED)).toThrow(/middle/);
        expect(() => (list.stood(TEXTURE, 0, 0, 0, 0, 1, 1) as unknown as { turn : (angle : number) => void }).turn(1)).toThrow(/turn isn't an option of STOOD/);
        expect(() => (list.fill(RED) as unknown as { crop : (...n : number[]) => void }).crop(0, 0, 1, 1)).toThrow(/crop/);
    });

    it('copies a fan\'s and a ribbon\'s points into its own, and keeps where they start', () => {
        const list = new DrawList();
        const rays = [10, 0, 0, 10, -10, 0];
        list.fan(1, 2, 50, rays, RED, SEE_THROUGH_BLUE).alpha(0.5);
        rays[0] = 999;
        list.ribbon(new Float64Array([0, 0, 5, 5]), 3, GREEN);
        expect(numbers(list, 0, FanAt.X, 5)).toEqual([1, 2, 50, 0, 3]);
        expect([list.colour(0, FanAt.INNER), list.colour(0, FanAt.OUTER)]).toEqual([RED, SEE_THROUGH_BLUE]);
        expect([...list.points.subarray(0, 6)]).toEqual([10, 0, 0, 10, -10, 0]);
        expect(numbers(list, 1, RibbonAt.FROM, 3)).toEqual([6, 2, 3]);
        expect([...list.points.subarray(6, 10)]).toEqual([0, 0, 5, 5]);
        expect(list.colour(1, RibbonAt.COLOUR)).toBe(GREEN);
        expect(() => list.fan(0, 0, 1, [1, 2, 3], RED, RED)).toThrow(/two points/);
        expect(() => list.ribbon([1, 2, 3, 4, 5], 1, RED)).toThrow(/pairs/);
    });

    it('records a fan of a picture: the picture in the side table, its middle, its outline\'s points copied, and the box the picture is laid over', () => {
        const list = new DrawList();
        const picture = new DataPicture(4, 4);
        const outline = [10, 0, 0, 10, -10, 0, 0, -10];
        list.fanOf(picture, 1, 2, outline, -9, -8, 20, 18).alpha(0.5);
        outline[0] = 999;
        expect(list.op(0)).toBe(Op.FAN);
        expect(list.side(0)).toBe(picture);
        expect(numbers(list, 0, FanAt.X, 2)).toEqual([1, 2]);
        expect(numbers(list, 0, FanAt.FROM, 6)).toEqual([0, 4, -9, -8, 20, 18]);
        expect([...list.points.subarray(0, 8)]).toEqual([10, 0, 0, 10, -10, 0, 0, -10]);
        expect(list.number(0, At.ALPHA)).toBe(0.5);
        // A plain fan has no picture.
        list.fan(0, 0, 5, [1, 0, 0, 1], RED, RED);
        expect(list.number(1, At.SIDE)).toBe(-1);
        expect(() => list.fanOf(picture, 0, 0, [1, 0, 0, 1], 0, 0, 1, 1)).toThrow(/three points/);
    });

    it('records a target, the commands drawn into it in its own space, and a sprite of it', () => {
        const list = new DrawList();
        const target = new DrawTarget(64, 32);
        list.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
        list.target(target);
        list.disc(1, 1, 1, RED);
        list.endTarget();
        list.sprite(target, 0, 0, 640, 320).blend(Blend.MULTIPLY);
        expect([1, 2, 3, 4].map((i) => list.op(i))).toEqual([Op.TARGET, Op.SHAPE, Op.END_TARGET, Op.SPRITE]);
        expect(list.side(1)).toBe(target);
        expect(numbers(list, 1, TargetAt.WIDTH, 2)).toEqual([64, 32]);
        expect(list.number(2, At.SPACE)).toBe(Space.TARGET);
        expect(list.number(4, At.SPACE)).toBe(Space.WORLD);
        expect(list.side(4)).toBe(target);
        expect(() => list.endTarget()).toThrow(/never begun/);
        list.target(target);
        expect(() => list.target(target)).toThrow(/inside a target/);
        expect(() => list.space(Space.SCREEN, 1, 0, 0, 1, 0, 0)).toThrow(/End the target/);
    });

    it('records a backdrop with its effect, numbers and colour', () => {
        const list = new DrawList();
        list.backdrop(Effect.DOUBLE, 4, -2, 0.5, 0).alpha(0.8);
        list.backdrop(Effect.GREY, 0.7, 0, 0, 0, rgba(0x203040, 0.5));
        expect(list.number(0, BackdropAt.EFFECT)).toBe(Effect.DOUBLE);
        expect(numbers(list, 0, BackdropAt.P0, 4)).toEqual([4, -2, 0.5, 0]);
        expect(list.number(0, At.ALPHA)).toBe(0.8);
        expect(list.colour(1, BackdropAt.COLOUR)).toBe(rgba(0x203040, 0.5));
    });

    it('composes pushes on the CPU, as a canvas would, and keeps each command\'s matrix', () => {
        const list = new DrawList();
        list.space(Space.WORLD, 2, 0, 0, 2, 0, 0);
        list.disc(0, 0, 1, RED);
        list.pushAt(10, 20);
        list.disc(0, 0, 1, RED);
        list.pushAt(5, 0, Math.PI / 2, 2);
        list.disc(0, 0, 1, RED);
        list.pop();
        list.disc(0, 0, 1, RED);
        list.pop();
        list.disc(0, 0, 1, RED);
        const matrixOf = (i : number) => {
            const at = list.number(i, At.MATRIX) * 6;
            return Array.from(list.matrices.subarray(at, at + 6), (n) => Math.round(n * 1e9) / 1e9 + 0);
        };
        expect(list.op(2)).toBe(Op.PUSH);
        expect(numbers(list, 2, MatrixAt.A, 6)).toEqual([1, 0, -0, 1, 10, 20]);
        expect(matrixOf(1)).toEqual([1, 0, 0, 1, 0, 0]);
        expect(matrixOf(3)).toEqual([1, 0, 0, 1, 10, 20]);
        // Moved to (15, 20), turned a quarter and doubled: x along y, y along -x.
        expect(matrixOf(5)).toEqual([0, 2, -2, 0, 15, 20]);
        expect(list.op(6)).toBe(Op.POP);
        expect(matrixOf(7)).toEqual([1, 0, 0, 1, 10, 20]);
        expect(matrixOf(9)).toEqual([1, 0, 0, 1, 0, 0]);
        expect(() => list.pop()).toThrow(/nothing pushed/);
        list.push(1, 0, 0, 1, 0, 0);
        expect(() => list.space(Space.SCREEN, 1, 0, 0, 1, 0, 0)).toThrow(/Pop every push/);
    });

    it('pushes another space\'s units from wherever it is, so what follows lands where that space put it', () => {
        const list = new DrawList();
        list.space(Space.WORLD, 2, 0, 0, 2, -103, -57);
        list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
        list.pushAt(40, 30);
        list.pushSpace(Space.WORLD);
        list.disc(100, 50, 1, RED);
        list.pop();
        list.pop();
        const at = list.number(3, At.MATRIX) * 6;
        // The screen's (doubling) and the cell's move, undone, then the world's: (100, 50) on the canvas at 2 × 100 - 103, 2 × 50 - 57.
        const m = Array.from(list.matrices.subarray(at, at + 6), (n) => Math.round(n * 1e9) / 1e9 + 0);
        expect([2 * (m[0] * 100 + m[2] * 50 + m[4]), 2 * (m[1] * 100 + m[3] * 50 + m[5])]).toEqual([97, 43]);
        expect(list.op(3)).toBe(Op.PUSH);
        const fresh = new DrawList();
        expect(() => fresh.pushSpace(Space.WORLD)).toThrow(/No WORLD space/);
        fresh.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
        fresh.reset();
        expect(() => fresh.pushSpace(Space.WORLD)).toThrow(/No WORLD space/);
    });

    it('records a clip\'s box, begun and ended outside any push, never one inside another', () => {
        const list = new DrawList();
        list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
        list.clipTo(1, 2, 3, 4);
        expect(list.op(1)).toBe(Op.CLIP);
        expect(numbers(list, 1, ClipAt.LEFT, 4)).toEqual([1, 2, 3, 4]);
        expect(() => list.clipTo(0, 0, 1, 1)).toThrow(/clip inside a clip/);
        list.pushAt(1, 1);
        expect(() => list.unclip()).toThrow(/Pop every push/);
        list.pop();
        list.unclip();
        expect(list.op(4)).toBe(Op.UNCLIP);
        expect(() => list.unclip()).toThrow(/no clip/);
        list.pushAt(1, 1);
        expect(() => list.clipTo(0, 0, 1, 1)).toThrow(/inside a push/);
    });

    it('records a strip\'s pairs, a picture on one side of a line with its box and crop, a torn half with its shift, and a rect\'s turn', () => {
        const list = new DrawList();
        list.strip([0, 0, 10, 0, 5, 20, 5, 20], RED).alpha(0.5);
        list.sideOf(TEXTURE, [0, 25, 100, 25], 0, -1, 8000, 10, 0, 40, 60).crop(0, 0, 1, 0.5);
        list.tornHalf([0, 25, 100, 25], 0, 1, 12.5, 8000);
        list.rect(1, 2, 3, 4, RED, 0.5);
        expect(list.op(0)).toBe(Op.STRIP);
        expect(numbers(list, 0, StripAt.FROM, 2)).toEqual([0, 2]);
        expect([...list.points.subarray(0, 8)]).toEqual([0, 0, 10, 0, 5, 20, 5, 20]);
        expect(list.side(1)).toBe(TEXTURE);
        expect(numbers(list, 1, SideAt.FROM, 14)).toEqual([8, 2, 0, -1, 8000, 0, 10, 0, 40, 60, 0, 0, 1, 0.5]);
        expect(list.number(2, At.SIDE)).toBe(-1);
        expect(numbers(list, 2, SideAt.REACH, 2)).toEqual([8000, 12.5]);
        expect(list.number(3, ShapeAt.P4)).toBe(0.5);
        expect(() => list.tornHalf([0, 0], 0, 1, 1, 1)).toThrow(/two points/);
        expect(() => list.strip([0, 0, 1, 1, 2, 2], RED)).toThrow(/two pairs/);
        // A torn half's picture is the frame, whole.
        expect(() => (list.tornHalf([0, 0, 1, 1], 0, 1, 1, 1) as SideEdit).crop(0, 0, 1, 1)).toThrow(/crop isn't an option of SIDE/);
    });

    it('grows its arrays as a frame needs, keeping every record', () => {
        const list = new DrawList();
        const many = 2000;
        for (let i = 0; i < many; i++) {
            list.pushAt(i, 0);
            list.ribbon([i, 0, i + 1, 1], 1, RED);
        }
        for (let i = 0; i < many; i++) list.pop();
        expect(list.count).toBe(many * 3);
        expect(list.number(many * 2 - 1, RibbonAt.FROM)).toBe((many - 1) * 4);
        expect(list.points[(many - 1) * 4]).toBe(many - 1);
        const deepest = list.number(many * 2 - 1, At.MATRIX) * 6;
        expect(list.matrices[deepest + 4]).toBe(many * (many - 1) / 2);
        expect(list.number(many * 3 - 1, At.MATRIX)).toBe(0);
        expect(STRIDE).toBe(Math.max(ShapeAt.COLOUR_2 + 4, SpriteAt.LOOK + 1));
    });

    it('starts empty again after reset, keeping nothing from before in its side table', () => {
        const list = new DrawList();
        list.space(Space.WORLD, 1, 0, 0, 1, 0, 0);
        list.pushAt(1, 1);
        list.sprite(TEXTURE, 0, 0, 1, 1).alpha(0.5).turn(1);
        list.stood(TEXTURE, 0, 0, 0, 0, 1, 1);
        list.fan(0, 0, 1, [1, 0, 0, 1], RED, RED);
        expect(list.sideCount).toBe(2);
        list.reset();
        expect(list.count).toBe(0);
        expect(list.sideCount).toBe(0);
        expect(() => list.op(0)).toThrow(RangeError);
        // A record reused is a fresh one: nothing of the old sprite's options, and only the new side entries.
        list.sprite(TEXTURE, 2, 2, 3, 3);
        expect(list.number(0, At.ALPHA)).toBe(1);
        expect(list.number(0, SpriteAt.TURN)).toBe(0);
        expect(list.number(0, At.MATRIX)).toBe(0);
        expect(list.number(0, At.SPACE)).toBe(Space.SCREEN);
        expect(list.number(0, At.SIDE)).toBe(0);
        expect(list.sideCount).toBe(1);
        list.fan(0, 0, 1, [7, 7, 8, 8], RED, RED);
        expect(list.number(1, FanAt.FROM)).toBe(0);
        expect(() => list.pop()).toThrow(/nothing pushed/);
    });
});
