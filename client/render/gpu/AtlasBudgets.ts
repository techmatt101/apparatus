import { ATLAS_PAGE, SPRITE_PAGES } from './SpriteAtlas';
import { TRANSIENT_PAGE, TRANSIENT_PAGES } from '../TransientTexture';

/**
 * How much of the GPU's memory the executor's two atlases may take: the sprites' pages (each `spritePage` pixels
 * square, `spritePages` of them before an idle one is emptied) and the transient pictures' (`transientPage` square,
 * `transientPages` of them before they start again). A game sizes them to its own art; the defaults are the sizes
 * `SpriteAtlas` and `TransientTexture` give (Cake Adventure's, worked out from a long tour of a house).
 */
export class AtlasBudgets {
    spritePage : number = ATLAS_PAGE;
    spritePages : number = SPRITE_PAGES;
    transientPage : number = TRANSIENT_PAGE;
    transientPages : number = TRANSIENT_PAGES;
}
