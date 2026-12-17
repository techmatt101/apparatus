import { describe, expect, it } from 'vitest';
import { AnimationFrame, SpriteAnimation, SpriteAnimationData } from './SpriteAnimation';
import { SpriteAnimator } from './SpriteAnimator';
import { Material } from '../../sim/core/components/Material';

/** Two sprites of a sheet, as a game numbers them. */
const FIRST = 11;
const SECOND = 12;

/** What a material wears after an animation's updates, by a SpriteAnimator. */
function worn(data : SpriteAnimationData, wearing : number, steps : number[], playFirst = false) {
    const material = new Material();
    material.setSprite(wearing);
    const animator = new SpriteAnimator(material, data);
    if (playFirst) animator.play();
    const seen : number[] = [];
    for (let i = 0; i < steps.length; i++) {
        animator.update(steps[i]);
        seen.push(material.sprite);
    }
    return { seen, animator, material };
}

describe('SpriteAnimation', () => {
    it('advances to the frame whose time has been reached, then loops', () => {
        expect(worn(new SpriteAnimationData(4, [new AnimationFrame(FIRST, 2), new AnimationFrame(SECOND, 4)]), FIRST, [2.5, 2]).seen).toEqual([SECOND, FIRST]);
    });

    it('stays on the last frame when the loop runs longer than its keyframes', () => {
        expect(worn(new SpriteAnimationData(2, [new AnimationFrame(FIRST, 0), new AnimationFrame(SECOND, 1)]), FIRST, [1.5]).seen).toEqual([SECOND]);
    });

    it('rests on its last frame when it only plays once, until it is played', () => {
        expect(worn(new SpriteAnimationData(2, [new AnimationFrame(FIRST, 1), new AnimationFrame(SECOND, 2)], true), SECOND, [10]).seen).toEqual([SECOND]);
    });

    it('runs through once when played, then holds the last frame instead of looping', () => {
        expect(worn(new SpriteAnimationData(2, [new AnimationFrame(FIRST, 1), new AnimationFrame(SECOND, 2)], true), SECOND, [0.5, 1, 10], true).seen)
            .toEqual([FIRST, SECOND, SECOND]);
    });

    it('starts again from the first frame when played mid-way', () => {
        const { animator, material } = worn(new SpriteAnimationData(2, [new AnimationFrame(FIRST, 1), new AnimationFrame(SECOND, 2)], true), SECOND, [], true);
        animator.update(1.5);
        expect(material.sprite).toBe(SECOND);
        animator.play();
        animator.update(0.1);
        expect(material.sprite).toBe(FIRST);
    });

    it('says a frame changed only when it did', () => {
        const animation = new SpriteAnimation(new SpriteAnimationData(4, [new AnimationFrame(FIRST, 2), new AnimationFrame(SECOND, 4)]));
        expect(animation.update(1)).toBe(false);
        expect(animation.update(1.5)).toBe(true);
        expect(animation.frame.sprite).toBe(SECOND);
    });
});
