/**
 * Which units a command is in. The list says once where each space begins (`DrawList.space`, with the
 * matrix from its units to the canvas's own pixels), so an executor applies the camera once rather
 * than per command.
 */
export enum Space {
    /** The house, under the camera (and any shake). */
    WORLD,
    /** The screen, in CSS (UI) pixels. */
    SCREEN,
    /** A target's own pixels, between `target` and `endTarget`. */
    TARGET,
}
