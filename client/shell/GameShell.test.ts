import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameShell, type ShellExecutor, type ShellGame, type ShellHost, type ShellInput, type ShellView } from './GameShell';
import { FrameCore } from '../../contract/frame/FrameCore';
import { ChunkEventLog } from '../../contract/world/chunkEvents';
import { AimSource } from '../../contract/input/AimSource';
import type { EffectListener } from '../../contract/effects/EffectEvent';
import { InputHandler } from '../input/InputHandler';
import { HeldPicture } from '../render/draw/HeldPicture';
import type { GpuDevice } from '../render/gpu/GpuDevice';
import type { GpuFrameCounts } from '../render/gpu/GpuExecutor';
import type { Painter } from '../paint/Painter';
import { DrawList } from '../render/draw/DrawList';
import { type Colour, rgb } from '../render/draw/colour';
import { RendererLook } from '../render/RendererLook';
import { drawLog } from '../testing/drawLog';
import type { PaintAnswered } from '../paint/Painter';
import { recordPicture } from '../paint/pictureRecords';
import { withRequest } from '../paint/requestContext';
import { Texture } from '../render/Texture';

/** Everything that happened, in order: the shell's calls on the host and the game's hooks. */
let calls : string[] = [];

class TestInput implements ShellInput {
    stickX = 0;
    stickY = 0;
    aimX = 0;
    aimY = 0;
    aimSource = AimSource.NONE;
    isHeld() : boolean {
        return false;
    }
    hold() {}
    releaseAll() {
        calls.push('input.releaseAll');
    }
    clearOneOffs() {
        calls.push('input.clearOneOffs');
    }
}

class TestHost implements ShellHost<TestInput, FrameCore> {
    paused = false;
    resized : number[] = [];
    step(_input : TestInput, dt : number) {
        calls.push(`host.step ${dt}`);
    }
    frame(dt : number, withDebug : boolean) : FrameCore {
        calls.push(`host.frame ${dt} ${withDebug}`);
        const frame = new FrameCore();
        frame.dt = dt;
        return frame;
    }
    between() {
        calls.push('host.between');
    }
    spritesAhead() : number[] {
        return [];
    }
    chunkEvents() : ChunkEventLog {
        calls.push('host.chunkEvents');
        return new ChunkEventLog();
    }
    playBackEffects(_listener : EffectListener) {
        calls.push('host.playBackEffects');
    }
    resize(x : number, y : number, zoom : number, uiScale : number) {
        this.resized = [x, y, zoom, uiScale];
    }
    isPaused() : boolean {
        return this.paused;
    }
    dispose() {
        calls.push('host.dispose');
    }
}

/** An executor that plays nothing and keeps nothing. */
function testExecutor() : ShellExecutor {
    return {
        counts: { skipped: 0 } as GpuFrameCounts,
        pictures: { isReady: () => true, ask: () => {} } as unknown as ShellExecutor['pictures'],
        onHeldLost: null,
        onPicturesLost: null,
        play: (list : DrawList) => {
            calls.push('executor.play');
            played = list;
        },
        forgetPictures: () => calls.push('executor.forgetPictures'),
        hold: () => new HeldPicture(1, 1),
        holdInParts: () => { throw new Error('no floors here'); },
        letGo: () => {},
        takeSheet: (_sheet, _pictures, done) => done(),
        destroy: () => calls.push('executor.destroy'),
    } as ShellExecutor;
}

const painter = { setResolution: () => {} } as unknown as Painter;

/** A fixed 1200 by 650 canvas, as a game with no view rules of its own has. */
const view : ShellView = {
    screen: () => ({ width: 1200, height: 650 }),
    graphics: () => ({ pixelRatio: 1, spriteResolution: 1, chunkResolution: 1 }),
    zoom: () => 2,
    uiScale: () => 1.5,
    fitted: (width, height, scale) => calls.push(`fitted ${width} ${height} ${scale}`),
};

const game : ShellGame<FrameCore, TestInput> = {
    withDebug: () => true,
    inputRead: () => calls.push('game.inputRead'),
    stepped: () => calls.push('game.stepped'),
    chunksTaken: () => calls.push('game.chunksTaken'),
    framed: (frame) => calls.push(`game.framed ${frame.dt}`),
    update: (dt) => calls.push(`game.update ${dt}`),
    beforePaint: () => calls.push('game.beforePaint'),
    painted: () => {
        calls.push('game.painted');
        return true;
    },
    hidden: () => calls.push('game.hidden'),
    shown: () => calls.push('game.shown'),
};

let played : DrawList | null = null;
let nextFrame : ((now : number) => void) | null = null;
const listeners = new Map<string, () => void>();
const page = { hidden: false };

/** A painter that keeps each ask for the test to answer. */
class AnsweringPainter {
    readonly asks : { id : number; answered : PaintAnswered }[] = [];

    ask(_request : unknown, _priority : number, answered : PaintAnswered) : number {
        this.asks.push({ id: this.asks.length, answered });
        return this.asks.length - 1;
    }

    setResolution() {}

    answer(at : number, key : string) {
        const ask = this.asks[at];
        ask.answered({ id: ask.id, sheet: { width: 1, height: 1, close: () => {} } as unknown as ImageBitmap, planes: null, width: 1, height: 1,
            pictures: [{ key, width: 1, height: 1, liftY: 0, x: 0, y: 0, pixelWidth: 1, pixelHeight: 1, base: { centreX: 0, lift: 0, halfWidth: 0 }, measures: [], isTransient: false, hasPlane: false }],
            ms: 1, isStored: false, error: null });
    }
}

/** Sprite 4's picture, described and recorded under its key. */
function describedSprite(key : string) : Texture {
    const texture = Texture.described(1, 1, 0, () => {
        throw new Error('never painted here');
    });
    withRequest({ art: 'test-sprite', args: [key] }, () => recordPicture(key, texture));
    return texture;
}

function shellOn(host : TestHost, look? : RendererLook, pictures? : { painter : AnsweringPainter; sprite : Texture }) {
    const element = { width: 0, height: 0, style: {} } as unknown as HTMLCanvasElement;
    const gpu = { onGone: null } as unknown as GpuDevice;
    const shell = new GameShell<FrameCore, TestHost, TestInput>(element, gpu, {
        sprites: { texture: (sprite) => sprite === 4 ? pictures?.sprite ?? null : null, requestFor: () => null },
        painter: () => pictures?.painter as unknown as Painter ?? painter,
        waitsForPictures: pictures !== undefined,
        grey: {} as never,
        view,
        game,
        onGpuGone: () => calls.push('onGpuGone'),
        executor: () => testExecutor(),
        look,
    });
    shell.attach(host, new InputHandler(new TestInput(), shell.signal));
    return shell;
}

/** Runs one frame of the loop, `ms` after the last. */
function frameAfter(ms : number, at : { now : number }) {
    at.now += ms;
    const run = nextFrame!;
    nextFrame = null;
    run(at.now);
}

function filledWith(colour : Colour) : DrawList {
    const list = new DrawList();
    list.fill(colour);
    return list;
}

describe('GameShell', () => {
    beforeEach(() => {
        calls = [];
        listeners.clear();
        page.hidden = false;
        vi.stubGlobal('window', {
            innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
            addEventListener: (type : string, listener : () => void) => listeners.set(type, listener),
        });
        vi.stubGlobal('document', {
            get hidden() {
                return page.hidden;
            },
            addEventListener: (type : string, listener : () => void) => listeners.set(type, listener),
        });
        vi.stubGlobal('requestAnimationFrame', (callback : (now : number) => void) => {
            nextFrame = callback;
            return 1;
        });
        vi.stubGlobal('cancelAnimationFrame', () => {
            nextFrame = null;
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('fits the canvas to the view and builds the first frame with no time gone by', () => {
        const host = new TestHost();
        const shell = shellOn(host);
        expect(shell.canvas.width).toBe(1200);
        expect(shell.canvas.height).toBe(650);
        expect(shell.zoom).toBe(2);
        expect(calls).toEqual(['host.frame 0 false']);
        shell.fitUi();
        expect(host.resized).toEqual([600, 325, 2, 1.5]);
        expect(calls).toContain('fitted 1200 650 1.5');
    });

    it('runs a frame in the game\'s order: input, step, effects, chunks, frame, the game\'s pieces, paint', () => {
        const shell = shellOn(new TestHost());
        const at = { now: performance.now() };
        shell.loop.start();
        calls = [];
        frameAfter(50, at);
        const dt = (calls.find((call) => call.startsWith('host.step')) ?? '').split(' ')[1];
        expect(Number(dt)).toBeCloseTo(0.5, 1);
        expect(calls.map((call) => call.split(' ')[0])).toEqual([
            'game.inputRead',
            'host.step',
            'game.stepped',
            'input.clearOneOffs',
            'host.playBackEffects',
            'host.chunkEvents',
            'game.chunksTaken',
            'host.frame',
            'game.framed',
            'game.update',
            'game.beforePaint',
            'executor.play',
            'game.painted',
        ]);
        expect(calls).toContain(`host.frame ${dt} true`);
    });

    it('reads no input while the host is paused, but still steps and paints', () => {
        const host = new TestHost();
        const shell = shellOn(host);
        host.paused = true;
        const at = { now: performance.now() };
        shell.loop.start();
        calls = [];
        frameAfter(50, at);
        expect(calls).not.toContain('game.inputRead');
        expect(calls.some((call) => call.startsWith('host.step'))).toBe(true);
        expect(calls).toContain('executor.play');
    });

    it('repaints with no step behind it', () => {
        const shell = shellOn(new TestHost());
        calls = [];
        shell.repaint();
        expect(calls).toEqual(['host.frame 0 true', 'game.beforePaint', 'executor.play']);
    });

    it('stops the loop while the page is hidden, and lets every key go', () => {
        const shell = shellOn(new TestHost());
        shell.loop.start();
        calls = [];
        page.hidden = true;
        listeners.get('visibilitychange')!();
        expect(shell.loop.isRunning).toBe(false);
        expect(calls).toEqual(['game.hidden', 'input.releaseAll']);
        page.hidden = false;
        listeners.get('visibilitychange')!();
        expect(shell.loop.isRunning).toBe(true);
        expect(calls).toContain('game.shown');
    });

    it('fills the world with the game\'s background, or the engine\'s if it gives no look', () => {
        const look = new RendererLook();
        look.background = rgb(0x000000);
        shellOn(new TestHost(), look).repaint();
        expect(drawLog(played!)[0]).toBe(drawLog(filledWith(rgb(0x000000)))[0]);
        shellOn(new TestHost()).repaint();
        expect(drawLog(played!)[0]).toBe(drawLog(filledWith(new RendererLook().background))[0]);
    });

    it('takes everything down once, the host first and the GPU after', () => {
        const shell = shellOn(new TestHost());
        calls = [];
        shell.dispose();
        shell.dispose();
        expect(calls).toEqual(['host.dispose', 'executor.destroy']);
        expect(shell.signal.aborted).toBe(true);
    });

    it('waiting for its pictures, neither steps nor paints until every sprite said ahead has come', async () => {
        const host = new TestHost();
        host.spritesAhead = () => [4, 9];
        const answering = new AnsweringPainter();
        const shell = shellOn(host, undefined, { painter: answering, sprite: describedSprite('test-waited-for') });
        let isIn = false;
        void shell.picturesIn.then(() => {
            isIn = true;
        });
        const at = { now: performance.now() };
        shell.loop.start();
        calls = [];
        frameAfter(50, at);
        expect(calls).toEqual([]);
        expect(answering.asks).toHaveLength(1);
        answering.answer(0, 'test-waited-for');
        await shell.picturesIn;
        expect(isIn).toBe(true);
        frameAfter(50, at);
        expect(calls).toContain('executor.play');
        expect(calls.some((call) => call.startsWith('host.step'))).toBe(true);
    });

    it('plays at once when it doesn\'t wait for its pictures', async () => {
        const shell = shellOn(new TestHost());
        await shell.picturesIn;
        const at = { now: performance.now() };
        shell.loop.start();
        calls = [];
        frameAfter(50, at);
        expect(calls).toContain('executor.play');
    });
});
