import { DrawSlot } from '../frame/DrawSlot';
import { ChunkEventLog } from '../world/chunkEvents';
import { EffectListener } from '../effects/EffectEvent';

/**
 * The engine's half of the one door between a page and a game's simulation (a game's host extends it with its own
 * questions): in, the player's input as the game's record of it (`I`), the screen and pausing; out, the game's frame to
 * paint (`F`), how each chunk looks for its picture (`L`), the chunks' and effects' logs, and the work between frames
 * (chunks made ahead, here or by another instance). A host running the game as TypeScript in the page, or as
 * WebAssembly, stands in the same.
 */
export abstract class SimHostCore<I, F, L> {
    /**
     * One step of the game: what the player did since the last (taken, then the app clears its one-offs) and
     * the game time it covers. What it asked of the outside is in `events` after.
     */
    abstract step(input : I, dt : number) : void;

    /**
     * The page has painted a frame and has about `msLeft` before the next: the host may do work it put off, or work
     * ahead, that play never sees and that changes nothing in how the game goes (WasmSim collects the module's garbage
     * here). Called with no step or frame of the game on the way; a host never asked still plays the same.
     */
    abstract between(msLeft : number) : void;

    /**
     * The chunks made ahead (see `between`) in the order they're expected to load, up to `count` (cx, cy pairs): for the
     * page to paint their pictures ahead, soonest first, and let go of any that drop out of the list.
     */
    abstract aheadInOrder(count : i32) : Float64Array;

    /**
     * How a chunk made ahead will look as it loads, if nothing changes it first (null if it isn't waiting to load): for
     * the page to paint its picture from, and use it if the look is the same then.
     */
    abstract lookAheadAt(cx : number, cy : number) : L | null;

    /** The pictures (sprite references) the furniture of chunks made ahead will wear, each told once: for the page to paint before they're wanted. */
    abstract spritesAhead() : number[];

    /**
     * Whether another instance makes the chunks ahead: while it does, this one makes a chunk itself between frames only
     * once it's about to be wanted and still hasn't come (and plans a game keeps to its own instance, not at all).
     */
    abstract madeElsewhere(isOn : bool) : void;

    /**
     * Up to `count` things for the other instance to make (MadeKind, a, b: three numbers each; see
     * `sim/host/ChunkMaker.ts`), nearest to where she's heading first, each asked for once.
     */
    abstract wantedElsewhere(count : i32) : Float64Array;

    /** What the other instance made (ChunkMaker.make's numbers), kept as if made here. Changes nothing the rules see. */
    abstract takeMadeElsewhere(numbers : Float64Array) : void;

    /** How the chunks loaded so far came to be made, all told: elsewhere, here between frames, here as they loaded. */
    abstract chunkOrigins() : Float64Array;

    /** The frame for the game as it is now, covering `dt` of game time (0 for a repaint), with the debug view's shapes if `withDebug`. Changes nothing. */
    abstract frame(dt : number, withDebug : boolean) : F;

    /** The chunks loaded, unloaded and changed, for their pictures: read and cleared by the app (ChunkBitmaps). */
    abstract chunkEvents() : ChunkEventLog;

    /** Plays back the little effects (hearts, sparkles, puffs) asked for since they were last played, and forgets them. */
    abstract playBackEffects(listener : EffectListener) : void;

    /** How a loaded chunk looks now, for its picture; null if it isn't loaded. */
    abstract chunkLook(cx : number, cy : number) : L | null;

    /** What's painted for each feature, each at its layer, in the features' order (see DrawSlot). */
    abstract drawSlots() : DrawSlot[];

    /** The screen changed: its middle (CSS pixels), how far in the house is drawn, and the UI's scale. */
    abstract resize(screenCentreX : number, screenCentreY : number, zoom : number, uiScale : number) : void;

    /** Play starts (the title card's Play): the level's last bit of setting up, its welcome cards. Returns whether the controls help bar is wanted. */
    abstract begin() : boolean;

    /** Stops the game (the title, the pause menu, the debug menu, the tab hidden), or carries on. */
    abstract pause() : void;

    abstract resume() : void;

    /** Stopped: paused, or a dialog up. */
    abstract isPaused() : boolean;

    /** Being played: not stopped, and Dudu not yet found. */
    abstract isPlaying() : boolean;

    /** Takes the game down for good: its chunks let go. */
    abstract dispose() : void;
}
