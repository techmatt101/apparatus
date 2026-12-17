import { Damage } from './Damage';
import { Health } from './Health';

/** The slots `combat` reads on an entity: the game's GameSlots implements it, and hands a SlotsOf<CombatSlots> to whatever reads them. */
export interface CombatSlots {
    health : Health | null;
    damage : Damage | null;
}
