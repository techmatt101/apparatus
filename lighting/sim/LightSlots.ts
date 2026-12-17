import { Flicker } from './Flicker';
import { Light } from './Light';
import { ShadowCaster } from './ShadowCaster';

/**
 * The slots the lighting reads on an entity, which a game's own `GameSlots` subclass implements (each null where the entity
 * has none) and hands to the lighting through a `SlotsOf<LightSlots>` it writes (`return components.game as MySlots`). Its
 * `take` puts each of these components in its field (by `instanceof`).
 */
export interface LightSlots {
    light : Light | null;
    flicker : Flicker | null;
    shadowCaster : ShadowCaster | null;
}
