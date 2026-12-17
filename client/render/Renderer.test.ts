import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Canvas } from './Canvas';
import { Renderer } from './Renderer';
import { rgb } from './draw/colour';
import type { Texture, TextureSource } from './Texture';
import { sprite } from './spriteCache';
import { CameraPose } from '../../contract/frame/CameraPose';
import { FrameCore } from '../../contract/frame/FrameCore';
import { SpriteInstance } from '../../contract/frame/SpriteInstance';
import { TextureTable, TrackingCanvas, trackingContext, trackingDocument } from '../testing/fakeCanvas';
import { replayOnCanvas } from '../testing/canvasReplay';
import { KeepingExecutor } from '../testing/drawLog';

/*
 * The renderer paints a frame: these build frames by hand (a camera pose and a list of sprites) with the
 * very numbers the pins were first taken with off entities and a camera, and read the frame's draw list, played as the canvas
 * once drew it (`replayOnCanvas`) so the pins keep the numbers they were written with. How the simulation turns its
 * entities into a frame is pinned in sim/game/world/FrameBuilder.test.ts, and the two together in
 * app/paintFromEntities.test.ts.
 */

/** The pictures the pinned entities wear, by the sprite reference each is handed. */
const textures = new TextureTable();

const SCREEN_CENTRE = { x: 600, y: 300 };
/** Canvas pixels to a css pixel: big, so the shake's rounded offset keeps plenty of its digits. */
const PIXEL_RATIO = 10000;

/** A camera pose looking at (x, y), as the camera would have it with the screen's middle at `centre` and this zoom. */
function poseAt(centre : { x : number; y : number }, x : number, y : number, zoom : number) : CameraPose {
    const pose = new CameraPose();
    pose.x = x;
    pose.y = y;
    pose.screenCentreX = centre.x;
    pose.screenCentreY = centre.y;
    pose.zoom = zoom;
    pose.left = x - centre.x * (1 / zoom);
    pose.top = y - centre.y * (1 / zoom);
    pose.right = x + centre.x * (1 / zoom);
    pose.bottom = y + centre.y * (1 / zoom);
    return pose;
}

/** A frame with no sprites, its camera looking at the screen's middle. */
function emptyFrame(centre : { x : number; y : number }) : FrameCore {
    const frame = new FrameCore();
    frame.camera = poseAt(centre, centre.x, centre.y, 1);
    return frame;
}

/** A renderer, the camera's view starting at the origin, with every shake rolled as far right as it goes. */
function shakingRenderer() {
    const canvas = {
        pixelRatio: PIXEL_RATIO,
        width: SCREEN_CENTRE.x * 2,
        height: SCREEN_CENTRE.y * 2,
        element: { width: 0, height: 0 },
    } as unknown as Canvas;
    const renderer = new Renderer(canvas, textures, new KeepingExecutor());
    const frame = emptyFrame(SCREEN_CENTRE);
    vi.spyOn(Math, 'random').mockReturnValue(1);
    /** How far the world was shifted sideways by the last paint's shake, in world pixels: from the matrix it was drawn under. */
    const lastShake = () => renderer.worldMatrix[4] / PIXEL_RATIO * 2;
    return { renderer, frame, lastShake };
}

describe('Renderer', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('fades a shake by game time, whatever the frame rate', () => {
        const at60 = shakingRenderer();
        const at120 = shakingRenderer();
        at60.renderer.shake(10);
        at120.renderer.shake(10);
        for (let frame = 0; frame < 3; frame++) at60.renderer.paint(at60.frame, 1 / 6);
        for (let frame = 0; frame < 6; frame++) at120.renderer.paint(at120.frame, 1 / 12);
        // The same half second of shaking has left the same amount of shake for the next paint.
        at60.renderer.paint(at60.frame, 1 / 6);
        at120.renderer.paint(at120.frame, 1 / 12);
        expect(at60.lastShake()).toBeLessThan(10 * 0.82 ** 2);
        expect(at120.lastShake()).toBeCloseTo(at60.lastShake(), 3);
    });

    it('rolls a shake before fading it', () => {
        const { renderer, frame, lastShake } = shakingRenderer();
        renderer.shake(10);
        renderer.paint(frame, 1 / 6);
        expect(lastShake()).toBeCloseTo(10, 3);
        renderer.paint(frame, 1 / 6);
        expect(lastShake()).toBeCloseTo(10 * 0.82, 3);
    });

    it('leaves a shake as it is on a paint with no frame behind it', () => {
        const { renderer, frame, lastShake } = shakingRenderer();
        renderer.shake(10);
        renderer.paint(frame);
        renderer.paint(frame);
        renderer.paint(frame);
        expect(lastShake()).toBeCloseTo(10, 3);
    });
});

/**
 * Where the renderer puts every sprite, pinned to the bit: the matrix, alpha, blend and rectangles of
 * each thing it paints, for every way a sprite can be drawn. Built only from frames made by hand and
 * `sprite()`, so it holds while what's behind them is rearranged.
 */

const PIN_CENTRE = { x: 400, y: 300 };
const PIN_RATIO = 2;
const ZOOM = 1.25;
/** The camera looks at this, so the view's top left is (180, 110). */
const CAMERA_AT = { x: 500, y: 350 };

/** A sprite labelled for what's painted (its image is a TrackingCanvas), 2 canvas pixels to a texture unit. */
function labelled(name : string, width : number, height : number, liftY : number) : Texture {
    const texture = sprite(`renderer-pin-${name}`, width, height, liftY, () => {});
    canvasOf(texture).label = name;
    return texture;
}

const canvasOf = (texture : Texture) => texture.img as unknown as TrackingCanvas;

/** Something standing in the frame, wearing this texture, at (x, y). */
function standing(texture : Texture, x : number, y : number, shadowRadius = 0) : SpriteInstance {
    const instance = new SpriteInstance();
    instance.sprite = textures.wear(texture);
    instance.shadowRadius = shadowRadius;
    instance.x = x;
    instance.y = y;
    return instance;
}

/** The things lying flat on the floor: each frame lists them first, before everything standing. */
const lyingFlat = new Set<SpriteInstance>();

function flat(texture : Texture, x : number, y : number) : SpriteInstance {
    const instance = standing(texture, x, y);
    lyingFlat.add(instance);
    return instance;
}

/** Something wearing nothing (a pickup not yet dressed): only its shadow is drawn. */
function undressed(x : number, y : number) : SpriteInstance {
    const instance = new SpriteInstance();
    instance.shadowRadius = 13;
    instance.x = x;
    instance.y = y;
    return instance;
}

/** How each is drawn: the instance itself, as the frame has it. */
const materialOf = (instance : SpriteInstance) => instance;

/** The layers a scene draws at: the renderer's own passes over the entities, with room round them for a test's own drawings. */
enum PinLayer { BACKGROUND, SHADOWS, FLAT, FLOOR, STANDING, OVER }

function scene() {
    const tracking = trackingContext();
    const canvas = {
        pixelRatio: PIN_RATIO,
        width: PIN_CENTRE.x * 2,
        height: PIN_CENTRE.y * 2,
        element: { width: PIN_CENTRE.x * 2 * PIN_RATIO, height: PIN_CENTRE.y * 2 * PIN_RATIO },
    } as unknown as Canvas;
    const executor = new KeepingExecutor();
    const renderer = new Renderer(canvas, textures, executor);
    let greyCopy : ((img : TextureSource) => TextureSource) | null = null;
    renderer.addWorldDrawing(PinLayer.SHADOWS, renderer.shadows);
    renderer.addWorldDrawing(PinLayer.FLAT, renderer.flatEntities);
    renderer.addWorldDrawing(PinLayer.STANDING, renderer.standingEntities);
    const greys = new Map<TextureSource, TrackingCanvas>();
    const withGrey = () => {
        greyCopy = (img) => {
            let grey = greys.get(img);
            if (grey === undefined) {
                grey = new TrackingCanvas();
                grey.label = `${(img as unknown as TrackingCanvas).label} grey`;
                grey.width = img.width;
                grey.height = img.height;
                greys.set(img, grey);
            }
            return grey as unknown as TextureSource;
        };
    };
    /** Paints a frame of these, the flat ones before the first standing, and gives back what was painted, the background's fill left out. */
    const paint = (...instances : SpriteInstance[]) => {
        const frame = new FrameCore();
        frame.camera = poseAt(PIN_CENTRE, CAMERA_AT.x, CAMERA_AT.y, ZOOM);
        for (const instance of instances) Object.assign(frame.sprites.next(), instance);
        const firstStanding = instances.findIndex((instance) => !lyingFlat.has(instance));
        frame.sprites.firstStanding = firstStanding === -1 ? instances.length : firstStanding;
        renderer.paint(frame, 1);
        replayOnCanvas(tracking.context, executor.list!, PIN_CENTRE.x * 2 * PIN_RATIO, PIN_CENTRE.y * 2 * PIN_RATIO, greyCopy);
        const lines = tracking.take();
        expect(lines[0]).toBe('fillRect [0, 0, 1600, 1200] matrix [1, 0, 0, 1, 0, 0] fill #d7f0cb');
        return lines.slice(1);
    };
    return { renderer, paint, withGrey };
}

describe('Renderer: where it puts sprites', () => {
    beforeEach(() => {
        vi.stubGlobal('document', trackingDocument);
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('stands a sprite on its feet, lifted by its liftY', () => {
        const { paint } = scene();
        expect(paint(
            standing(labelled('lifted', 40, 60, 4), 520, 380),
            standing(labelled('grounded', 36, 44, 0), 433.3, 401.7),
            standing(labelled('odd', 27, 33, 2.5), 610.25, 299.125),
        )).toMatchInlineSnapshot(`
          [
            "drawImage lifted [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 850, 740]",
            "drawImage grounded [0, 0, 72, 88] -> [-18, -44, 36, 44] matrix [2.5, 0, 0, 2.5, 633.25, 784.25]",
            "drawImage odd [0, 0, 54, 66] -> [-13.5, -33, 27, 33] matrix [2.5, 0, 0, 2.5, 1075.625, 507.8125]",
          ]
        `);
    });

    it('scales and flips about the foot line', () => {
        const { paint } = scene();
        const texture = labelled('scaled', 40, 60, 4);
        const wide = standing(texture, 520, 380);
        materialOf(wide).scaleX = 1.5;
        materialOf(wide).scaleY = 0.75;
        const flipped = standing(texture, 470.5, 360.25);
        materialOf(flipped).flipX = true;
        const both = standing(texture, 560, 330);
        materialOf(both).flipX = true;
        materialOf(both).scaleX = 0.85;
        materialOf(both).scaleY = 1.15;
        expect(paint(wide, flipped, both)).toMatchInlineSnapshot(`
          [
            "drawImage scaled [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [3.75, 0, 0, 1.875, 850, 740]",
            "drawImage scaled [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [-2.5, 0, 0, 2.5, 726.25, 690.625]",
            "drawImage scaled [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [-2.125, 0, 0, 2.875, 950, 615]",
          ]
        `);
    });

    it('turns by tilt and spin about a point half the unscaled height above the foot line', () => {
        const { paint } = scene();
        const texture = labelled('turned', 40, 60, 4);
        const tilted = standing(texture, 520, 380);
        materialOf(tilted).tilt = 0.3;
        const spun = standing(texture, 480, 340);
        materialOf(spun).spin = -1.2;
        materialOf(spun).tilt = 0.05;
        const scaled = standing(texture, 560, 400);
        materialOf(scaled).tilt = -0.4;
        materialOf(scaled).scaleX = 1.3;
        materialOf(scaled).scaleY = 0.7;
        materialOf(scaled).flipX = true;
        expect(paint(tilted, spun, scaled)).toMatchInlineSnapshot(`
          [
            "drawImage turned [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.388341222814015, 0.7388005166533489, -0.7388005166533489, 2.388341222814015, 827.8359845003995, 736.6502366844204]",
            "drawImage turned [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [1.0212186022103935, -2.2819098506513025, 2.2819098506513025, 1.0212186022103935, 818.4572955195391, 595.6365580663119]",
            "drawImage turned [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [-2.993448230509377, 1.2656096125031142, 0.6814820990401383, 1.611856739505049, 979.2063756731488, 784.0795745502164]",
          ]
        `);
    });

    it('lifts by raise and hops by offsetY, the turning point going with them', () => {
        const { paint } = scene();
        const texture = labelled('hopping', 40, 60, 4);
        const raised = standing(texture, 520, 380);
        materialOf(raised).raise = -6.5;
        const hopping = standing(texture, 480, 340);
        materialOf(hopping).offsetY = 3.25;
        const both = standing(texture, 560, 400);
        materialOf(both).raise = -12;
        materialOf(both).offsetY = -2.75;
        materialOf(both).tilt = 0.6;
        materialOf(both).scaleY = 1.4;
        expect(paint(raised, hopping, both)).toMatchInlineSnapshot(`
          [
            "drawImage hopping [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 850, 723.75]",
            "drawImage hopping [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 750, 648.125]",
            "drawImage hopping [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.0633390372741958, 1.4116061834875884, -1.9762486568826236, 2.888674652183874, 907.6518144953724, 740.0251711182259]",
          ]
        `);
    });

    it('draws a flash over the sprite, lighter, as strong as it says', () => {
        const { paint } = scene();
        const flashing = standing(labelled('flashing', 40, 60, 4), 520, 380);
        materialOf(flashing).flash = 0.6;
        materialOf(flashing).opacity = 0.7;
        materialOf(flashing).tilt = 0.2;
        expect(paint(flashing)).toMatchInlineSnapshot(`
          [
            "drawImage flashing [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.450166444603104, 0.49667332698765304, -0.49667332698765304, 2.450166444603104, 835.0998001903704, 738.5049933380931] alpha 0.7",
            "drawImage flashing [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.450166444603104, 0.49667332698765304, -0.49667332698765304, 2.450166444603104, 835.0998001903704, 738.5049933380931] alpha 0.6 blend lighter",
          ]
        `);
    });

    it('draws its grey copy over it as strongly as `grey` says, never on a flash', () => {
        const { paint, withGrey } = scene();
        withGrey();
        const texture = labelled('greyed', 40, 60, 4);
        const none = standing(texture, 440, 380);
        const half = standing(texture, 500, 380);
        materialOf(half).grey = 0.5;
        materialOf(half).opacity = 0.8;
        const all = standing(texture, 560, 380);
        materialOf(all).grey = 1;
        materialOf(all).opacity = 0.9;
        const flashing = standing(texture, 620, 380);
        materialOf(flashing).grey = 0.5;
        materialOf(flashing).flash = 0.4;
        expect(paint(none, half, all, flashing)).toMatchInlineSnapshot(`
          [
            "drawImage greyed [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 650, 740]",
            "drawImage greyed [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 800, 740] alpha 0.8",
            "drawImage greyed grey [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 800, 740] alpha 0.4",
            "drawImage greyed grey [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 950, 740] alpha 0.9",
            "drawImage greyed [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 1100, 740]",
            "drawImage greyed grey [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 1100, 740] alpha 0.5",
            "drawImage greyed [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 1100, 740] alpha 0.4 blend lighter",
          ]
        `);
    });

    it('trails blur ghosts behind a spin, fading', () => {
        const { paint } = scene();
        const blurred = standing(labelled('blurred', 40, 60, 4), 520, 380);
        materialOf(blurred).blurGhosts = 2;
        materialOf(blurred).blurStep = 0.15;
        materialOf(blurred).spin = 0.4;
        materialOf(blurred).opacity = 0.8;
        materialOf(blurred).scaleX = 1.1;
        const still = standing(labelled('ghostly', 30, 30, 0), 470, 380);
        materialOf(still).blurGhosts = 1;
        materialOf(still).blurStep = 0.3;
        expect(paint(blurred, still)).toMatchInlineSnapshot(`
          [
            "drawImage blurred [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.7362614545145707, 0.2745418957787775, -0.24958354161707047, 2.4875104131950643, 842.5124937514879, 739.6253123958519] alpha 0.12000000000000002",
            "drawImage blurred [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.6645091597042736, 0.6803608879499381, -0.6185098981363073, 2.422281054276612, 831.4447030559107, 737.6684316282983] alpha 0.24000000000000005",
            "drawImage blurred [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5329177335079343, 1.070900441348789, -0.9735458557716263, 2.3026524850072128, 820.7936243268512, 734.0795745502164] alpha 0.8",
            "drawImage ghostly [0, 0, 60, 60] -> [-15, -30, 30, 30] matrix [2.388341222814015, -0.7388005166533489, 0.7388005166533489, 2.388341222814015, 736.0820077498003, 710.8251183422102] alpha 0.225",
            "drawImage ghostly [0, 0, 60, 60] -> [-15, -30, 30, 30] matrix [2.5, 0, 0, 2.5, 725, 712.5]",
          ]
        `);
    });

    it('draws nothing of an invisible sprite but its shadow', () => {
        const { paint } = scene();
        const invisible = standing(labelled('invisible', 40, 60, 4), 520, 380, 15);
        materialOf(invisible).opacity = 0;
        expect(paint(invisible)).toMatchInlineSnapshot(`
          [
            "fill ellipse(520, 388.25, 15, 6.3, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
          ]
        `);
    });

    it('puts a shadow under the base measured from the pixels, wherever the sprite is lifted to', () => {
        const { paint } = scene();
        const texture = labelled('footed', 40, 60, 4);
        // Feet from x 10 to 26 (texture units), the lowest solid row 3 units above the bottom.
        canvasOf(texture).setAlpha(20, 60, 32, 54, 255);
        canvasOf(texture).setAlpha(0, 114, 80, 2, 100);
        const plain = standing(texture, 520, 380, 15);
        const moved = standing(texture, 480, 340, 15);
        materialOf(moved).scaleX = 1.5;
        materialOf(moved).scaleY = 0.8;
        materialOf(moved).flipX = true;
        materialOf(moved).offsetY = -5;
        materialOf(moved).raise = -9;
        materialOf(moved).tilt = 0.3;
        const wide = standing(labelled('wide', 90, 40, 6), 560, 420, 20);
        canvasOf(textures.texture(wide.sprite)!).setAlpha(0, 10, 180, 70, 255);
        expect(paint(plain, moved, wide)).toMatchInlineSnapshot(`
          [
            "fill ellipse(518, 403, 10, 4.2, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "fill ellipse(483, 363.6, 14, 5.88, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "fill ellipse(560, 434, 47, 7, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "drawImage footed [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 850, 740]",
            "drawImage footed [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [-3.5825118342210223, -1.1082007749800233, -0.5910404133226791, 1.910672978251212, 727.8359845003995, 601.6502366844204]",
            "drawImage wide [0, 0, 180, 80] -> [-45, -40, 90, 40] matrix [2.5, 0, 0, 2.5, 950, 810]",
          ]
        `);
    });

    it('puts an oval shadow under a sprite whose base it cannot measure, or one with no texture', () => {
        const { paint } = scene();
        const unmeasured = standing(labelled('blank', 40, 60, 4), 520, 380, 15);
        materialOf(unmeasured).scaleX = 1.5;
        materialOf(unmeasured).offsetY = -4;
        const pickup = undressed(470.5, 360.25);
        expect(paint(unmeasured, pickup)).toMatchInlineSnapshot(`
          [
            "fill ellipse(520, 388.25, 15, 6.3, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "fill ellipse(470.5, 367.4, 13, 5.46, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "drawImage blank [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [3.75, 0, 0, 2.5, 850, 730]",
          ]
        `);
    });

    it('draws shadows first, then flat things, then the floor drawings, then everything standing, then over them', () => {
        const { renderer, paint } = scene();
        // Each drawing a rectangle of a colour of its own: the background's #010101, the floor's #020202, what's over them #030303.
        renderer.addWorldDrawing(PinLayer.BACKGROUND, { draw: (list) => list.rect(1, 1, 1, 1, rgb(0x010101)) });
        renderer.addWorldDrawing(PinLayer.FLOOR, { draw: (list) => list.rect(0, 0, 1, 1, rgb(0x020202)) });
        renderer.addWorldDrawing(PinLayer.OVER, { draw: (list) => list.rect(2, 2, 2, 2, rgb(0x030303)) });
        const rug = flat(labelled('rug', 50, 30, 0), 500, 360);
        const standingUp = standing(labelled('upright', 40, 60, 4), 520, 380, 15);
        expect(paint(rug, standingUp)).toMatchInlineSnapshot(`
          [
            "fill rect(1, 1, 1, 1) matrix [2.5, 0, 0, 2.5, -450, -275] fill #010101",
            "fill ellipse(520, 388.25, 15, 6.3, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "drawImage rug [0, 0, 100, 60] -> [-25, -30, 50, 30] matrix [2.5, 0, 0, 2.5, 800, 662.5]",
            "fill rect(0, 0, 1, 1) matrix [2.5, 0, 0, 2.5, -450, -275] fill #020202",
            "drawImage upright [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 850, 740]",
            "fill rect(2, 2, 2, 2) matrix [2.5, 0, 0, 2.5, -450, -275] fill #030303",
          ]
        `);
        expect(paint(rug)).toMatchInlineSnapshot(`
          [
            "fill rect(1, 1, 1, 1) matrix [2.5, 0, 0, 2.5, -450, -275] fill #010101",
            "drawImage rug [0, 0, 100, 60] -> [-25, -30, 50, 30] matrix [2.5, 0, 0, 2.5, 800, 662.5]",
            "fill rect(0, 0, 1, 1) matrix [2.5, 0, 0, 2.5, -450, -275] fill #020202",
            "fill rect(2, 2, 2, 2) matrix [2.5, 0, 0, 2.5, -450, -275] fill #030303",
          ]
        `);
        expect(paint(standingUp)).toMatchInlineSnapshot(`
          [
            "fill rect(1, 1, 1, 1) matrix [2.5, 0, 0, 2.5, -450, -275] fill #010101",
            "fill ellipse(520, 388.25, 15, 6.3, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "fill rect(0, 0, 1, 1) matrix [2.5, 0, 0, 2.5, -450, -275] fill #020202",
            "drawImage upright [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 850, 740]",
            "fill rect(2, 2, 2, 2) matrix [2.5, 0, 0, 2.5, -450, -275] fill #030303",
          ]
        `);
    });

    it('never culls a sprite whose picture is on screen, however far its ground point is off it', () => {
        const { paint } = scene();
        // The view reaches from 180 to 820 across and 110 to 590 down. Each ground point is further
        // off it than the sprite's size, but its picture is drawn on screen.
        const raised = standing(labelled('raised high', 40, 60, 4), 500, 590 + 110);
        materialOf(raised).raise = -200;
        const lifted = standing(labelled('lifted high', 40, 60, 200), 500, 590 + 110);
        const hopping = standing(labelled('hopping high', 40, 60, 4), 500, 590 + 110);
        materialOf(hopping).offsetY = -150;
        const scaled = standing(labelled('scaled up', 40, 60, 0), 820 + 70, 350);
        materialOf(scaled).scaleX = 4;
        materialOf(scaled).scaleY = 4;
        // Stretched tall and turned upside down about the middle of its unscaled box, it hangs down from its feet.
        const spun = standing(labelled('hanging down', 40, 60, 0), 500, 110 - 120);
        materialOf(spun).scaleY = 3;
        materialOf(spun).spin = Math.PI;
        // Wholly off screen, picture and all: drawn from y 1766 to 1826, from x 990 to 1150, and from y -80 to 100.
        const raisedAway = standing(labelled('raised away', 40, 60, 4), 500, 2000);
        materialOf(raisedAway).raise = -200;
        const scaledAway = standing(labelled('scaled away', 40, 60, 0), 820 + 250, 350);
        materialOf(scaledAway).scaleX = 4;
        materialOf(scaledAway).scaleY = 4;
        const spunAway = standing(labelled('hanging away', 40, 60, 0), 500, 110 - 160);
        materialOf(spunAway).scaleY = 3;
        materialOf(spunAway).spin = Math.PI;
        const painted = paint(raised, lifted, hopping, scaled, spun, raisedAway, scaledAway, spunAway);
        expect(painted.map((line) => line.split(' [')[0])).toEqual([
            'drawImage raised high', 'drawImage lifted high', 'drawImage hopping high', 'drawImage scaled up', 'drawImage hanging down',
        ]);
        // Each one drawn really does land on the canvas (1600 by 1200).
        for (const line of painted) {
            const [, dest, matrix] = /-> \[([^\]]+)\] matrix \[([^\]]+)\]/.exec(line)!;
            const [x, y, width, height] = dest.split(', ').map(Number);
            const [a, b, c, d, e, f] = matrix.split(', ').map(Number);
            const corners = [[x, y], [x + width, y], [x, y + height], [x + width, y + height]].map(([u, v]) => [a * u + c * v + e, b * u + d * v + f]);
            const xs = corners.map(([cx]) => cx), ys = corners.map(([, cy]) => cy);
            expect(Math.max(...xs) > 0 && Math.min(...xs) < 1600 && Math.max(...ys) > 0 && Math.min(...ys) < 1200, line).toBe(true);
        }
    });

    it("still draws whatever it drew at the edge of its old reach, the sprite's size, however it's scaled, turned or lifted", () => {
        const { paint } = scene();
        const shapes = [labelled('reach tall', 20, 90, 0), labelled('reach wide', 120, 16, 3), labelled('reach lifted', 40, 60, -12)];
        const looks = [
            {}, { scaleX: 0.2, scaleY: 0.3 }, { scaleX: -0.5, scaleY: 1.5 }, { tilt: 0.8 }, { spin: 2.5, scaleY: 0.4 },
            { raise: 7, offsetY: -3 }, { raise: -40, scaleX: 0.1, scaleY: 0.1 },
        ];
        const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        let count = 0;
        for (const texture of shapes) {
            const size = Math.max(texture.width, texture.height);
            for (const look of looks) {
                for (const [dx, dy] of sides) {
                    // Just inside the old reach: 320 either side of x 500 and 240 either side of y 350, and its size beyond.
                    const entity = standing(texture, 500 + dx * (320 + size), 350 + dy * (240 + size));
                    Object.assign(materialOf(entity), look);
                    expect(paint(entity), `${texture.width}x${texture.height} ${JSON.stringify(look)} ${dx},${dy}`).toHaveLength(1);
                    count++;
                }
            }
        }
        expect(count).toBe(84);
    });

    it("culls what's beyond the view's edge by the sprite's size, and shadows by the larger of their radius and the sprite's width", () => {
        const { paint } = scene();
        // The view reaches 320 either side of x 500 and 240 either side of y 350.
        const texture = labelled('edge', 40, 60, 4);
        expect(paint(
            standing(texture, 500 + 320 + 60, 350, 15),
            standing(texture, 500 + 320 + 60.5, 350, 15),
            standing(texture, 500 - 320 - 40, 350 - 240 - 40, 50),
            standing(texture, 500 - 320 - 50, 350 + 240, 50),
            standing(texture, 500 - 320 - 50.5, 350 + 240, 50),
        )).toMatchInlineSnapshot(`
          [
            "fill ellipse(140, 97.5, 50, 21, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "fill ellipse(130, 617.5, 50, 21, 0, 0, 6.283185307179586) matrix [2.5, 0, 0, 2.5, -450, -275] fill rgba(150, 80, 110, 0.16)",
            "drawImage edge [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, 1750, 665]",
            "drawImage edge [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, -100, -35]",
            "drawImage edge [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, -125, 1265]",
            "drawImage edge [0, 0, 80, 120] -> [-20, -60, 40, 60] matrix [2.5, 0, 0, 2.5, -126.25, 1265]",
          ]
        `);
    });
});
