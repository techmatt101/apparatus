import { EffectEvent, EffectListener } from '../../contract/effects/EffectEvent';

/**
 * The little effects the rules ask for, as events (`contract/effects/EffectEvent.ts`, each of a kind of the game's
 * own), written down in the order asked for, with a mark of the game's `timeKind` where the world's update says time
 * has passed for what's showing. The rules never tell anyone: whoever shows them (the client's particles) plays the
 * log back after the world's update (`playBack`), which empties it. Nothing in the rules reads them back.
 *
 * A world whose log nobody plays back (headless, on a server, a world a test plays aside) has it cleared as each step
 * begins; one whose runner sets `isPlayedBack` keeps it until it's played. A game's own log extends this with a method
 * for each of its effects.
 */
export class EffectLog {
    /** The effects since the log was last played back or cleared, in the order asked for: the first `count` of them (the rest are kept to reuse). */
    readonly events : EffectEvent[] = [];
    count : number = 0;
    /** How many effects have been asked for since the world began (time passing not counted). */
    emitted : number = 0;
    /** Whether whoever runs the world plays this log back after each update: then the world leaves it for them to empty. */
    isPlayedBack : boolean = false;
    /** The game's kind of effect that marks time passing. */
    private readonly timeKind : i32;

    constructor(timeKind : i32) {
        this.timeKind = timeKind;
    }

    /**
     * Game time passing for whatever's showing, at this point among the effects: the world's update says
     * so between its rules and its animation, where the particles have always moved on.
     */
    passTime(dt : number) : void {
        const event = this.fill(this.timeKind, 0, 0, 0, 0, '', '');
        event.dt = dt;
    }

    /** Empties the log, unheard. */
    clear() : void {
        this.count = 0;
    }

    /** Hands every effect in the log to `listener`, in the order asked for, time marks and all, and empties it. */
    playBack(listener : EffectListener) : void {
        const events = this.events;
        for (let i = 0; i < this.count; i++) listener.heard(events[i]);
        this.count = 0;
    }

    /** An effect of `kind` asked for, written down. */
    protected push(kind : number, x : number, y : number, count : number, spread : number, colour : string, text : string) : void {
        this.fill(kind, x, y, count, spread, colour, text);
        this.emitted++;
    }

    /** The next record in the log, filled in. */
    private fill(kind : number, x : number, y : number, count : number, spread : number, colour : string, text : string) : EffectEvent {
        const event = this.next();
        event.kind = kind;
        event.x = x;
        event.y = y;
        event.count = count;
        event.spread = spread;
        event.colour = colour;
        event.text = text;
        event.dt = 0;
        return event;
    }

    private next() : EffectEvent {
        if (this.count === this.events.length) this.events.push(new EffectEvent());
        const event = this.events[i32(this.count)];
        this.count++;
        return event;
    }
}
