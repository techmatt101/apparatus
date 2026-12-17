import { Random } from '../../contract/math/random';
import { CharacterAnimator } from './CharacterAnimator';
import { Collision, CollisionLayer } from '../../sim/core/components/Collision';
import { Material } from '../../sim/core/components/Material';
import { Entity } from '../../sim/core/Entity';
import { ZIndexLayer } from '../../sim/core/level/ZIndexLayer';
import { Box } from '../../sim/geometry/Box';
import { Circle } from '../../sim/geometry/Circle';
import { IVector } from '../../contract/world/IVector';
import { Point } from '../../sim/geometry/Point';

/** The box a character stands in. */
export const CHARACTER_BOX : number = 44;
/** How wide a character's body is, for bumping into things. */
export const BODY_RADIUS : number = 16;
const CHARACTER_SHADOW : number = 15;

/** A character's picture: upright whichever way they face, with a shadow, y-sorted among everyone standing. */
export function characterMaterial(sprite : number) : Material {
    const material = new Material();
    material.setSprite(sprite);
    material.shadowRadius = CHARACTER_SHADOW;
    material.zIndex = ZIndexLayer.FOREGROUND;
    return material;
}

/** Someone who stands about, bobbing and blinking as their animator says, solid to the player and enemies alike. Not yet added to the level. */
export function spawnCharacter(name : string, sprite : number, position : IVector, random : Random) : Entity {
    const character = new Entity(name, new Point(position.x, position.y, 0), new Box(CHARACTER_BOX, CHARACTER_BOX));
    const material = character.addComponent(characterMaterial(sprite));
    character.addComponent(new CharacterAnimator(character.pos, material, random));
    character.addComponent(Collision.circle(new Circle(BODY_RADIUS, character.pos), CollisionLayer.PROP, CollisionLayer.PLAYER | CollisionLayer.ENEMY));
    character.build();
    return character;
}

/** A plain standing thing in the world, y-sorted with everyone else. Not yet added to the level. */
export function spawnPart(name : string, sprite : number, shadowRadius : number) : Entity {
    const entity = new Entity(name, new Point(0, 0, 0), new Box(40, 40));
    const material = entity.addComponent(new Material());
    material.setSprite(sprite);
    material.shadowRadius = shadowRadius;
    material.zIndex = ZIndexLayer.FOREGROUND;
    entity.build();
    return entity;
}
