import { chunkResolution, setArtResolution, spriteResolution } from '../render/resolution';
import { PictureSupply } from '../paint/PictureSupply';
import type { PictureRequest } from '../paint/PictureRequest';
import { setLayoutGate, type PictureGate } from '../render/PictureGate';
import type { Painter } from '../paint/Painter';
import { ChunkBitmaps, type FloorLooks } from '../chunks/ChunkBitmaps';
import type { FloorSource } from '../chunks/FloorSource';
import { FloorInView, floorInView } from '../chunks/floorInView';
import { Curtain, CurtainHold } from './Curtain';
import { CurtainLayer } from './CurtainLayer';
import { BetweenFrames } from './BetweenFrames';
import { Renderer } from '../render/Renderer';
import type { RendererLook } from '../render/RendererLook';
import { Canvas } from '../render/Canvas';
import type { Texture, TextureLookup } from '../render/Texture';
import type { DrawExecutor } from '../render/draw/DrawExecutor';
import type { HeldInParts, HeldPicture, HeldSource } from '../render/draw/HeldPicture';
import { GpuDevice, type NoGpu, noGpuReason } from '../render/gpu/GpuDevice';
import { GpuExecutor, type GpuFrameCounts } from '../render/gpu/GpuExecutor';
import type { GreyLook } from '../render/gpu/GreyLook';
import type { AtlasBudgets } from '../render/gpu/AtlasBudgets';
import type { InputHandler } from '../input/InputHandler';
import type { InputTarget } from '../input/InputTarget';
import { DebugOverlay, type DebugLayers } from '../debug/DebugOverlay';
import { FramePart, HitchMeter, PictureMemory } from '../debug/HitchMeter';
import type { FrameCore } from '../../contract/frame/FrameCore';
import type { ChunkEventLog } from '../../contract/world/chunkEvents';
import { EffectListener } from '../../contract/effects/EffectEvent';
import { GameLoop, MS_PER_STEP } from './GameLoop';

/** After a resize, the art is painted afresh for the new size once it's been still this long (ms), not at every step of a drag. */
export const ART_REPAINT_DELAY = 300;

/** A game's record of what the player did (see InputTarget), whose one-off parts (taps, commands) are cleared once a step has taken them. */
export interface ShellInput extends InputTarget {
    clearOneOffs() : void;
}

/**
 * What of a game's host the shell drives: the step, the frame, the chunks' and effects' logs, the work between frames,
 * the screen and pausing. The engine's `SimHostCore` has all of it; a host needn't be one.
 */
export interface ShellHost<I, F> {
    /** One step of the game: what the player did since the last, and the game time it covers. */
    step(input : I, dt : number) : void;
    /** The frame for the game as it is now, covering `dt` of game time (0 for a repaint), with the debug view's shapes if `withDebug`. Changes nothing. */
    frame(dt : number, withDebug : boolean) : F;
    /** The page has painted a frame and has about `msLeft` before the next: work the host put off, or works ahead. */
    between(msLeft : number) : void;
    /** The pictures (sprite references) the host says will be wanted soon, each told once. */
    spritesAhead() : number[];
    /** The chunks loaded, unloaded and changed since last read, for their pictures. */
    chunkEvents() : ChunkEventLog;
    /** Plays back the effects asked for since they were last played, and forgets them. */
    playBackEffects(listener : EffectListener) : void;
    /** The screen changed: its middle (CSS pixels), how far in the world is drawn, and the UI's scale. */
    resize(screenCentreX : number, screenCentreY : number, zoom : number, uiScale : number) : void;
    /** Stopped: paused, or a dialog up. The devices aren't read while it is. */
    isPaused() : boolean;
    /** Takes the game down for good. */
    dispose() : void;
}

/** What the shell plays the frame with: the GPU's executor (`GpuExecutor`), or a stand-in in a test. */
export interface ShellExecutor extends DrawExecutor {
    /** The last frame's counts: `skipped` is the pictures left out as not ready. */
    readonly counts : GpuFrameCounts;
    /** Asked whether each picture is ready to draw (the picture supply). */
    pictures : PictureGate;
    /** Told once a lost device has been replaced: every held picture went with it. */
    onHeldLost : (() => void) | null;
    holdInParts(picture : HeldSource, free : () => void) : HeldInParts;
    /** Lets go of everything on the GPU for good. */
    destroy() : void;
}

/** How sharply the game is drawn on this screen: canvas pixels to a CSS pixel at most, and the art's two resolutions. */
export interface ShellGraphics {
    readonly pixelRatio : number;
    readonly spriteResolution : number;
    readonly chunkResolution : number;
}

/**
 * The game's rules for its view, which the shell asks whenever the screen changes: how big the canvas is, how sharply
 * to paint, how far in the world is drawn and how big the UI is. A fixed canvas returns the same size every time.
 */
export interface ShellView {
    /** The size the canvas fills, in CSS pixels. */
    screen() : { readonly width : number; readonly height : number };
    /** How sharply to paint for the screen as it is now. */
    graphics() : ShellGraphics;
    /** How far in the world is drawn on a canvas this big (CSS pixels): handed to the host with the screen's middle. */
    zoom(width : number, height : number) : number;
    /** The UI's scale on a canvas this big. */
    uiScale(width : number, height : number) : number;
    /** The canvas and the host's view were fitted (`fitUi`): lays out the game's own UI round them. */
    fitted?(width : number, height : number, uiScale : number) : void;
}

/**
 * The game's part of each frame, called by the shell in this order: `inputRead` (only on a frame that steps), the step,
 * `stepped`, the effects played back to `effects`, the chunks' pictures told of the chunk events, `chunksTaken`, the frame
 * built, `framed`, `update`, `beforePaint`, the paint, then `painted`.
 */
export interface ShellGame<F, I> {
    /** Played back the effects the host asked for since the last frame (particles, sounds of its own). None: they're dropped. */
    readonly effects? : EffectListener;
    /** Whether the frame is built with the debug view's shapes. */
    withDebug?() : boolean;
    /** The devices were read into `input` for this frame's step. */
    inputRead?(input : I) : void;
    /** The host has stepped (the hitch meter's counts of what the step did, say). */
    stepped?() : void;
    /** The chunks' pictures have taken this frame's chunk events (marks on the floor, say). */
    chunksTaken?() : void;
    /** The frame is built: what the host asked of the page (events, sounds, dialogs) is heard here. */
    framed?(frame : F) : void;
    /** The game's own pieces run on for `dt` (its HUD, its painters' clocks), before the frame is painted. */
    update?(dt : number, frame : F) : void;
    /** Just before the frame is painted (and repainted): what the painters read that the frame doesn't carry. */
    beforePaint?(frame : F) : void;
    /** The frame was painted. False if the game was taken down in it: no work between frames is done then. */
    painted?() : boolean;
    /** The page was hidden (another tab) or shown again: the loop stops and starts round these. */
    hidden?() : void;
    shown?() : void;
}

/** The chunks' floor pictures: painted elsewhere from how each chunk looks, held on the GPU near the view. */
export interface ShellFloors<H, L> {
    /** Who paints them (the paint worker). */
    readonly source : FloorSource<L>;
    /** How each chunk looks, from the host. */
    looks(host : H) : FloorLooks<L>;
    /** Whether the host streams its chunks in as the view moves; one that doesn't has them all from the start. */
    isStreamed(host : H) : boolean;
    /** They can't be painted any more: the game can't go on. */
    onGone(error : string) : void;
    /** The page's own pieces, which the curtain over the game while its floors are awaited goes under; none for no curtain. */
    readonly curtainUnder : HTMLElement | null;
}

export interface GameShellOptions<F, H, I, L> {
    /** How the game's art finds each sprite's picture, and the request for one the host says will be wanted. */
    readonly sprites : TextureLookup & { requestFor(sprite : number) : PictureRequest | null };
    /** Who paints every picture (the paint worker). */
    readonly painter : () => Painter;
    /** The request to ask for in place of a picture's own (its group's); as it is if not given. */
    readonly widen? : (request : PictureRequest) => PictureRequest;
    /** How a picture drawn with some grey is greyed. */
    readonly grey : GreyLook;
    /** How big the GPU's atlases may grow; the defaults if not given. */
    readonly budgets? : AtlasBudgets;
    readonly view : ShellView;
    readonly game : ShellGame<F, I>;
    /** The chunks' floor pictures; none for a game that draws no streamed floor. */
    readonly floors? : ShellFloors<H, L>;
    /** What each frame's parts are timed into, and what it counts (see HitchMeter); a fresh one if not given. */
    readonly hitches? : HitchMeter;
    /** The GPU was lost and no other can be had: nothing more can be drawn. */
    readonly onGpuGone : () => void;
    /** The renderer's look (its background, shadows and shake); the engine's default if not given. */
    readonly look? : RendererLook;
    /** Makes the executor (a test's stand-in); the GPU's own if not given. */
    readonly executor? : (gpu : GpuDevice) => ShellExecutor;
    /**
     * Play waits for its pictures: every sprite the host says ahead as it's attached (its first `spritesAhead`) is asked for
     * then, and until they've all come the loop's frames do nothing (no step, no paint). `picturesIn` resolves once they
     * have. Not given, play starts with whatever has come, the rest drawn as it comes.
     */
    readonly waitsForPictures? : boolean;
}

/** Hears nothing: the effects played back to it are dropped. */
class NoEffects extends EffectListener {
    heard() {}
}

/**
 * A game's page around its host: the canvas and the GPU, the renderer and every picture it draws (asked of the paint
 * worker as first drawn), the chunks' floor pictures and the curtain over the game while they're awaited, the loop and
 * the work between frames, the canvas fitted to the screen and the art painted at its resolution, the debug view's
 * canvas, and each frame's parts timed. The game composes one: it hands over its host, its input, its view rules and its
 * part of each frame (`ShellGame`), registers its drawings on `renderer`, and keeps everything else (its events,
 * dialogs, HUD, menus, sound, saves and levels) to itself.
 *
 * `open` asks for the GPU and fits the canvas, so the game can build its host for the screen; `attach` takes the host
 * and makes the rest; `loop.start()` plays; `dispose` takes it all down.
 */
export class GameShell<F extends FrameCore, H extends ShellHost<I, F>, I extends ShellInput, L = unknown> {
    readonly loop : GameLoop;
    readonly canvas : Canvas;
    readonly hitches : HitchMeter;
    readonly #options : GameShellOptions<F, H, I, L>;
    readonly #gpu : GpuDevice;
    readonly #lifetime = new AbortController();
    #host! : H;
    #input! : InputHandler<I>;
    #executor : ShellExecutor | null = null;
    #pictures : PictureSupply | null = null;
    #renderer! : Renderer<F>;
    #frame! : F;
    #bitmaps : ChunkBitmaps<L> | null = null;
    #curtain : Curtain | null = null;
    #curtainLayer : CurtainLayer | null = null;
    readonly #inView = new FloorInView();
    #isStreamed = true;
    #curtainAt = 0;
    /** When the curtain last saw a frame drawn (for how long frames left pictures out). */
    #drawnAt = 0;
    #debugOverlay : DebugOverlay<F> | null = null;
    #artRepaint : ReturnType<typeof setTimeout> | null = null;
    readonly #between = new BetweenFrames((msLeft) => this.#workBetween(msLeft));
    readonly #effects : EffectListener;
    #picturesIn : Promise<void> = Promise.resolve();
    #isWaitingForPictures = false;

    /**
     * The GPU for the canvas, the canvas fitted to the screen and the art's resolution set, or null (with why, in the
     * console) where there's no WebGPU: there's no game then. The canvas gives one kind of context for good, so this
     * comes before anything else is asked of it.
     */
    static async open<F extends FrameCore, H extends ShellHost<I, F>, I extends ShellInput, L>(canvasElement : HTMLCanvasElement,
        options : GameShellOptions<F, H, I, L>) : Promise<GameShell<F, H, I, L> | null> {
        const gpu = await GameShell.gpuFor(canvasElement);
        return gpu === null ? null : new GameShell(canvasElement, gpu, options);
    }

    /** The GPU for the canvas, or null (with why, in the console) where there's no WebGPU: for a game that makes its shell itself. */
    static async gpuFor(canvasElement : HTMLCanvasElement) : Promise<GpuDevice | null> {
        const gpu = await GpuDevice.create(canvasElement);
        if (gpu instanceof GpuDevice) return gpu;
        console.warn(`No WebGPU to draw the game with: ${noGpuReason(gpu)}`);
        return null;
    }

    /** As `open`, with the GPU already had (a test hands a stand-in, with `options.executor`). */
    constructor(canvasElement : HTMLCanvasElement, gpu : GpuDevice, options : GameShellOptions<F, H, I, L>) {
        this.#options = options;
        this.hitches = options.hitches ?? new HitchMeter();
        this.#effects = options.game.effects ?? new NoEffects();
        this.loop = new GameLoop((dt) => this.#update(dt));
        this.#gpu = gpu;
        this.canvas = new Canvas(canvasElement);
        // A lost device that can't be replaced: nothing more can be drawn.
        gpu.onGone = (why : NoGpu) => {
            console.error(`The GPU was lost for good: ${noGpuReason(why)}`);
            options.onGpuGone();
        };
        // As sharp as the screen and the game's graphics say, before anything is painted.
        this.#paintArtAt(this.#fitCanvas());
    }

    /**
     * Everything round the host, once it's built: the executor and the supply of every picture it draws, the renderer,
     * the chunks' floor pictures for the chunks loaded so far and the curtain, and the first frame (nothing stepped).
     * `input` is the game's, its devices loaded on it by the game (they may want the first frame's camera, `frame`).
     */
    attach(host : H, input : InputHandler<I>) {
        const options = this.#options;
        this.#host = host;
        this.#input = input;
        const floors = options.floors;
        if (floors !== undefined) this.#isStreamed = floors.isStreamed(host);
        const executor = this.#executorMade();
        this.#renderer = new Renderer<F>(this.canvas, options.sprites, executor, this.#pictures!, options.look);
        if (floors !== undefined) {
            // The chunks' floor pictures, painted by the source from how the host says each looks and held on the GPU only for
            // the chunks near the screen. Nothing is painted here: the curtain covers the game while what's on screen waits for them.
            const bitmaps = this.#bitmaps = new ChunkBitmaps(floors.looks(host), floors.source,
                { hold: (picture, free, plane) => executor.hold(picture, free, plane ?? null), holdInParts: (picture, free) => executor.holdInParts(picture, free), letGo: (held : HeldPicture) => executor.letGo(held) },
                { counts: this.hitches.floors, onGone: (error) => floors.onGone(error) });
            if (floors.curtainUnder !== null) {
                this.#curtain = new Curtain(this.hitches.curtain);
                this.#curtainLayer = new CurtainLayer(floors.curtainUnder);
            }
            this.#curtainAt = performance.now();
            bitmaps.take(host.chunkEvents());
        }
        // The frame as the game starts, and the floors round it asked for.
        const frame = this.#frame = host.frame(0, false);
        this.#bitmaps?.keepNear(frame.camera, 0);
        this.hitches.memory = () => this.#pictureMemory();
        // A lost device took every picture with it: the floors painted again and handed to the new one, the sprites asked for
        // again as they're drawn (`onPicturesLost`), all behind the curtain.
        executor.onHeldLost = () => {
            this.#bitmaps?.repaintAll(true);
            this.#curtain?.fall();
        };
        if (options.waitsForPictures === true) this.#waitForPictures(host.spritesAhead());
        this.#listenToPage();
    }

    /** Holds play until every one of these sprites' pictures has come. */
    #waitForPictures(sprites : readonly number[]) {
        const textures : Texture[] = [];
        for (let i = 0; i < sprites.length; i++) {
            const texture = this.#options.sprites.texture(sprites[i]);
            if (texture !== null) textures.push(texture);
        }
        this.#isWaitingForPictures = true;
        this.#picturesIn = this.#pictures!.whenReady(textures).then(() => {
            this.#isWaitingForPictures = false;
        });
    }

    /** Resolves once play may start: at once, or with `waitsForPictures`, once every picture said ahead as attached has come. */
    get picturesIn() : Promise<void> {
        return this.#picturesIn;
    }

    /** What plays the frame, and the supply of every picture it draws (asked of the painter at the sprites' resolution now). */
    #executorMade() : ShellExecutor {
        const options = this.#options;
        const executor = this.#executor = options.executor === undefined ? new GpuExecutor(this.#gpu, options.grey, options.budgets) : options.executor(this.#gpu);
        const pictures = this.#pictures = new PictureSupply(options.painter, executor, { widen: options.widen, counts: this.hitches.pictures });
        executor.pictures = pictures;
        executor.onPicturesLost = (keys) => pictures.lost(keys);
        // Words and glyph runs ask it too, as they lay out round their pictures.
        setLayoutGate(pictures);
        options.painter().setResolution(spriteResolution());
        return executor;
    }

    /** The host. */
    get host() : H {
        return this.#host;
    }

    /** The game's input record and the devices that fill it. */
    get input() : InputHandler<I> {
        return this.#input;
    }

    /** What the game's drawings are registered on (`addWorldDrawing`, `addScreenDrawing`), and what shakes the view. */
    get renderer() : Renderer<F> {
        return this.#renderer;
    }

    /** The frame last built. */
    get frame() : F {
        return this.#frame;
    }

    /** The executor (made in `attach`). */
    get executor() : ShellExecutor {
        if (this.#executor === null) throw new Error('The executor is made once the host is attached');
        return this.#executor;
    }

    /** The chunks' floor pictures, or null for a game with none. */
    get floors() : ChunkBitmaps<L> | null {
        return this.#bitmaps;
    }

    /** Aborted as the shell is disposed of: for the game's own listeners on the page. */
    get signal() : AbortSignal {
        return this.#lifetime.signal;
    }

    /** How far in the world is drawn on the canvas as it is now. */
    get zoom() : number {
        return this.#options.view.zoom(this.canvas.width, this.canvas.height);
    }

    /**
     * Takes it all down for good, so the next level can be built on the same canvas: the loop stops, every listener goes,
     * the host and its chunks are let go, the GPU is let go of, and the curtain's and the debug view's canvas come down.
     */
    dispose() {
        if (this.#lifetime.signal.aborted) return;
        this.loop.pause();
        this.#between.stop();
        this.#lifetime.abort();
        if (this.#artRepaint !== null) clearTimeout(this.#artRepaint);
        this.#artRepaint = null;
        this.#host.dispose();
        this.#bitmaps?.clear();
        this.#gpu.onGone = null;
        this.#executor?.destroy();
        this.#debugOverlay?.remove();
        this.#curtainLayer?.remove();
    }

    /**
     * The debug view's canvas over the game's, drawing `layers` after each frame, or none (null). Made as it's first
     * asked for, taken off the page when it's no longer.
     */
    showDebug(layers : DebugLayers<F> | null) {
        if (layers !== null && this.#debugOverlay === null) this.#debugOverlay = new DebugOverlay(this.canvas.element, layers);
        if (layers === null && this.#debugOverlay !== null) {
            this.#debugOverlay.remove();
            this.#debugOverlay = null;
        }
    }

    #update(dt : number) {
        if (this.#isWaitingForPictures) return;
        const host = this.#host;
        const game = this.#options.game;
        const input = this.#input.frame;
        const hitches = this.hitches;
        hitches.frameStarted();
        this.#between.frameBegan();
        // Behind the curtain, once every chunk in view is loaded and only their floors are awaited, the game is held still:
        // not stepped, and the frame drawn with no time gone by. While chunks in view are still loading it steps on unseen.
        const hold = this.#curtainHold();
        if (hold === CurtainHold.STILL) dt = 0;
        if (!host.isPaused() && hold !== CurtainHold.STILL) {
            this.#input.update(dt);
            game.inputRead?.(input);
        }
        hitches.lap(FramePart.OTHER);
        if (hold !== CurtainHold.STILL) {
            // What the player did since the last step, handed over as it's taken: what happened once (the taps) is then forgotten.
            host.step(input, dt);
            hitches.lap(FramePart.STEP);
            game.stepped?.();
            input.clearOneOffs();
            if (hold === CurtainHold.STEP_UNSEEN) this.#curtain!.steppedUnseen(dt * MS_PER_STEP);
        }
        host.playBackEffects(this.#effects);
        const chunkLog = host.chunkEvents();
        hitches.lap(FramePart.ACROSS);
        // The chunks that came in and went noted.
        const bitmaps = this.#bitmaps;
        if (bitmaps !== null) {
            const loaded = bitmaps.loads;
            const started = performance.now();
            bitmaps.take(chunkLog);
            hitches.chunksLoaded(bitmaps.loads - loaded, performance.now() - started);
        }
        game.chunksTaken?.();
        hitches.lap(FramePart.PAINT);
        this.describe(dt);
        // The floors near the view as it is now asked for, those gone far let go of.
        bitmaps?.keepNear(this.#frame.camera, dt);
        game.framed?.(this.#frame);
        hitches.lap(FramePart.ACROSS);
        game.update?.(dt, this.#frame);
        hitches.lap(FramePart.OTHER);
        // Paused or not, so a shake still fades behind a pause menu.
        this.#paint(dt);
        hitches.picturesSkipped(this.executor.counts.skipped);
        this.#moveCurtain();
        hitches.lap(FramePart.PAINT);
        if (game.painted?.() === false) return;
        this.#between.afterPaint();
    }

    /** What the curtain has the game do this frame (play on, with no curtain). */
    #curtainHold() : CurtainHold {
        const curtain = this.#curtain, bitmaps = this.#bitmaps;
        if (curtain === null || bitmaps === null) return CurtainHold.PLAY;
        return curtain.hold(floorInView(this.#frame, bitmaps, this.#inView, this.#isStreamed).unloaded === 0);
    }

    /**
     * The curtain falls or rises by whether the view, as just drawn, has every chunk it touches loaded and pictured; once
     * down it rises only on a frame drawn with no picture left out as not ready (a late sprite in play doesn't make it fall).
     */
    #moveCurtain() {
        const curtain = this.#curtain, bitmaps = this.#bitmaps;
        if (curtain === null || bitmaps === null) return;
        const now = performance.now();
        const skipped = this.executor.counts.skipped;
        this.#pictures?.counts.drawn(skipped, now - this.#drawnAt);
        this.#drawnAt = now;
        curtain.update(now - this.#curtainAt, floorInView(this.#frame, bitmaps, this.#inView, this.#isStreamed).isReady, this.#host.isPaused(), skipped === 0);
        this.#curtainAt = now;
        if (curtain.gaveUp) console.warn('The curtain gave up waiting for the floor: the game shows without it where it has not come');
        this.#curtainLayer?.show(curtain.opacity);
    }

    /** The curtain falls over the game (everything on screen is being painted afresh), if there's one. */
    curtainFalls() {
        this.#curtain?.fall();
    }

    /**
     * Between frames, in the time left before the next: the host's own work; then, with time still left, the floors come
     * for chunks round the view copied to the GPU a strip at a time; and the pictures the host says will be wanted asked
     * for, so they're there before they're drawn.
     */
    #workBetween(msLeft : number) {
        const started = performance.now();
        this.#host.between(msLeft);
        this.#bitmaps?.copyBetween(started + msLeft);
        const told = this.#host.spritesAhead();
        const pictures = this.#pictures;
        if (pictures !== null) {
            for (let i = 0; i < told.length; i++) {
                const request = this.#options.sprites.requestFor(told[i]);
                if (request !== null) pictures.ask(request);
            }
        }
        this.hitches.workedBetween(performance.now() - started);
    }

    /** What the pictures hold now, for the hitch readout: the floors come and waiting to be copied, and the GPU's textures. */
    #pictureMemory() : PictureMemory {
        const memory = new PictureMemory();
        memory.waitingFloorBytes = this.#bitmaps?.waitingBytes() ?? 0;
        const counts = this.executor.counts;
        memory.floorTextures = counts.heldPictures;
        memory.floorTextureBytes = counts.heldBytes;
        memory.maskTextures = counts.dataPictures;
        memory.maskTextureBytes = counts.dataBytes;
        memory.textureBytes = counts.textureBytes;
        return memory;
    }

    /** Has the frame built afresh for the game as it is now (`dt` the game time it covers, 0 for none), without painting it. */
    describe(dt : number) {
        this.#frame = this.#host.frame(dt, this.#options.game.withDebug?.() ?? false);
    }

    /**
     * Paints the game as it is now with no step behind it (a resize, a zoom, the art repainted): its frame built afresh,
     * the painters' own clocks and the shake left as they are, so it paints the same.
     */
    repaint() {
        this.describe(0);
        this.#paint(0);
    }

    /** Paints the frame built last, covering `dt` of game time, then the debug view's canvas over it. */
    #paint(dt : number) {
        this.#options.game.beforePaint?.(this.#frame);
        this.#renderer.paint(this.#frame, dt);
        const canvas = this.canvas;
        this.#debugOverlay?.paint(this.#frame, this.#renderer.worldMatrix, canvas.pixelRatio, canvas.width, canvas.height, this.#options.sprites);
    }

    /**
     * Every picture forgotten (the painter forgot what it painted: the page's fonts came late, say): nothing is ready,
     * and it all comes back behind the curtain.
     */
    forgetPictures() {
        this.#pictures?.forget();
        this.#executor?.forgetPictures();
        this.#curtain?.fall();
    }

    /** Sizes the canvas to the screen, at as many pixels as the graphics say. Returns what they say for the art. */
    #fitCanvas() : ShellGraphics {
        const view = this.#options.view;
        const graphics = view.graphics();
        this.canvas.maxPixelRatio = graphics.pixelRatio;
        const { width, height } = view.screen();
        this.canvas.fitTo(width, height);
        this.#debugOverlay?.fit(this.canvas.element);
        return graphics;
    }

    /**
     * Paints the art afresh wherever it was painted coarser or finer than the graphics now say: the sprites in place, and
     * every loaded chunk's picture. Chunks that load later are painted at the new resolution as they come.
     */
    #paintArtAt(graphics : ShellGraphics) {
        const isSpritesChanged = graphics.spriteResolution !== spriteResolution();
        const isChunksChanged = graphics.chunkResolution !== chunkResolution();
        setArtResolution(graphics.spriteResolution, graphics.chunkResolution);
        if (isSpritesChanged) {
            // The painter paints at the new resolution, and everything on the GPU is out of date: nothing is ready, and it
            // all comes back behind the curtain.
            this.#pictures?.setResolution(graphics.spriteResolution);
            this.#executor?.forgetPictures();
            this.#curtain?.fall();
        }
        if (isChunksChanged) this.#bitmaps?.repaintAll();
    }

    /** Repaints the art for the screen as it is now, straight away (the game's graphics changed, say). */
    repaintArtNow() {
        if (this.#artRepaint !== null) clearTimeout(this.#artRepaint);
        this.#artRepaint = null;
        this.#paintArtAt(this.#options.view.graphics());
        if (!this.loop.isRunning) this.repaint();
    }

    /** Tells the host the screen's middle, the zoom and the UI's scale, as they are now. */
    resizeView() {
        const { width, height } = this.canvas;
        const view = this.#options.view;
        this.#host.resize(this.canvas.center.x, this.canvas.center.y, view.zoom(width, height), view.uiScale(width, height));
    }

    /** The host's view fitted to the canvas, then the game's own UI round it (`ShellView.fitted`). */
    fitUi() {
        this.resizeView();
        const { width, height } = this.canvas;
        const view = this.#options.view;
        view.fitted?.(width, height, view.uiScale(width, height));
    }

    /**
     * The screen changed (or the game's graphics did): the canvas and the UI fitted, the game repainted if it's still, and the
     * art painted afresh for the new size once the screen settles.
     */
    resize() {
        this.#fitCanvas();
        this.fitUi();
        if (!this.loop.isRunning) this.repaint();
        if (this.#artRepaint !== null) clearTimeout(this.#artRepaint);
        this.#artRepaint = setTimeout(() => this.repaintArtNow(), ART_REPAINT_DELAY);
    }

    #listenToPage() {
        const signal = this.#lifetime.signal;
        const game = this.#options.game;
        const onResize = () => this.resize();
        window.addEventListener('resize', onResize, { signal });
        window.addEventListener('orientationchange', () => setTimeout(() => {
            if (!signal.aborted) onResize();
        }, 250), { signal });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                game.hidden?.();
                this.loop.pause();
                this.#input.frame.releaseAll();
            } else {
                game.shown?.();
                this.loop.start();
            }
        }, { signal });
    }
}
