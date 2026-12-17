/**
 * One effect the rules asked for this step, as plain data: what (a kind of the game's own, numbered from 0), where,
 * and the few numbers, colour or words it takes. Written down in an `EffectLog` and played back to an EffectListener.
 */
export class EffectEvent {
    kind : number = 0;
    x : number = 0;
    y : number = 0;
    /** How many bits it's made of (hearts, sparkles, crumbs, puffs). */
    count : number = 0;
    /** How far a puff spreads. */
    spread : number = 0;
    /** The crumbs' (or feathers') colour. */
    colour : string = '';
    /** A word's words. */
    text : string = '';
    /** How much game time passes, for the log's mark of time passing (see EffectLog.passTime). */
    dt : number = 0;
}

/** Hears each effect as a world's log is played back after its update (the client's particles: see `EffectLog.playBack` in the simulation). */
export abstract class EffectListener {
    abstract heard(event : EffectEvent) : void;
}
