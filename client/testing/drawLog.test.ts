import { describe, expect, it } from 'vitest';
import { Blend } from '../render/draw/Blend';
import { rgb, rgba } from '../render/draw/colour';
import { DataPicture } from '../render/draw/DataPicture';
import { DrawList, type Picture } from '../render/draw/DrawList';
import { HeldPicture } from '../render/draw/HeldPicture';
import { DrawTarget } from '../render/draw/DrawTarget';
import { Effect } from '../render/draw/Effect';
import { Space } from '../render/draw/Space';
import { Shape } from '../render/draw/Shape';
import { At, BackdropAt, ClipAt, CustomAt, FanAt, FillAt, MatrixAt, Op, RibbonAt, ShapeAt, SideAt, SpriteAt, StoodAt, StripAt, STRIDE, TargetAt } from '../render/draw/DrawRecord';
import { Texture, type TextureSource } from '../render/Texture';
import { LoggingCanvas } from './canvasLog';
import { drawLog, frameLog } from './drawLog';

/** A texture on a logging canvas with a square painted on it, named by what was painted. */
function painted(width : number, height : number, colour : string) : Texture {
    const canvas = new LoggingCanvas();
    canvas.width = width * 2;
    canvas.height = height * 2;
    const ctx = canvas.getContext();
    ctx.fillStyle = colour;
    ctx.fillRect(0, 0, 4, 4);
    return new Texture(canvas as unknown as TextureSource, width, height, 4);
}

describe('a draw list as lines', () => {
    it('writes a line per command, its numbers to four places and its pictures by what was painted on them', () => {
        const red = painted(40, 60, 'red'), alsoRed = painted(40, 60, 'red'), blue = painted(40, 60, 'blue');
        const list = new DrawList();
        list.fill(rgb(0xd7f0cb));
        list.space(Space.WORLD, 2.5, 0, 0, 2.5, -450.123456, -275);
        list.ellipse(520, 388.25, 15, 6.3, rgba(0x96506e, 0.16));
        list.stood(red, 520, 410, 0.3, 30, -1.5, 0.8).alpha(0.7).grey(0.5);
        list.stood(alsoRed, 520, 410, 0, 30, 1, 1).alpha(0.6).blend(Blend.ADD);
        list.stood(blue, 520, 410, 0, 30, 1, 1);
        list.pushAt(10, 20, Math.PI / 3);
        list.sprite(blue, 1, 2, 3, 4).turn(0.5).scale(2).crop(0, 0, 0.5, 1).tint(rgba(0xffffff, 0.5));
        list.pop();
        list.ring(1, 2, 3, 4, rgb(0xff0000)).dash(5, 6);
        list.bar(0, 0, 30, 4, 2, 1 / 3, rgb(0x00ff00), rgba(0, 0.5));
        list.glow(1, 2, 3, rgb(0xffffff), rgba(0xffffff, 0)).middle(0.4, rgba(0xffffff, 0.5));
        list.rect(1, 2, 3, 4, rgb(0x00ffff)).outline(2, rgb(0x000000));
        list.wedge(1, 2, 3, 0.5, 0.25, rgba(0xff7896, 0.22)).fadeTo(rgba(0xff7896, 0));
        list.fan(0, 0, 50, [10, 0, 0, 10], rgb(0xffff00), rgba(0xffff00, 0)).blend(Blend.MULTIPLY);
        list.ribbon([0, 0, 5, 5], 3, rgb(0x0000ff));
        list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
        const target = new DrawTarget(64, 32);
        list.target(target);
        list.endTarget();
        list.sprite(target, 0, 0, 640, 320);
        const mask = new DataPicture(2, 2);
        mask.pixels[3] = 255;
        list.sprite(new HeldPicture(1344, 1344), 0, 0, 672, 672).crop(0, 0, 0.5, 0.5).greyBy(mask, 0.25, 0.25, 0.5, 0.5);
        list.backdrop(Effect.DOUBLE, 4, -2, 0.5, 0);
        const lines = drawLog(list);
        expect(lines[3].split(' ')[1]).toBe(lines[4].split(' ')[1]);
        expect(lines[3].split(' ')[1]).not.toBe(lines[5].split(' ')[1]);
        expect(lines.map((line) => line.replace(/#[0-9a-f]{14}/g, '<picture>'))).toMatchInlineSnapshot(`
          [
            "fill #d7f0cb",
            "space world 2.5,0,0,2.5,-450.1235,-275",
            "shape ellipse 520,388.25,15,6.3,0 rgba(150, 80, 110, 0.16)",
            "stood <picture> 520,410,0.3,30,-1.5,0.8 grey=0.5 a=0.7",
            "stood <picture> 520,410,0,30,1,1 a=0.6 b=add",
            "stood <picture> 520,410,0,30,1,1",
            "push 0.5,0.866,-0.866,0.5,10,20",
            "sprite <picture> 1,2,3,4 turn=0.5 scale=2,2 crop=0,0,0.5,1 tint=rgba(255, 255, 255, 0.5)",
            "pop",
            "shape ring 1,2,3,4,5,6,0 #ff0000",
            "shape bar 0,0,30,4,2,0.3333 #00ff00 rgba(0, 0, 0, 0.5)",
            "shape glow 1,2,3,0,0.4,1 #ffffff rgba(255, 255, 255, 0.5) rgba(255, 255, 255, 0)",
            "shape rect 1,2,3,4 #00ffff outline=2,#000000",
            "shape wedge 1,2,3,0.5,0.25 rgba(255, 120, 150, 0.22) fade=rgba(255, 120, 150, 0)",
            "fan 0,0,50 [10,0,0,10] #ffff00 rgba(255, 255, 0, 0) b=multiply",
            "ribbon [0,0,5,5] 3 #0000ff",
            "space screen 2,0,0,2,0,0",
            "target 64,32",
            "end target",
            "sprite target 64x32 0,0,640,320",
            "sprite held 1344x1344 0,0,672,672 crop=0,0,0.5,0.5 greyBy=data 2x2 8778f6d8 0.25,0.25,0.5,0.5",
            "backdrop double 4,-2,0.5,0 rgba(0, 0, 0, 0)",
          ]
        `);
    });

    it('names a data picture drawn as a sprite by its numbers, and writes a fan of a picture with its outline and box', () => {
        const list = new DrawList();
        const grid = new DataPicture(2, 2);
        grid.pixels[3] = 255;
        list.sprite(grid, 0, 0, 84, 84).crop(0, 0, 0.5, 0.5);
        list.fanOf(painted(40, 60, 'red'), 5, 5, [10, 5, 5, 10, 0, 5], -5, -5, 20, 20).alpha(0.5);
        expect(drawLog(list)).toMatchInlineSnapshot(`
          [
            "sprite data 2x2 8778f6d8 0,0,84,84 crop=0,0,0.5,0.5",
            "fan of #7dd453fead89cc 5,5 [10,5,5,10,0,5] box=-5,-5,20,20 a=0.5",
          ]
        `);
    });

    it('writes a strip with its pairs, a picture on one side of a line and a torn half with their lines, a turned rect with its turn', () => {
        const list = new DrawList();
        list.strip([0, 0, 10, 0, 5, 20, 5, 20], rgb(0x16040a));
        list.backdrop(Effect.TEAR, 0, 0, 0, 0, rgb(0x0b0207)).within(0, 0, 100, 50);
        list.tornHalf([0, 25, 100, 25], 0, 1, 12.5, 8000).alpha(0.5);
        list.sideOf(painted(40, 60, 'red'), [0, 25, 100, 25], 0, -1, 8000, 10, 0, 40, 60).crop(0, 0, 1, 0.5);
        list.rect(1, 2, 3, 4, rgb(0x00ffff), 0.5);
        expect(drawLog(list)).toMatchInlineSnapshot(`
          [
            "strip [0,0,10,0,5,20,5,20] #16040a",
            "backdrop tear 0,0,0,0 #0b0207 within=0,0,100,50",
            "torn half [0,25,100,25] n=0,1 reach=8000 shift=12.5 a=0.5",
            "side of #7dd453fead89cc [0,25,100,25] n=0,-1 reach=8000 box=10,0,40,60 crop=0,0,1,0.5",
            "shape rect 1,2,3,4 #00ffff turn=0.5",
          ]
        `);
    });
});

describe('a whole frame\'s list as lines', () => {
    it('names a target by its order in the frame and its clear colour, a held picture by what it took, and a stood texture with its size', () => {
        const list = new DrawList();
        const first = new DrawTarget(8, 8, rgba(0x000000, 0)), second = new DrawTarget(8, 8);
        const floor = new HeldPicture(1344, 1344), other = new HeldPicture(1344, 1344);
        list.space(Space.SCREEN, 2, 0, 0, 2, 0, 0);
        list.target(second);
        list.endTarget();
        list.target(first);
        list.endTarget();
        list.sprite(first, 0, 0, 8, 8);
        list.sprite(second, 0, 0, 8, 8);
        list.sprite(floor, 0, 0, 672, 672);
        list.sprite(other, 0, 0, 672, 672);
        list.stood(painted(40, 60, 'red'), 520, 410, 0, 30, 1, 1);
        const lines = frameLog(list, new Map([[floor, '#floor'], [other, '#other']]));
        expect(lines.map((line) => line.replace(/#[0-9a-f]{14}/g, '<picture>'))).toMatchInlineSnapshot(`
          [
            "space screen 2,0,0,2,0,0",
            "target #1 8,8 clear=#000000",
            "end target",
            "target #2 8,8 clear=rgba(0, 0, 0, 0)",
            "end target",
            "sprite target#2 8x8 0,0,8,8",
            "sprite target#1 8x8 0,0,8,8",
            "sprite held #floor 1344x1344 0,0,672,672",
            "sprite held #other 1344x1344 0,0,672,672",
            "stood <picture> 40x60 520,410,0,30,1,1",
          ]
        `);
    });
});

// --- Every number that changes the picture -----------------------------------------------------------------------------------------------

/** An enum's members as `NAME=value`, in order. */
const members = (values : Record<string, string | number>) => Object.entries(values).filter(([name]) => Number.isNaN(Number(name))).map(([name, value]) => `${name}=${value}`);
/** A class's own methods and getters, but its constructor. */
const methodsOf = (prototype : object) => Object.getOwnPropertyNames(prototype).filter((name) => name !== 'constructor').sort();

/** A number moved enough to show: 1 to 0 (an alpha, a scale, a flag), a whole number up one (a kind, a count, an index), anything else by 0.37. */
const moved = (value : number) => value === 1 ? 0 : Number.isInteger(value) ? value + 1 : value + 0.37;

/** What one of a command's inputs is changed to. */
interface Change {
    readonly field? : number;
    readonly point? : number;
    readonly side? : Picture;
    readonly mask? : DataPicture;
}

/** The list as `frameLog` reads it, but with one of command `at`'s inputs changed. */
function changed(list : DrawList, at : number, change : Change) : DrawList {
    const points = Float64Array.from(list.points);
    if (change.point !== undefined) points[change.point] = moved(points[change.point]);
    const number = (i : number, field : number) => i === at && field === change.field ? moved(list.number(i, field)) : list.number(i, field);
    return {
        count: list.count,
        points,
        number,
        op: (i : number) => number(i, At.OP),
        side: (i : number) => i === at && change.side !== undefined ? change.side : list.side(i),
        mask: (i : number) => i === at && change.mask !== undefined ? change.mask : list.mask(i),
    } as unknown as DrawList;
}

/** The fields of a colour from `from`: red, green, blue, alpha. */
const colour = (from : number) => [from, from + 1, from + 2, from + 3];
const range = (from : number, to : number) => Array.from({ length: to - from + 1 }, (_, k) => from + k);

const TEXTURE = painted(40, 60, 'red'), OTHER_TEXTURE = painted(40, 60, 'blue');
const MASK = new DataPicture(2, 2), OTHER_MASK = new DataPicture(2, 2);
OTHER_MASK.pixels[3] = 255;
const HELD = new HeldPicture(64, 64), OTHER_HELD = new HeldPicture(64, 64);
const HELD_NAMES = new Map([[HELD, '#one'], [OTHER_HELD, '#two']]);
const TARGET = new DrawTarget(16, 16, rgba(0x102030, 0.5)), OTHER_TARGET = new DrawTarget(32, 16);
const POINTS = [1.5, 2.5, 10.5, 2.5, 6.5, 9.5, 3.5, 7.5];

/**
 * A command with every option it takes set, added last to a list: which numbers of its record are its own (each must move its
 * line), how many of the list's points are its, and what else its picture or paint could be.
 */
interface Sample {
    readonly name : string;
    readonly add : (list : DrawList) => void;
    readonly fields : readonly number[];
    readonly points? : number;
    readonly otherSide? : Picture;
    readonly otherMask? : DataPicture;
}

const COMMON = [At.OP, At.ALPHA, At.BLEND];
const SHAPE = [...COMMON, ShapeAt.KIND];

const SAMPLES : readonly Sample[] = [
    { name: 'space', add: (list) => list.space(Space.WORLD, 2.5, 0.1, 0.2, 2.5, 5.5, 6.5), fields: [At.OP, At.SPACE, ...range(MatrixAt.A, MatrixAt.F)] },
    { name: 'push', add: (list) => list.push(2.5, 0.1, 0.2, 2.5, 5.5, 6.5), fields: [At.OP, ...range(MatrixAt.A, MatrixAt.F)] },
    {
        name: 'pop',
        add: (list) => {
            list.push(1, 0, 0, 1, 0, 0);
            list.pop();
        },
        fields: [At.OP],
    },
    {
        name: 'sprite',
        add: (list) => list.sprite(TEXTURE, 1.5, 2.5, 3.5, 4.5).turn(0.5).scale(2.5, 3.5).crop(0.1, 0.2, 0.3, 0.4).tint(rgba(0x336699, 0.5)).grey(0.25)
            .greyBy(MASK, 0.15, 0.25, 0.35, 0.45).alpha(0.5).blend(Blend.ADD).look(2),
        // The mask's index in the side table is changed by giving it another mask.
        fields: [...COMMON, ...range(SpriteAt.X, SpriteAt.GREY), ...range(SpriteAt.MASK_X, SpriteAt.LOOK)],
        otherSide: OTHER_TEXTURE,
        otherMask: OTHER_MASK,
    },
    { name: 'sprite of a target', add: (list) => list.sprite(TARGET, 1.5, 2.5, 3.5, 4.5), fields: [...COMMON, ...range(SpriteAt.X, SpriteAt.HEIGHT)], otherSide: OTHER_TARGET },
    { name: 'sprite of a held picture', add: (list) => list.sprite(HELD, 1.5, 2.5, 3.5, 4.5), fields: [...COMMON, ...range(SpriteAt.X, SpriteAt.HEIGHT)], otherSide: OTHER_HELD },
    { name: 'sprite of a data picture', add: (list) => list.sprite(MASK, 1.5, 2.5, 3.5, 4.5), fields: [...COMMON, ...range(SpriteAt.X, SpriteAt.HEIGHT)], otherSide: OTHER_MASK },
    {
        name: 'stood',
        add: (list) => list.stood(TEXTURE, 1.5, 2.5, 0.5, 3.5, -1.5, 0.75).tint(rgba(0x336699, 0.5)).grey(0.25).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, ...range(StoodAt.X, StoodAt.GREY)],
        // The same picture stood at another size.
        otherSide: new Texture(TEXTURE.img, 30, 60, 4),
    },
    {
        name: 'disc',
        add: (list) => list.disc(1.5, 2.5, 3.5, rgba(0x336699, 0.5)).fadeTo(rgba(0x996633, 0.25)).outline(1.5, rgba(0x669933, 0.75)).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ShapeAt.P0, ShapeAt.P1, ShapeAt.P2, ...colour(ShapeAt.COLOUR_0), ShapeAt.FADES, ...colour(ShapeAt.FADE_COLOUR), ShapeAt.OUTLINE_WIDTH,
            ...colour(ShapeAt.OUTLINE_COLOUR)],
    },
    {
        name: 'ellipse',
        add: (list) => list.ellipse(1.5, 2.5, 3.5, 4.5, rgba(0x336699, 0.5), 0.5).outline(1.5, rgba(0x669933, 0.75)).dash(3.5, 2.5, 1.5).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P4), ...colour(ShapeAt.COLOUR_0), ShapeAt.OUTLINE_WIDTH, ...colour(ShapeAt.OUTLINE_COLOUR),
            ShapeAt.OUTLINE_DASH, ShapeAt.OUTLINE_GAP, ShapeAt.OUTLINE_DASH_OFFSET],
    },
    {
        name: 'ring',
        add: (list) => list.ring(1.5, 2.5, 3.5, 4.5, rgba(0x336699, 0.5)).dash(5.5, 6.5, 7.5).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P6), ...colour(ShapeAt.COLOUR_0)],
    },
    {
        name: 'arc',
        add: (list) => list.arc(1.5, 2.5, 3.5, 4.5, 0.5, 0.25, rgba(0x336699, 0.5)).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P5), ...colour(ShapeAt.COLOUR_0)],
    },
    {
        name: 'wedge',
        add: (list) => list.wedge(1.5, 2.5, 3.5, 0.5, 0.25, rgba(0x336699, 0.5)).fadeTo(rgba(0x996633, 0.25)).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P4), ...colour(ShapeAt.COLOUR_0), ShapeAt.FADES, ...colour(ShapeAt.FADE_COLOUR)],
    },
    {
        name: 'bar',
        add: (list) => list.bar(1.5, 2.5, 3.5, 4.5, 0.5, 0.25, rgba(0x336699, 0.5), rgba(0x996633, 0.25)).outline(1.5, rgba(0x669933, 0.75)).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P5), ...colour(ShapeAt.COLOUR_0), ...colour(ShapeAt.COLOUR_1), ShapeAt.OUTLINE_WIDTH, ...colour(ShapeAt.OUTLINE_COLOUR)],
    },
    {
        name: 'capsule',
        add: (list) => list.capsule(1.5, 2.5, 3.5, 4.5, 0.5, rgba(0x336699, 0.5)).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P4), ...colour(ShapeAt.COLOUR_0)],
    },
    {
        name: 'glow',
        add: (list) => list.glow(1.5, 2.5, 3.5, rgba(0x336699, 0.5), rgba(0x996633, 0.25)).middle(0.4, rgba(0x669933, 0.75)).from(0.2).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P5), ...colour(ShapeAt.COLOUR_0), ...colour(ShapeAt.COLOUR_1), ...colour(ShapeAt.COLOUR_2)],
    },
    {
        name: 'rect',
        add: (list) => list.rect(1.5, 2.5, 3.5, 4.5, rgba(0x336699, 0.5), 0.5).outline(1.5, rgba(0x669933, 0.75)).alpha(0.5).blend(Blend.ADD),
        fields: [...SHAPE, ...range(ShapeAt.P0, ShapeAt.P4), ...colour(ShapeAt.COLOUR_0), ShapeAt.OUTLINE_WIDTH, ...colour(ShapeAt.OUTLINE_COLOUR)],
    },
    {
        name: 'fan',
        add: (list) => list.fan(1.5, 2.5, 50.5, POINTS, rgba(0x336699, 0.5), rgba(0x996633, 0.25)).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, FanAt.X, FanAt.Y, FanAt.RANGE, FanAt.FROM, FanAt.COUNT, ...colour(FanAt.INNER), ...colour(FanAt.OUTER)],
        points: POINTS.length,
    },
    {
        name: 'fan of a picture',
        add: (list) => list.fanOf(TEXTURE, 1.5, 2.5, POINTS, -5.5, -6.5, 20.5, 21.5).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, FanAt.X, FanAt.Y, FanAt.FROM, FanAt.COUNT, ...range(FanAt.LEFT, FanAt.HEIGHT)],
        points: POINTS.length,
        otherSide: OTHER_TEXTURE,
    },
    {
        name: 'ribbon',
        add: (list) => list.ribbon(POINTS, 3.5, rgba(0x336699, 0.5)).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, RibbonAt.FROM, RibbonAt.COUNT, RibbonAt.WIDTH, ...colour(RibbonAt.COLOUR)],
        points: POINTS.length,
    },
    { name: 'fill', add: (list) => list.fill(rgba(0x336699, 0.5)).alpha(0.5).blend(Blend.ADD), fields: [...COMMON, ...colour(FillAt.COLOUR)] },
    // Another target of the same size, cleared to another colour.
    { name: 'target', add: (list) => list.target(TARGET), fields: [At.OP, TargetAt.WIDTH, TargetAt.HEIGHT], otherSide: new DrawTarget(16, 16, rgba(0x302010, 0.5)) },
    {
        name: 'end target',
        add: (list) => {
            list.target(TARGET);
            list.endTarget();
        },
        fields: [At.OP],
    },
    {
        name: 'backdrop',
        add: (list) => list.backdrop(Effect.DOUBLE, 1.5, 2.5, 3.5, 4.5, rgba(0x336699, 0.5)).within(5.5, 6.5, 7.5, 8.5).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, ...range(BackdropAt.EFFECT, BackdropAt.HEIGHT), ...colour(BackdropAt.COLOUR)],
    },
    {
        name: 'strip',
        add: (list) => list.strip(POINTS, rgba(0x336699, 0.5)).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, StripAt.FROM, StripAt.COUNT, ...colour(StripAt.COLOUR)],
        points: POINTS.length,
    },
    {
        name: 'side of a picture',
        add: (list) => list.sideOf(TEXTURE, POINTS, 0.6, 0.8, 80.5, 1.5, 2.5, 30.5, 40.5).crop(0.1, 0.2, 0.3, 0.4).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, ...range(SideAt.FROM, SideAt.CROP_HEIGHT)],
        points: POINTS.length,
        otherSide: OTHER_TEXTURE,
    },
    {
        name: 'torn half',
        add: (list) => list.tornHalf(POINTS, 0.6, 0.8, 12.5, 80.5).alpha(0.5).blend(Blend.ADD),
        fields: [...COMMON, ...range(SideAt.FROM, SideAt.SHIFT)],
        points: POINTS.length,
    },
    { name: 'clip', add: (list) => list.clipTo(1.5, 2.5, 3.5, 4.5), fields: [At.OP, ...range(ClipAt.LEFT, ClipAt.HEIGHT)] },
    { name: 'custom', add: (list) => list.custom(3, { logLine: () => 'lights 2' }), fields: [At.OP, CustomAt.KIND, CustomAt.LOG_LINE] },
    {
        name: 'unclip',
        add: (list) => {
            list.clipTo(0, 0, 1, 1);
            list.unclip();
        },
        fields: [At.OP],
    },
];

/** The list a sample makes, and its command's place in it. */
function sampled(sample : Sample) : { list : DrawList, at : number } {
    const list = new DrawList();
    sample.add(list);
    return { list, at: list.count - 1 };
}

describe('what the log knows of the list', () => {
    it('knows every command, shape, option and field there is', () => {
        // One added to DrawRecord.ts or DrawList.ts fails this: teach drawLog to write it, give it a sample below (or add its fields to
        // one), then add it here.
        const known = {
            ops: members(Op), shapes: members(Shape), blends: members(Blend), effects: members(Effect), spaces: members(Space),
            at: members(At), matrixAt: members(MatrixAt), spriteAt: members(SpriteAt), stoodAt: members(StoodAt), shapeAt: members(ShapeAt), fanAt: members(FanAt),
            ribbonAt: members(RibbonAt), stripAt: members(StripAt), sideAt: members(SideAt), clipAt: members(ClipAt), fillAt: members(FillAt),
            targetAt: members(TargetAt), backdropAt: members(BackdropAt), customAt: members(CustomAt), stride: STRIDE,
            commands: methodsOf(DrawList.prototype), options: methodsOf(Object.getPrototypeOf(new DrawList().disc(0, 0, 1, rgb(0))) as object),
        };
        expect(known).toMatchInlineSnapshot(`
          {
            "at": [
              "OP=0",
              "SPACE=1",
              "MATRIX=2",
              "ALPHA=3",
              "BLEND=4",
              "SIDE=5",
              "FIRST=6",
            ],
            "backdropAt": [
              "EFFECT=6",
              "P0=7",
              "P1=8",
              "P2=9",
              "P3=10",
              "LEFT=11",
              "TOP=12",
              "WIDTH=13",
              "HEIGHT=14",
              "COLOUR=15",
            ],
            "blends": [
              "NORMAL=0",
              "ADD=1",
              "MULTIPLY=2",
              "SCREEN=3",
            ],
            "clipAt": [
              "LEFT=6",
              "TOP=7",
              "WIDTH=8",
              "HEIGHT=9",
            ],
            "commands": [
              "arc",
              "backdrop",
              "bar",
              "capsule",
              "clipTo",
              "colour",
              "count",
              "custom",
              "disc",
              "ellipse",
              "endTarget",
              "fan",
              "fanOf",
              "fill",
              "glow",
              "logLine",
              "mask",
              "matrices",
              "number",
              "op",
              "payload",
              "points",
              "pop",
              "push",
              "pushAt",
              "pushSpace",
              "rect",
              "reset",
              "ribbon",
              "ring",
              "side",
              "sideCount",
              "sideOf",
              "space",
              "sprite",
              "stood",
              "strip",
              "target",
              "tornHalf",
              "unclip",
              "wedge",
            ],
            "customAt": [
              "KIND=6",
              "LOG_LINE=7",
            ],
            "effects": [
              "GREY=0",
              "TEAR=1",
              "DOUBLE=2",
            ],
            "fanAt": [
              "X=6",
              "Y=7",
              "RANGE=8",
              "FROM=9",
              "COUNT=10",
              "LEFT=11",
              "TOP=12",
              "WIDTH=13",
              "HEIGHT=14",
              "INNER=15",
              "OUTER=19",
            ],
            "fillAt": [
              "COLOUR=15",
            ],
            "matrixAt": [
              "A=6",
              "B=7",
              "C=8",
              "D=9",
              "E=10",
              "F=11",
            ],
            "ops": [
              "SPACE=0",
              "PUSH=1",
              "POP=2",
              "SPRITE=3",
              "STOOD=4",
              "SHAPE=5",
              "FAN=6",
              "RIBBON=7",
              "FILL=8",
              "TARGET=9",
              "END_TARGET=10",
              "BACKDROP=11",
              "STRIP=12",
              "SIDE=13",
              "CLIP=14",
              "UNCLIP=15",
              "CUSTOM=16",
            ],
            "options": [
              "alpha",
              "at",
              "blend",
              "crop",
              "dash",
              "fadeTo",
              "flip",
              "from",
              "grey",
              "greyBy",
              "look",
              "middle",
              "outline",
              "scale",
              "tint",
              "turn",
              "within",
            ],
            "ribbonAt": [
              "FROM=6",
              "COUNT=7",
              "WIDTH=8",
              "COLOUR=15",
            ],
            "shapeAt": [
              "KIND=6",
              "P0=7",
              "P1=8",
              "P2=9",
              "P3=10",
              "P4=11",
              "P5=12",
              "P6=13",
              "P7=14",
              "COLOUR_0=15",
              "COLOUR_1=19",
              "COLOUR_2=23",
              "FADES=13",
              "OUTLINE_WIDTH=14",
              "FADE_COLOUR=19",
              "OUTLINE_COLOUR=23",
              "OUTLINE_DASH=19",
              "OUTLINE_GAP=20",
              "OUTLINE_DASH_OFFSET=21",
            ],
            "shapes": [
              "DISC=0",
              "ELLIPSE=1",
              "RING=2",
              "ARC=3",
              "WEDGE=4",
              "BAR=5",
              "CAPSULE=6",
              "GLOW=7",
              "RECT=8",
            ],
            "sideAt": [
              "FROM=6",
              "COUNT=7",
              "NX=8",
              "NY=9",
              "REACH=10",
              "SHIFT=11",
              "LEFT=12",
              "TOP=13",
              "WIDTH=14",
              "HEIGHT=15",
              "CROP_X=16",
              "CROP_Y=17",
              "CROP_WIDTH=18",
              "CROP_HEIGHT=19",
            ],
            "spaces": [
              "WORLD=0",
              "SCREEN=1",
              "TARGET=2",
            ],
            "spriteAt": [
              "X=6",
              "Y=7",
              "WIDTH=8",
              "HEIGHT=9",
              "TURN=10",
              "SCALE_X=11",
              "SCALE_Y=12",
              "CROP_X=13",
              "CROP_Y=14",
              "CROP_WIDTH=15",
              "CROP_HEIGHT=16",
              "TINT_RED=17",
              "TINT_GREEN=18",
              "TINT_BLUE=19",
              "TINT_ALPHA=20",
              "GREY=21",
              "MASK=22",
              "MASK_X=23",
              "MASK_Y=24",
              "MASK_WIDTH=25",
              "MASK_HEIGHT=26",
              "LOOK=27",
            ],
            "stoodAt": [
              "X=6",
              "FOOT_LINE=7",
              "ANGLE=8",
              "PIVOT=9",
              "SCALE_X=10",
              "SCALE_Y=11",
              "TINT_RED=12",
              "TINT_GREEN=13",
              "TINT_BLUE=14",
              "TINT_ALPHA=15",
              "GREY=16",
            ],
            "stride": 28,
            "stripAt": [
              "FROM=6",
              "COUNT=7",
              "COLOUR=15",
            ],
            "targetAt": [
              "WIDTH=6",
              "HEIGHT=7",
            ],
          }
        `);
    });

    it('has a sample of every command and every shape', () => {
        const ops = new Set<number>(), shapes = new Set<number>();
        for (const sample of SAMPLES) {
            const { list, at } = sampled(sample);
            ops.add(list.op(at));
            if (list.op(at) === Op.SHAPE) shapes.add(list.number(at, ShapeAt.KIND));
        }
        const missing = (values : Record<string, string | number>, seen : Set<number>) => Object.entries(values).filter(([, value]) => typeof value === 'number' && !seen.has(value));
        expect(missing(Op, ops)).toEqual([]);
        expect(missing(Shape, shapes)).toEqual([]);
    });

    for (const sample of SAMPLES) {
        it(`writes every number, point and picture of a ${sample.name} that changes what's drawn`, () => {
            const { list, at } = sampled(sample);
            const line = frameLog(list, HELD_NAMES)[at];
            const unread : string[] = [];
            const check = (what : string, change : Change) => {
                let now : string;
                try {
                    now = frameLog(changed(list, at, change), HELD_NAMES)[at];
                } catch {
                    // Reading a changed index or count that leads nowhere: it was read.
                    return;
                }
                if (now === line) unread.push(what);
            };
            for (const field of sample.fields) check(`field ${field}`, { field });
            for (let point = 0; point < (sample.points ?? 0); point++) check(`point ${point}`, { point });
            if (sample.otherSide !== undefined) check('its picture', { side: sample.otherSide });
            if (sample.otherMask !== undefined) check('its mask', { mask: sample.otherMask });
            expect(unread, line).toEqual([]);
        });
    }
});
