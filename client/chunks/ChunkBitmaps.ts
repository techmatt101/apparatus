import type { HeldInParts, HeldPicture, HeldSource } from '../render/draw/HeldPicture';
import { FloorCounts, type FloorAnswer, type FloorSource, IN_VIEW_PRIORITY, letPictureGo, REPAINT_PRIORITY } from './FloorSource';
import { CHUNK_EVENT_STRIDE, ChunkEvent, type ChunkEventLog } from '../../contract/world/chunkEvents';
import { CHUNK_SIZE, chunkKey } from '../../contract/world/constants';

/** The camera's view as the floors need it (a `CameraPose` is one): where it looks, and its edges, in world units. */
export interface FloorView {
    readonly x : number;
    readonly y : number;
    readonly left : number;
    readonly top : number;
    readonly right : number;
    readonly bottom : number;
}

/**
 * What a game's floors are painted from (`L`, its look of a chunk), as the floors need it: how a loaded chunk looks now
 * (null for one not loaded), and whether two looks of the same chunk paint the same picture.
 */
export interface FloorLooks<L> {
    lookAt(cx : number, cy : number) : L | null;
    isSame(a : L, b : L) : boolean;
}

/** A loaded chunk's floor picture, and the look it was painted from. */
export interface ChunkPicture<L> {
    readonly cx : number;
    readonly cy : number;
    /** chunkKey(cx, cy). */
    readonly key : string;
    look : L;
    /** Its picture held on the GPU, what the floor draws; null while it hasn't come, and while the chunk is far from the screen. */
    held : HeldPicture | null;
}

/**
 * Where each floor picture goes as it comes: copied to the GPU (`DrawExecutor.hold`), whole or a strip at a time, and
 * let go of once no longer drawn.
 */
export interface PictureHandOff {
    /**
     * Takes a picture's pixels: what draws it from then on. Its pixels may still be read after this returns, so the
     * hand-off says when they have been, by calling `free` (at once or later, once).
     */
    hold(picture : HeldSource, free : () => void, plane? : HeldSource | null) : HeldPicture;
    /** As `hold`, a strip at a time (see HeldInParts), so the copy is spread over the gaps between frames. Where there's none, every picture is held whole. */
    holdInParts? (picture : HeldSource, free : () => void) : HeldInParts;
    /** Lets go of what was made of a picture no longer drawn. */
    letGo(held : HeldPicture) : void;
}

/** Told when a chunk's picture is placed (it came, or came afresh) and when its chunk unloads. */
export interface ChunkPictureListener<L> {
    pictured(chunk : ChunkPicture<L>) : void;
    /** Before its picture is let go: it may still be looked at. */
    forgotten(chunk : ChunkPicture<L>) : void;
}

/** What a floor was asked for. */
enum FloorFor {
    /** A loaded chunk with no picture: placed as it comes. */
    LOAD,
    /** A loaded chunk painted afresh (the graphics changed): its old picture drawn until the new one is placed as it comes. */
    REFRESH,
    /** A loaded chunk a secret room opened in: held as it comes, and swapped in when whoever drew the change asks again (`repaint`). */
    REPAINT,
}

/**
 * How far round the camera's view a chunk's floor is held (world units, on every side): half a chunk. A chunk is asked
 * for as soon as any of it is that close, so at walking pace (about 200 units a second) its floor has well over a
 * second to come before it scrolls into view; the paint worker takes a few milliseconds a floor on a laptop, tens on a phone.
 */
export const FLOOR_MARGIN = CHUNK_SIZE / 2;
/** How much further off a chunk must go before its floor is let go: so walking to and fro across an edge doesn't paint it again and again. */
export const FLOOR_SLACK = CHUNK_SIZE / 4;
/**
 * The margin is grown the way the view is moving by its speed times this many steps (a second of game time), up to
 * FLOOR_LEAD_MOST: a train or a trolley ride (up to 560 units a second) still finds its floors there before it reaches them.
 */
const LEAD_STEPS = 10;
export const FLOOR_LEAD_MOST = CHUNK_SIZE * 3 / 4;
/** How quickly the view's speed is learnt, a step at a time. */
const SPEED_LEARNT = 0.3;
/** How many times a floor is asked for: once more after it fails, then the floors are given up on (see `onGone`). */
const TRIES = 2;
/** What one strip of a picture's copy to the GPU is expected to take (ms): one is begun between frames only with this long left. */
const STRIP_MS = 2;

/** One floor asked for: what for, and how far it has got (arrived, then copied to the GPU). */
class Asked<L> {
    id = -1;
    /** Arrived and not yet copied to the GPU (whole, or the strips left). */
    picture : HeldSource | null = null;
    parts : HeldInParts | null = null;
    /** Copied to the GPU, not yet placed on its chunk. */
    held : HeldPicture | null = null;
    isAnswered = false;

    constructor(readonly key : string, readonly look : L, readonly why : FloorFor, readonly priority : number,
        readonly askedAt : number, readonly tries : number) {}
}

/** How far a chunk is from the box (world units): 0 if they touch. */
function distanceFrom(cx : number, cy : number, left : number, top : number, right : number, bottom : number) : number {
    const x0 = cx * CHUNK_SIZE, y0 = cy * CHUNK_SIZE;
    const dx = Math.max(0, x0 - right, left - (x0 + CHUNK_SIZE));
    const dy = Math.max(0, y0 - bottom, top - (y0 + CHUNK_SIZE));
    return Math.hypot(dx, dy);
}

/** Whether any of a chunk is in the view, edges included (as `isChunkInPoseView` has it). */
function isInView(view : FloorView, cx : number, cy : number) : boolean {
    return distanceFrom(cx, cy, view.left, view.top, view.right, view.bottom) === 0;
}

/** Who wants a floor's picture, and how much: a loaded chunk, and how far it is from the view. */
interface Wanted<L> {
    readonly chunk : ChunkPicture<L>;
    readonly distance : number;
}

/** What ChunkBitmaps is made with beyond its looks, source and hand-off. */
export interface ChunkBitmapsOptions {
    /** What becomes of the floors asked for, counted for the hitch readout. */
    readonly counts? : FloorCounts;
    /** The clock round trips are timed by, and strips between frames fit by (ms). */
    readonly clock? : () => number;
    /** Told once, if a floor fails twice: nothing more can be painted, so the game can't go on. */
    readonly onGone? : (error : string) => void;
}

/**
 * The loaded chunks' floor pictures, painted elsewhere (a `FloorSource`: the paint worker on the page, a `LocalPainter`
 * in the tests) and held on the GPU only near the screen.
 *
 * - Which chunks: those loaded (`take`, from the chunks' log after each step) that are within FLOOR_MARGIN of the
 *   camera's view, grown further the way it's moving (`keepNear`, each frame). They're asked for nearest first; one is
 *   let go once it's FLOOR_SLACK beyond that, and asked for again if it comes back.
 * - A floor that comes for a chunk in view is copied to the GPU at once; one for a chunk round it is copied a strip at a
 *   time between frames (`copyBetween`), or at once if its chunk comes into view first. A chunk whose floor hasn't come
 *   isn't drawn (the curtain covers the view meanwhile).
 * - A chunk the log says changed (a secret room opened) is marked (`wasChanged`): whoever draws what changed (the
 *   secret rooms' covers) asks for it afresh (`repaint`), and its old picture is drawn until the new one comes.
 * - A floor that fails is asked for once more; if that fails too, the floors are given up on (`onGone`).
 */
export class ChunkBitmaps<L> {
    readonly #looks : FloorLooks<L>;
    readonly #source : FloorSource<L>;
    readonly #handOff : PictureHandOff;
    readonly #chunks = new Map<string, ChunkPicture<L>>();
    readonly #changed = new Set<string>();
    readonly #listeners : ChunkPictureListener<L>[] = [];
    readonly #asked = new Map<string, Asked<L>>();
    readonly #clock : () => number;
    readonly #onGone : (error : string) => void;
    #isGone = false;
    /** What became of the floors asked for (see FloorCounts). */
    readonly counts : FloorCounts;
    /** How many chunks have loaded, all told (the hitch readout counts them by the frame). */
    loads = 0;
    /** The view as last told (`keepNear`), and how fast it has been moving (world units a step). */
    #pose : FloorView | null = null;
    #lastX = 0;
    #lastY = 0;
    #speedX = 0;
    #speedY = 0;

    constructor(looks : FloorLooks<L>, source : FloorSource<L>, handOff : PictureHandOff, options : ChunkBitmapsOptions = {}) {
        this.#looks = looks;
        this.#source = source;
        this.#handOff = handOff;
        this.counts = options.counts ?? new FloorCounts();
        this.#clock = options.clock ?? (() => performance.now());
        this.#onGone = options.onGone ?? ((error) => console.error(`The floors could not be painted: ${error}`));
    }

    /** Whether a loaded chunk's floor is there to draw (false for one not loaded). */
    isPictured(key : string) : boolean {
        const chunk = this.#chunks.get(key);
        return chunk !== undefined && chunk.held !== null;
    }

    /** Tells `listener` of every picture placed or chunk unloaded from now on. */
    listen(listener : ChunkPictureListener<L>) {
        this.#listeners.push(listener);
    }

    /** Every loaded chunk's record, in the order they loaded. */
    all() : IterableIterator<ChunkPicture<L>> {
        return this.#chunks.values();
    }

    at(key : string) : ChunkPicture<L> | undefined {
        return this.#chunks.get(key);
    }

    /** Notes the chunks the log says loaded, unloaded and changed, in order, and clears it. */
    take(log : ChunkEventLog) {
        const entries = log.entries;
        for (let i = 0; i < entries.length; i += CHUNK_EVENT_STRIDE) {
            const cx = entries[i + 1], cy = entries[i + 2];
            const key = chunkKey(cx, cy);
            switch (entries[i]) {
                case ChunkEvent.LOADED: this.#load(cx, cy, key); break;
                case ChunkEvent.UNLOADED: this.#unload(key); break;
                case ChunkEvent.CHANGED: this.#change(key); break;
            }
        }
        log.clear();
    }

    /** Whether a chunk changed (CHANGED) since its picture was last placed. */
    wasChanged(key : string) : boolean {
        return this.#changed.has(key);
    }

    /** Says a chunk's change has been looked at and needs no painting afresh after all. */
    markSeen(chunk : ChunkPicture<L>) {
        this.#changed.delete(chunk.key);
    }

    /** How a loaded chunk looks now, as the simulation says. */
    lookNow(chunk : ChunkPicture<L>) : L {
        return this.#looks.lookAt(chunk.cx, chunk.cy) ?? chunk.look;
    }

    /**
     * Holds the floors of the loaded chunks near the camera's view (`pose`; `dt` the game time since the last call, in
     * steps, for how fast it's moving) and lets go of those gone far from it: see the class. A floor that came for a
     * chunk round the view, and is still being copied, is finished now if its chunk has come into view.
     */
    keepNear(pose : FloorView, dt : number) {
        this.#learnSpeed(pose, dt);
        this.#pose = pose;
        const leadX = Math.max(-FLOOR_LEAD_MOST, Math.min(FLOOR_LEAD_MOST, this.#speedX * LEAD_STEPS));
        const leadY = Math.max(-FLOOR_LEAD_MOST, Math.min(FLOOR_LEAD_MOST, this.#speedY * LEAD_STEPS));
        const left = pose.left - FLOOR_MARGIN + Math.min(leadX, 0), right = pose.right + FLOOR_MARGIN + Math.max(leadX, 0);
        const top = pose.top - FLOOR_MARGIN + Math.min(leadY, 0), bottom = pose.bottom + FLOOR_MARGIN + Math.max(leadY, 0);
        const wanted : Wanted<L>[] = [];
        for (const chunk of this.#chunks.values()) {
            const near = distanceFrom(chunk.cx, chunk.cy, left, top, right, bottom);
            if (near > FLOOR_SLACK) {
                this.#letGoOf(chunk);
                continue;
            }
            const asked = this.#asked.get(chunk.key);
            if (asked !== undefined) {
                if (asked.why !== FloorFor.REPAINT && isInView(pose, chunk.cx, chunk.cy) && this.#heldNow(asked)) this.#place(asked);
                continue;
            }
            if (chunk.held === null && near === 0) wanted.push({ chunk, distance: distanceFrom(chunk.cx, chunk.cy, pose.left, pose.top, pose.right, pose.bottom) });
        }
        wanted.sort((a, b) => a.distance - b.distance);
        for (const { chunk, distance } of wanted) {
            // Gone from the list since (a sync source's answer placed it, or it failed for good).
            if (chunk.held !== null || this.#asked.has(chunk.key) || this.#isGone) continue;
            this.#ask(chunk.key, this.lookNow(chunk), FloorFor.LOAD, IN_VIEW_PRIORITY + distance / CHUNK_SIZE, 1);
        }
    }

    /** The view's speed (world units a step), learnt from how far it moved; a jump of over a chunk (a teleport) starts it again from still. */
    #learnSpeed(pose : FloorView, dt : number) {
        const last = this.#pose;
        if (last !== null && dt > 0) {
            const movedX = pose.x - this.#lastX, movedY = pose.y - this.#lastY;
            if (Math.abs(movedX) > CHUNK_SIZE || Math.abs(movedY) > CHUNK_SIZE) {
                this.#speedX = this.#speedY = 0;
            } else {
                this.#speedX += (movedX / dt - this.#speedX) * Math.min(1, SPEED_LEARNT * dt);
                this.#speedY += (movedY / dt - this.#speedY) * Math.min(1, SPEED_LEARNT * dt);
            }
        }
        this.#lastX = pose.x;
        this.#lastY = pose.y;
    }

    /** Between frames, until `deadline` (on the clock): the floors come for chunks round the view, copied to the GPU a strip at a time, nearest first, and placed once copied. */
    copyBetween(deadline : number) {
        const handOff = this.#handOff;
        if (handOff.holdInParts === undefined) return;
        const come = [...this.#asked.values()].filter((asked) => asked.why !== FloorFor.REPAINT && asked.held === null && (asked.picture !== null || asked.parts !== null));
        come.sort((a, b) => a.priority - b.priority);
        for (const asked of come) {
            let parts = asked.parts;
            if (parts === null) {
                if (this.#clock() + STRIP_MS > deadline) return;
                const picture = asked.picture!;
                asked.picture = null;
                parts = asked.parts = handOff.holdInParts(picture, () => letPictureGo(picture));
            }
            while (!parts.isDone) {
                if (this.#clock() + STRIP_MS > deadline) return;
                parts.copyNext();
            }
            asked.held = parts.held;
            asked.parts = null;
            this.#place(asked);
        }
    }

    /**
     * A loaded chunk a secret room opened in, painted afresh from `look` (by default how it looks now): returns what its
     * old picture was held as, to fade out and let go of (`letGo`) once nothing draws it, once the new one has come and
     * is drawn; null until then (ask again next frame), and if it had none.
     */
    repaint(chunk : ChunkPicture<L>, look : L = this.lookNow(chunk)) : HeldPicture | null {
        const key = chunk.key;
        const asked = this.#asked.get(key);
        if (asked !== undefined && asked.why === FloorFor.REPAINT && this.#looks.isSame(asked.look, look)) return asked.held === null ? null : this.#place(asked);
        if (asked !== undefined) this.#drop(asked);
        if (chunk.held === null) {
            // Nothing drawn: its floor is asked for as it looks now when it's wanted.
            chunk.look = look;
            this.#changed.delete(key);
            return null;
        }
        this.#ask(key, look, FloorFor.REPAINT, REPAINT_PRIORITY, 1);
        // A source that answers at once has it here already.
        const now = this.#asked.get(key);
        return now !== undefined && now.held !== null ? this.#place(now) : null;
    }

    /** Lets go of what an old picture was held as (from `repaint`). */
    letGo(held : HeldPicture) {
        this.#handOff.letGo(held);
    }

    /**
     * Every held floor painted afresh (the graphics changed), its old picture drawn until its new one comes. `isLost`:
     * the GPU lost every picture, so none is drawn, and each is asked for again as if its chunk had just loaded.
     */
    repaintAll(isLost = false) {
        for (const asked of [...this.#asked.values()]) this.#drop(asked);
        for (const chunk of this.#chunks.values()) {
            if (isLost) chunk.held = null;
            if (chunk.held !== null) this.#ask(chunk.key, this.lookNow(chunk), FloorFor.REFRESH, IN_VIEW_PRIORITY, 1);
        }
        // The lost ones, at once, nearest first.
        if (isLost && this.#pose !== null) this.keepNear(this.#pose, 0);
    }

    /** Lets every picture go, as the game is taken down: no one is told. */
    clear() {
        for (const asked of [...this.#asked.values()]) this.#drop(asked);
        for (const chunk of this.#chunks.values()) if (chunk.held !== null) this.#handOff.letGo(chunk.held);
        this.#chunks.clear();
        this.#changed.clear();
    }

    /** How many floors are asked for and not yet placed. */
    get waiting() : number {
        return this.#asked.size;
    }

    /** The bytes of the floors that have come and wait to be copied to the GPU. */
    waitingBytes() : number {
        let bytes = 0;
        for (const asked of this.#asked.values()) if (asked.picture !== null) bytes += asked.picture.width * asked.picture.height * 4;
        return bytes;
    }

    /** How many floors are held on the GPU: placed on their chunks, and come but not yet placed. */
    heldCount() : number {
        let count = 0;
        for (const chunk of this.#chunks.values()) if (chunk.held !== null) count++;
        for (const asked of this.#asked.values()) if (asked.held !== null) count++;
        return count;
    }

    #load(cx : number, cy : number, key : string) {
        const look = this.#looks.lookAt(cx, cy);
        if (look === null) return;
        // Loaded again in its place (a hand-built world's chunk put down afresh): the old one goes first.
        if (this.#chunks.has(key)) this.#unload(key);
        this.#chunks.set(key, { cx, cy, key, look, held: null });
        this.loads++;
    }

    #unload(key : string) {
        const chunk = this.#chunks.get(key);
        if (chunk === undefined) return;
        const asked = this.#asked.get(key);
        if (asked !== undefined) this.#drop(asked);
        this.#chunks.delete(key);
        this.#changed.delete(key);
        for (const listener of this.#listeners) listener.forgotten(chunk);
        // Only now: listeners may still look at the chunk's picture while it unloads.
        const held = chunk.held;
        chunk.held = null;
        if (held !== null) this.#handOff.letGo(held);
    }

    /** A chunk changed: what was asked for it is out of date. One drawn is marked, for whoever draws the change to repaint; one not drawn is asked for as it is now when it's wanted. */
    #change(key : string) {
        const chunk = this.#chunks.get(key);
        if (chunk === undefined) return;
        const asked = this.#asked.get(key);
        if (asked !== undefined) this.#drop(asked);
        if (chunk.held !== null) this.#changed.add(key);
        else chunk.look = this.lookNow(chunk);
    }

    /** A chunk gone far from the view: its floor let go of, and whatever was asked for it. */
    #letGoOf(chunk : ChunkPicture<L>) {
        const asked = this.#asked.get(chunk.key);
        if (asked !== undefined) this.#drop(asked);
        const held = chunk.held;
        if (held === null) return;
        chunk.held = null;
        this.counts.letGo++;
        this.#handOff.letGo(held);
    }

    #ask(key : string, look : L, why : FloorFor, priority : number, tries : number) {
        const asked = new Asked(key, look, why, priority, this.#clock(), tries);
        this.#asked.set(key, asked);
        this.counts.asked++;
        // A source in this thread answers before `ask` returns: the answer finds the entry already kept.
        const id = this.#source.ask(look, priority, (answer) => this.#answered(asked, answer));
        if (!asked.isAnswered) asked.id = id;
    }

    #answered(target : Asked<L>, answer : FloorAnswer) {
        target.isAnswered = true;
        target.id = -1;
        const picture = answer.picture;
        const plane = answer.plane ?? null;
        if (this.#asked.get(target.key) !== target) {
            // No longer wanted (a source that answers whatever is cancelled).
            if (picture !== null) letPictureGo(picture);
            if (plane !== null) letPictureGo(plane);
            return;
        }
        if (picture === null) {
            this.counts.failed++;
            this.#asked.delete(target.key);
            const error = answer.error ?? 'no picture';
            if (target.tries < TRIES) {
                console.warn(`A floor could not be painted, so it is asked for again: ${error}`);
                this.#ask(target.key, target.look, target.why, target.priority, target.tries + 1);
            } else if (!this.#isGone) {
                this.#isGone = true;
                this.#onGone(error);
            }
            return;
        }
        this.counts.came(answer.ms, this.#clock() - target.askedAt);
        const chunk = this.#chunks.get(target.key);
        const pose = this.#pose;
        const inView = chunk === undefined || pose === null || isInView(pose, chunk.cx, chunk.cy);
        if (plane === null && target.why !== FloorFor.REPAINT && !inView && this.#handOff.holdInParts !== undefined) {
            // Round the view: copied a strip at a time between frames (or at once, if its chunk comes into view first).
            target.picture = picture;
            return;
        }
        // A floor with a plane (normals) is held whole as it comes, its plane copied in beside it.
        target.held = plane === null ? this.#handOff.hold(picture, () => letPictureGo(picture))
            : this.#handOff.hold(picture, () => {
                letPictureGo(picture);
                letPictureGo(plane);
            }, plane);
        // A secret room's waits for whoever drew the change to ask again; the rest are placed now.
        if (target.why !== FloorFor.REPAINT) this.#place(target);
    }

    /** Whether it's held on the GPU now: finishing the copy of one that has come. */
    #heldNow(asked : Asked<L>) : boolean {
        if (asked.held !== null) return true;
        const parts = asked.parts;
        if (parts !== null) {
            parts.finish();
            asked.held = parts.held;
            asked.parts = null;
            return true;
        }
        const picture = asked.picture;
        if (picture === null) return false;
        asked.picture = null;
        asked.held = this.#handOff.hold(picture, () => letPictureGo(picture));
        return true;
    }

    /** Puts a held floor on its chunk and tells the listeners. A repaint returns what the chunk had (to fade out); otherwise that is let go. */
    #place(asked : Asked<L>) : HeldPicture | null {
        this.#asked.delete(asked.key);
        const chunk = this.#chunks.get(asked.key)!;
        const old = chunk.held;
        chunk.held = asked.held;
        chunk.look = asked.look;
        this.#changed.delete(asked.key);
        for (const listener of this.#listeners) listener.pictured(chunk);
        if (asked.why === FloorFor.REPAINT) return old;
        if (old !== null) this.#handOff.letGo(old);
        return null;
    }

    /** Cancels an ask, or lets go of what came of it. */
    #drop(asked : Asked<L>) {
        if (this.#asked.get(asked.key) === asked) this.#asked.delete(asked.key);
        if (!asked.isAnswered && asked.id >= 0) {
            this.#source.cancel(asked.id);
            this.counts.cancelled++;
        }
        if (asked.picture !== null) letPictureGo(asked.picture);
        asked.picture = null;
        if (asked.parts !== null) {
            asked.parts.stop();
            this.#handOff.letGo(asked.parts.held);
            asked.parts = null;
        }
        if (asked.held !== null) this.#handOff.letGo(asked.held);
        asked.held = null;
    }
}
