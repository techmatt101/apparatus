/*
 * A pose: a drawing (or a few that belong together) caught at one moment, from a frame filled by hand as a game's
 * `describe` would fill it, with whatever stands with it (a figure no painter of it draws). The painter gallery
 * (`runPainterGallery`) draws each pose in a cell of its own, and a game's painters' tests paint the same frames.
 *
 * A pose is placed round `POSE_X`, `POSE_Y` (a figure's feet, or the middle of what it shows) and keeps to a world of
 * its own: a time it needs is a fixed number, so every run shows the same instant.
 */

/** Where a pose stands what it shows: the middle of its cell. */
export const POSE_X = 500;
export const POSE_Y = 350;

/** Something standing in a pose that no painter of it draws, stood on its feet at (x, y) as the renderer stands an entity. */
export class PoseFigure {
    readonly sprite : number;
    readonly x : number;
    readonly y : number;
    /** Mirrored, as facing left. */
    readonly flipped : boolean;
    /** Drawn this much its picture's size, about its feet. */
    readonly scale : number;
    /** Flashing white as the renderer flashes a figure that's been hit, 0 to 1. */
    readonly flash : number;

    constructor(sprite : number, x = POSE_X, y = POSE_Y, flipped = false, scale = 1, flash = 0) {
        this.sprite = sprite;
        this.x = x;
        this.y = y;
        this.flipped = flipped;
        this.scale = scale;
        this.flash = flash;
    }
}

/**
 * A pose of frames `F`: what it shows in paint order (a drawing by its id, which the game's painters draw; a figure; or a
 * step `S` of the game's own, which the game draws), and how it fills its frame.
 */
export interface Pose<F, S> {
    /** What it shows, for the cell's label: a few words. */
    readonly name : string;
    readonly shows : readonly (number | PoseFigure | S)[];
    /** How many world units across its cell is (the gallery's own unless set): room for the widest thing it shows. */
    readonly span? : number;
    /** Writes its records into a fresh frame, as the game's `describe` would. */
    fill(frame : F) : void;
}

/** A part of a game's poses, by the name the gallery's `?part=` picks it by. */
export interface PosedPart<F, S> {
    readonly part : string;
    readonly poses : readonly Pose<F, S>[];
}
