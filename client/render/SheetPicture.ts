import type { SpriteBase } from './spriteBase';

/** One picture on a sheet: what it is, and where its pixels lie (inside its gutter). */
export interface SheetPicture {
    readonly key : string;
    /** Its size in world units, and how far up from where it's placed its box is drawn (`Texture.liftY`). */
    readonly width : number;
    readonly height : number;
    readonly liftY : number;
    /** Its top left corner on the sheet, and its size there, in pixels (the gutter is round this). */
    readonly x : number;
    readonly y : number;
    readonly pixelWidth : number;
    readonly pixelHeight : number;
    /** Where it stands on the ground (`spriteBase`), or null where nothing is drawn. */
    readonly base : SpriteBase | null;
    /** The numbers its art worked out as it painted it (`Texture.measures`): a picture of words' box, a glyph's advance. */
    readonly measures : readonly number[];
    /** Whether it comes and goes (a `TransientTexture`: words), kept by the GPU apart from the sprites. */
    readonly isTransient : boolean;
    /** Whether it has a companion plane (`Texture.plane`), at the same place on the request's plane sheet. */
    readonly hasPlane : boolean;
}
