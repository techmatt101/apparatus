import { describe, expect, it } from 'vitest';
import { STICK_DEAD_ZONE, STICK_RADIUS, TouchController, stickVector } from './TouchController';
import { ScreenPoint } from './ScreenPoint';
import { TestInputTarget } from './testing/testInput';

describe('stickVector', () => {
    it('ignores tiny drags inside the dead zone', () => {
        expect(stickVector(2, 1, STICK_RADIUS, STICK_DEAD_ZONE, new ScreenPoint(9, 9))).toMatchObject({ x: 0, y: 0 });
    });

    it('reaches full strength at the edge of the stick and never beyond it', () => {
        const atEdge = stickVector(STICK_RADIUS, 0, STICK_RADIUS, STICK_DEAD_ZONE, new ScreenPoint(0, 0));
        expect(atEdge.x).toBeCloseTo(1);
        const pastEdge = stickVector(0, -STICK_RADIUS * 3, STICK_RADIUS, STICK_DEAD_ZONE, new ScreenPoint(0, 0));
        expect(pastEdge.y).toBeCloseTo(-1);
        expect(pastEdge.x).toBeCloseTo(0);
    });

    it('scales gently between the dead zone and the edge', () => {
        const half = stickVector(STICK_RADIUS / 2, 0, STICK_RADIUS, STICK_DEAD_ZONE, new ScreenPoint(0, 0));
        expect(half.x).toBeGreaterThan(0.3);
        expect(half.x).toBeLessThan(0.6);
    });
});

/** A screen 800 css pixels wide, taking touches as the canvas does. */
function touchScreen() {
    const listeners = new Map<string, (event : unknown) => void>();
    const element = {
        addEventListener: (type : string, handler : (event : unknown) => void) => listeners.set(type, handler),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 400 }),
    } as unknown as HTMLElement;
    const controller = new TouchController(element);
    controller.load(new TestInputTarget());
    const fire = (type : string, ...touches : Array<[number, number, number]>) => listeners.get(type)!({
        preventDefault: () => {},
        changedTouches: touches.map(([identifier, clientX, clientY]) => ({ identifier, clientX, clientY })),
    });
    return {
        controller,
        down: (...touches : Array<[number, number, number]>) => fire('touchstart', ...touches),
        up: (...touches : Array<[number, number, number]>) => fire('touchend', ...touches),
    };
}

describe('TouchController', () => {
    /** Takes touches within 50 css pixels of (700, 350), as round a button in the corner. */
    const nearCorner = (swings : Array<[number, number]>) => (x : number, y : number) => {
        if (Math.hypot(x - 700, y - 350) > 50) return false;
        swings.push([x, y]);
        return true;
    };

    it('hands a touch that is taken over, starting no stick', () => {
        const screen = touchScreen();
        const swings : Array<[number, number]> = [];
        screen.controller.takesTouch = nearCorner(swings);
        screen.down([1, 730, 330]);
        expect(swings).toEqual([[730, 330]]);
        expect(screen.controller.stick.active).toBe(false);
    });

    it('starts the stick wherever a touch nobody takes comes down', () => {
        const screen = touchScreen();
        const swings : Array<[number, number]> = [];
        screen.controller.takesTouch = nearCorner(swings);
        screen.down([1, 600, 300]);
        expect(swings).toEqual([]);
        expect(screen.controller.stick.active).toBe(true);
        expect(screen.controller.stick.origin).toMatchObject({ x: 600, y: 300 });
    });

    it('takes a second thumb while the stick is held, and keeps the stick', () => {
        const screen = touchScreen();
        const swings : Array<[number, number]> = [];
        screen.controller.takesTouch = nearCorner(swings);
        screen.down([1, 150, 300]);
        screen.down([2, 690, 360]);
        screen.down([3, 710, 340]);
        expect(swings).toHaveLength(2);
        screen.up([2, 690, 360]);
        expect(screen.controller.stick.active).toBe(true);
        expect(screen.controller.stick.origin).toMatchObject({ x: 150, y: 300 });
    });
});
