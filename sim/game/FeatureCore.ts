import { SaveValue, SaveWriter } from '../save/SaveWriter';

/**
 * The engine's part of one game mechanic: the hooks a world calls on each of its features, in feature order. A game's
 * own feature class extends it with what the game's frame, shell and saves need (Cake Adventure's `Feature`: what it
 * describes and draws, its debug entries, the name it is saved under). It holds nothing and makes nothing, so extending
 * it changes no construction, update or draw order. Every hook does nothing unless the feature has one of its own.
 */
export abstract class FeatureCore {
    /**
     * Once every feature in the world is built, before a save is restored: look up the hosts this
     * adds to and hook in (features can't see each other while they're being built). Runs once, in
     * feature order, in every world.
     */
    connect() : void {}

    /** Runs before physics, while the game is unpaused. For things that read the player's input. */
    beforeSystems(dt : number) : void {}

    /** Runs after physics, the camera and the quest, while the game is unpaused. */
    update(dt : number) : void {}

    /** Runs every frame, even when paused. For animation and on-screen gauges. */
    animate(dt : number) : void {}

    /** Writes what a saved game keeps of this feature: only what lasts, nothing on a timer. */
    save(writer : SaveWriter) : void {}

    /**
     * Puts back what `save` wrote, in a world just built (every feature there, the quest and stats
     * already restored). Quietly: no sounds, toasts, dialogs, cards or analytics, as none of it is happening now.
     */
    restore(saved : SaveValue) : void {}
}
