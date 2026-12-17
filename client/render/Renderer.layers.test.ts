import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import type { Canvas } from './Canvas';
import { Renderer } from './Renderer';
import { rgb } from './draw/colour';
import type { DrawList } from './draw/DrawList';
import { At, Op, ShapeAt } from './draw/DrawRecord';
import { Shape } from './draw/Shape';
import { Space } from './draw/Space';
import type { Texture } from './Texture';
import { KeepingExecutor } from '../testing/drawLog';
import { CameraPose } from '../../contract/frame/CameraPose';
import { FrameCore } from '../../contract/frame/FrameCore';
import { labelledSprite, TextureTable, type TrackingCanvas, trackingDocument } from '../testing/fakeCanvas';

const CENTRE = { x: 400, y: 300 };
/** The pictures the sprites wear, by the sprite reference each is handed. */
const textures = new TextureTable();

enum Layer { LOW, SHADOWS, FLAT, BETWEEN, STANDING, HIGH }

/** A camera looking at the screen's middle, at no zoom. */
function centred() : CameraPose {
    const pose = new CameraPose();
    pose.x = pose.screenCentreX = CENTRE.x;
    pose.y = pose.screenCentreY = CENTRE.y;
    pose.right = CENTRE.x * 2;
    pose.bottom = CENTRE.y * 2;
    return pose;
}

/**
 * A renderer whose frame's list is kept, with its own passes at their layers, and what a paint of a frame drew: labels (each drawing
 * marks itself with a disc, by its label's number), sprites and shadows, and where it turned to the screen.
 */
function scene() {
    const executor = new KeepingExecutor();
    const labels : string[] = [];
    const canvas = {
        pixelRatio: 1,
        width: CENTRE.x * 2,
        height: CENTRE.y * 2,
        element: { width: CENTRE.x * 2, height: CENTRE.y * 2 },
    } as unknown as Canvas;
    const renderer = new Renderer(canvas, textures, executor);
    renderer.addWorldDrawing(Layer.SHADOWS, renderer.shadows);
    renderer.addWorldDrawing(Layer.FLAT, renderer.flatEntities);
    renderer.addWorldDrawing(Layer.STANDING, renderer.standingEntities);
    const paint = (frame : FrameCore = framed([], 0)) => {
        renderer.paint(frame);
        const list = executor.list!;
        const drawn : string[] = [];
        for (let i = 0; i < list.count; i++) {
            const op = list.op(i);
            if (op === Op.SPACE && list.number(i, At.SPACE) === Space.SCREEN) drawn.push('screen');
            if (op === Op.SHAPE && list.number(i, ShapeAt.KIND) === Shape.DISC) drawn.push(labels[list.number(i, ShapeAt.P0)]);
            if (op === Op.SHAPE && list.number(i, ShapeAt.KIND) === Shape.ELLIPSE) drawn.push('shadow');
            if (op === Op.STOOD) drawn.push(((list.side(i) as Texture).img as unknown as TrackingCanvas).label);
        }
        return drawn;
    };
    const mark = (list : DrawList, name : string) => list.disc(labels.push(name) - 1, 0, 1, rgb(0));
    const label = (name : string) => ({ draw: (list : DrawList) => mark(list, name) });
    const screenLabel = (name : string) => ({ draw: (list : DrawList) => mark(list, name) });
    return { renderer, paint, label, screenLabel };
}

/** A frame of these sprites (by name) in the middle of the screen, the first `firstStanding` of them flat. */
function framed(names : readonly string[], firstStanding : number) : FrameCore {
    const frame = new FrameCore();
    frame.camera = centred();
    for (const name of names) {
        const sprite = frame.sprites.next();
        sprite.sprite = textures.wear(labelledSprite(name, 10, 10, 0));
        sprite.x = CENTRE.x;
        sprite.y = CENTRE.y;
    }
    frame.sprites.firstStanding = firstStanding;
    return frame;
}

describe('Renderer: its layers', () => {
    beforeEach(() => {
        vi.stubGlobal('document', trackingDocument);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('draws lowest layer first and, within one, in the order added, then the screen over the world', () => {
        const { renderer, paint, label, screenLabel } = scene();
        renderer.addScreenDrawing(1, screenLabel('screen high'));
        renderer.addScreenDrawing(0, screenLabel('screen low'));
        renderer.addWorldDrawing(Layer.HIGH, label('high'));
        renderer.addWorldDrawing(Layer.LOW, label('low'));
        renderer.addWorldDrawing(Layer.HIGH, label('high, added later'));
        renderer.addWorldDrawing(Layer.BETWEEN, label('between'));
        expect(paint()).toEqual(['low', 'between', 'high', 'high, added later', 'screen', 'screen low', 'screen high']);
    });

    it('cuts flat from standing where the frame says', () => {
        const { renderer, paint, label } = scene();
        renderer.addWorldDrawing(Layer.BETWEEN, label('between'));
        expect(paint(framed(['rug', 'chair', 'mat'], 1))).toEqual(['rug', 'between', 'chair', 'mat', 'screen']);
        expect(paint(framed(['rug', 'chair', 'mat'], 3))).toEqual(['rug', 'chair', 'mat', 'between', 'screen']);
        expect(paint(framed([], 0))).toEqual(['between', 'screen']);
    });

    it('draws only as many sprites as the frame counts, whatever is left over in its list', () => {
        const { paint } = scene();
        const frame = framed(['rug', 'chair', 'mat'], 1);
        frame.sprites.count = 2;
        expect(paint(frame)).toEqual(['rug', 'chair', 'screen']);
    });
});
