import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Canvas } from './Canvas';
import { Renderer } from './Renderer';
import { Blend } from './draw/Blend';
import type { DrawExecutor } from './draw/DrawExecutor';
import { DrawList } from './draw/DrawList';
import { MatrixAt } from './draw/DrawRecord';
import type { ListedPicture } from './ListedPicture';
import { pushStood, standUpright } from './standing';
import { CameraPose } from '../../contract/frame/CameraPose';
import { FrameCore } from '../../contract/frame/FrameCore';
import { SpriteInstance } from '../../contract/frame/SpriteInstance';
import { drawLog } from '../testing/drawLog';
import { labelledSprite, recordingContext, TextureTable, TrackingCanvas, trackingContext, trackingDocument } from '../testing/fakeCanvas';

/*
 * The seam for a picture drawn as its parts (`Texture.listed`, the cake monster's rig): the renderer stands it by
 * them, with the same blur ghosts, fade, grey and flash it gives a stood sprite.
 */

/** A listed picture that writes down what it's asked, a line each. */
class Recorded implements ListedPicture {
    readonly asked : string[] = [];

    prepare(list : DrawList) {
        this.asked.push('prepare');
        list.rect(0, 0, 1, 1, 0);
    }

    stand(_list : DrawList, x : number, footLine : number, angle : number, pivot : number, scaleX : number, scaleY : number, alpha : number, grey : number, blend : Blend) {
        this.asked.push(`stand ${[x, footLine, angle, pivot, scaleX, scaleY, alpha, grey].map((n) => Math.round(n * 1000) / 1000).join(',')} ${Blend[blend]}`);
    }
}

/** An executor that keeps each list it's handed, as lines. */
class Kept implements DrawExecutor {
    lines : string[] = [];
    play(list : DrawList) {
        this.lines = drawLog(list);
    }
    forgetPictures() {}
    hold() : never {
        throw new Error('not here');
    }
    letGo() {}
    takeSheet(_sheet : unknown, _pictures : unknown, done : () => void) {
        done();
    }
    onPicturesLost = null;
}

function frameOf(...instances : SpriteInstance[]) : FrameCore {
    const frame = new FrameCore();
    const camera = frame.camera = new CameraPose();
    Object.assign(camera, { x: 500, y: 350, screenCentreX: 400, screenCentreY: 300, zoom: 1, left: 100, top: 50, right: 900, bottom: 650 });
    for (const instance of instances) Object.assign(frame.sprites.next(), instance);
    frame.sprites.firstStanding = 0;
    return frame;
}

const CANVAS = { pixelRatio: 1, width: 800, height: 600, element: { width: 800, height: 600 } };

describe('a picture drawn as its parts', () => {
    beforeEach(() => {
        vi.stubGlobal('document', trackingDocument);
        vi.spyOn(Math, 'random').mockReturnValue(0.5);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('is stood by its parts under a renderer that draws by the list: prepared once, then its ghosts, itself and its flash as a stood sprite has them', () => {
        const textures = new TextureTable();
        const texture = labelledSprite('rig', 40, 60, 4);
        const listed = new Recorded();
        texture.listed = listed;
        const executor = new Kept();
        const renderer = new Renderer({ ...CANVAS, context: recordingContext().context } as unknown as Canvas, textures, executor);
        renderer.addWorldDrawing(0, renderer.standingEntities);
        const monster = Object.assign(new SpriteInstance(), {
            sprite: textures.wear(texture), x: 520, y: 380, scaleX: 0.9, scaleY: 0.9, flipX: true, offsetY: -2, raise: 3, tilt: 0.1, spin: 0.05,
            blurGhosts: 2, blurStep: 0.2, opacity: 0.8, grey: 0.25, flash: 0.6,
        });
        renderer.paint(frameOf(monster));
        expect(listed.asked).toEqual([
            'prepare',
            'stand 520,407,-0.25,30,-0.9,0.9,0.12,0.25 NORMAL',
            'stand 520,407,-0.05,30,-0.9,0.9,0.24,0.25 NORMAL',
            'stand 520,407,0.15,30,-0.9,0.9,0.8,0.25 NORMAL',
            'stand 520,407,0.15,30,-0.9,0.9,0.6,0 ADD',
        ]);
        // Its picture is never drawn: only what it prepared.
        expect(executor.lines.filter((line) => line.startsWith('stood'))).toEqual([]);
        // A texture that is only its picture is stood as ever.
        const plain = labelledSprite('plain', 40, 60, 4);
        renderer.paint(frameOf(Object.assign(new SpriteInstance(), { sprite: textures.wear(plain), x: 520, y: 380 })));
        expect(executor.lines.filter((line) => line.startsWith('stood'))).toEqual(['stood image 80x120 520,406,0,30,1,1']);
    });

    it('is stood by the very matrix `standUpright` sets', () => {
        for (const [x, footLine, angle, pivot, scaleX, scaleY] of [[520, 383, 0.15, 30, -0.9, 0.9], [0, 0, 0, 0, 1, 1], [-12.5, 40.25, -2.4, 276, 1.3, 0.7]]) {
            const list = new DrawList();
            pushStood(list, x, footLine, angle, pivot, scaleX, scaleY);
            const pushed = [MatrixAt.A, MatrixAt.B, MatrixAt.C, MatrixAt.D, MatrixAt.E, MatrixAt.F].map((field) => list.number(0, field));
            const { context, take } = trackingContext();
            standUpright(context, x, footLine, angle, pivot, scaleX, scaleY);
            const image = new TrackingCanvas();
            image.width = image.height = 1;
            context.drawImage(image as unknown as CanvasImageSource, 0, 0, 1, 1, 0, 0, 1, 1);
            const matrix = /matrix \[([^\]]+)\]/.exec(take()[0])![1].split(', ').map(Number);
            for (let k = 0; k < 6; k++) expect(pushed[k]).toBeCloseTo(matrix[k], 3);
        }
    });
});
