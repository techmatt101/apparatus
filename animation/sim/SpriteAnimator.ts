import { Component } from '../../sim/core/components/Component';
import { ComponentDirectory } from '../../sim/core/components/ComponentDirectory';
import { Material } from '../../sim/core/components/Material';
import { SpriteAnimation, SpriteAnimationData } from './SpriteAnimation';

/** Shows a sprite animation's frames on its entity's Material, a sprite reference each, as game time goes by. */
export class SpriteAnimator extends Component {
    private material : Material;
    private animation : SpriteAnimation;

    constructor(material : Material, data : SpriteAnimationData) {
        super();
        this.material = material;
        this.animation = new SpriteAnimation(data);
    }

    /** Plays it again from its first frame. */
    play() : void {
        this.animation.play();
    }

    update(dt : number) : void {
        if (this.animation.update(dt)) this.material.setSprite(this.animation.frame.sprite);
    }

    /** Goes in the game's slot for it (AnimationSlots). */
    build(components : ComponentDirectory) : void {
        components.toGameSlot(this);
    }
}

/** The slot `animation` reads on an entity, for a game whose GameSlots holds sprite animators. */
export interface AnimationSlots {
    spriteAnimator : SpriteAnimator | null;
}
