import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MouseAndKeyboardController } from './MouseAndKeyboardController';
import { resolveKeyMappings } from './KeyMapper';
import { TestAction, TestInputTarget } from './testing/testInput';

type Handler = (event : Record<string, unknown>) => void;

function eventTarget() {
    const listeners = new Map<string, Array<{ handler : Handler; once : boolean }>>();
    return {
        addEventListener(type : string, handler : Handler, options? : { once? : boolean; signal? : AbortSignal }) {
            const listener = { handler, once: options?.once === true };
            const forType = listeners.get(type) ?? [];
            forType.push(listener);
            listeners.set(type, forType);
            options?.signal?.addEventListener('abort', () => {
                const current = listeners.get(type) ?? [];
                listeners.set(type, current.filter((candidate) => candidate !== listener));
            });
        },
        dispatch(type : string, event : Record<string, unknown> = {}) {
            const current = listeners.get(type) ?? [];
            const kept = [];
            for (let i = 0; i < current.length; i++) {
                if (!current[i].once) kept.push(current[i]);
            }
            listeners.set(type, kept);
            for (let i = 0; i < current.length; i++) {
                current[i].handler(event);
            }
        },
    };
}

let windowTarget : ReturnType<typeof eventTarget>;

beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    windowTarget = eventTarget();
    vi.stubGlobal('window', windowTarget);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function setUp(signal? : AbortSignal) {
    const canvas = eventTarget();
    const controller = new MouseAndKeyboardController(canvas as unknown as HTMLCanvasElement, signal);
    const state = new TestInputTarget();
    controller.load(state);
    controller.loadKeyBindings(resolveKeyMappings({ KeyW: 'UP', Mouse0: 'ACTION_1' }, TestAction));
    return { controller, state, canvas };
}

describe('MouseAndKeyboardController', () => {
    it('maps keyboard codes and canvas mouse buttons to actions', () => {
        const { state, canvas } = setUp();
        windowTarget.dispatch('keydown', { code: 'KeyW' });
        canvas.dispatch('mousedown', { button: 0, offsetX: 10, offsetY: 20 });
        expect(state.isHeld(TestAction.UP)).toBe(true);
        expect(state.isHeld(TestAction.ACTION_1)).toBe(true);
        windowTarget.dispatch('keyup', { code: 'KeyW' });
        windowTarget.dispatch('mouseup', { button: 0 });
        expect(state.isHeld(TestAction.UP)).toBe(false);
        expect(state.isHeld(TestAction.ACTION_1)).toBe(false);
    });

    it('follows the mouse, and aims where it was pressed', () => {
        const { controller, canvas } = setUp();
        canvas.dispatch('mousemove', { offsetX: 100, offsetY: 50 });
        expect(controller.pointerPos).toMatchObject({ x: 100, y: 50 });
        canvas.dispatch('mousedown', { button: 0, offsetX: 7, offsetY: 9 });
        expect(controller.pointerPos).toMatchObject({ x: 7, y: 9 });
    });

    it('ignores all input once its signal is aborted', () => {
        const lifetime = new AbortController();
        const { state } = setUp(lifetime.signal);
        lifetime.abort();
        windowTarget.dispatch('keydown', { code: 'KeyW' });
        expect(state.isHeld(TestAction.UP)).toBe(false);
    });

    it('stops the right-click menu on the canvas', () => {
        const { canvas } = setUp();
        const preventDefault = vi.fn();
        canvas.dispatch('contextmenu', { preventDefault });
        expect(preventDefault).toHaveBeenCalled();
    });
});
