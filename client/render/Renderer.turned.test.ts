import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Canvas } from './Canvas';
import { Renderer } from './Renderer';
import type { Texture } from './Texture';
import { sprite } from './spriteCache';
import { At, Op, SpriteAt } from './draw/DrawRecord';
import { Blend } from './draw/Blend';
import { CameraPose } from '../../contract/frame/CameraPose';
import { FrameCore } from '../../contract/frame/FrameCore';
import { SpriteInstance } from '../../contract/frame/SpriteInstance';
import { TextureTable, trackingDocument } from '../testing/fakeCanvas';
import { KeepingExecutor } from '../testing/drawLog';

const textures = new TextureTable();

beforeEach(() => {
    vi.stubGlobal('document', trackingDocument);
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function scene(look = 0) {
    const canvas = { pixelRatio: 1, width: 800, height: 600, element: { width: 800, height: 600 } } as unknown as Canvas;
    const executor = new KeepingExecutor();
    const renderer = new Renderer(canvas, textures, executor);
    renderer.turnedLook = look;
    renderer.addWorldDrawing(0, renderer.turnedEntities);
    const paint = (...instances : SpriteInstance[]) => {
        const frame = new FrameCore();
        const pose = new CameraPose();
        pose.x = 400;
        pose.y = 300;
        pose.screenCentreX = 400;
        pose.screenCentreY = 300;
        pose.zoom = 1;
        pose.left = 0;
        pose.top = 0;
        frame.camera = pose;
        for (const instance of instances) Object.assign(frame.sprites.next(), instance);
        renderer.paint(frame, 1);
        const list = executor.list!;
        const sprites : { box : number[]; turn : number; scale : number[]; alpha : number; blend : number; look : number }[] = [];
        for (let i = 0; i < list.count; i++) {
            if (list.op(i) !== Op.SPRITE) continue;
            const at = (field : number) => list.number(i, field);
            sprites.push({
                box: [at(SpriteAt.X), at(SpriteAt.Y), at(SpriteAt.WIDTH), at(SpriteAt.HEIGHT)], turn: at(SpriteAt.TURN),
                scale: [at(SpriteAt.SCALE_X), at(SpriteAt.SCALE_Y)], alpha: at(At.ALPHA), blend: at(At.BLEND), look: at(SpriteAt.LOOK),
            });
        }
        return sprites;
    };
    return paint;
}

function wearing(texture : Texture, x : number, y : number) : SpriteInstance {
    const instance = new SpriteInstance();
    instance.sprite = textures.wear(texture);
    instance.x = x;
    instance.y = y;
    return instance;
}

const middleOf = (box : number[]) => [box[0] + box[2] / 2, box[1] + box[3] / 2];

describe('Renderer: entities lying flat, turned by their facing', () => {
    it('centres each on its point, turned by spin and tilt, scaled and mirrored about its middle', () => {
        const paint = scene();
        const texture = sprite('turned-flat-plain', 30, 20, 0, () => {});
        const facing = wearing(texture, 200, 150);
        facing.spin = 1.25;
        facing.tilt = 0.25;
        facing.flipX = true;
        facing.scaleX = 1.5;
        const [drawn] = paint(facing);
        expect(middleOf(drawn.box)).toEqual([200, 150]);
        expect(drawn.box.slice(2)).toEqual([30, 20]);
        expect(drawn.turn).toBe(1.5);
        expect(drawn.scale).toEqual([-1.5, 1]);
    });

    it('puts its middle liftY ahead of its point, turning with it, and moves it by hop and raise', () => {
        const paint = scene();
        const texture = sprite('turned-flat-lifted', 10, 40, 8, () => {});
        const ahead = wearing(texture, 100, 100);
        ahead.spin = Math.PI / 2;
        const hopping = wearing(texture, 300, 100);
        hopping.offsetY = -3;
        hopping.raise = -2;
        const [turned, hopped] = paint(ahead, hopping);
        const [x, y] = middleOf(turned.box);
        // Facing right (a quarter turn): ahead is to the right.
        expect(x).toBeCloseTo(108, 10);
        expect(y).toBeCloseTo(100, 10);
        expect(middleOf(hopped.box)).toEqual([300, 100 - 8 - 5]);
    });

    it('trails ghosts, then itself, then its flash added over it, all with the look it is set to', () => {
        const paint = scene(3);
        const texture = sprite('turned-flat-ghosts', 10, 10, 0, () => {});
        const spinning = wearing(texture, 50, 50);
        spinning.blurGhosts = 2;
        spinning.blurStep = 0.1;
        spinning.flash = 0.5;
        spinning.opacity = 0.75;
        const drawn = paint(spinning);
        expect(drawn.map((each) => each.turn)).toEqual([-0.2, -0.1, 0, 0]);
        expect(drawn.map((each) => each.blend)).toEqual([Blend.NORMAL, Blend.NORMAL, Blend.NORMAL, Blend.ADD]);
        expect(drawn[3].alpha).toBe(0.5);
        expect(drawn.map((each) => each.look)).toEqual([3, 3, 3, 3]);
    });
});
