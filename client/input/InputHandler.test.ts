import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IInputController } from './IInputController';
import { InputHandler } from './InputHandler';
import type { InputTarget } from './InputTarget';
import { TestAction, TestInputTarget } from './testing/testInput';

afterEach(() => {
    vi.unstubAllGlobals();
});

function stubWindow() {
    const listeners = new Map<string, () => void>();
    vi.stubGlobal('window', {
        addEventListener: (type : string, listener : () => void, options? : { signal? : AbortSignal }) => {
            listeners.set(type, listener);
            options?.signal?.addEventListener('abort', () => listeners.delete(type));
        },
    });
    return listeners;
}

describe('InputHandler', () => {
    it('loads and updates every controller with the frame they fill', () => {
        stubWindow();
        const handler = new InputHandler(new TestInputTarget());
        const loadedWith : InputTarget[] = [];
        const updatedWith : number[] = [];
        const controller : IInputController = {
            load: (state) => loadedWith.push(state),
            loadKeyBindings: () => {},
            update: (dt) => updatedWith.push(dt),
        };
        handler.loadController(controller);
        handler.load();
        handler.update(0.5);
        expect(loadedWith).toEqual([handler.frame]);
        expect(updatedWith).toEqual([0.5]);
    });

    it('clears movement and aim before controllers write this frame', () => {
        stubWindow();
        const handler = new InputHandler(new TestInputTarget());
        const frame = handler.frame;
        frame.stickX = frame.stickY = 1;
        frame.aimX = frame.aimY = 5;
        handler.update(1);
        expect([frame.stickX, frame.stickY, frame.aimX, frame.aimY]).toEqual([0, 0, 0, 0]);
    });

    it('stops listening once its signal is aborted', () => {
        const listeners = stubWindow();
        const lifetime = new AbortController();
        new InputHandler(new TestInputTarget(), lifetime.signal);
        expect(listeners.has('blur')).toBe(true);
        lifetime.abort();
        expect(listeners.has('blur')).toBe(false);
    });

    it('releases every key when the window loses focus', () => {
        const listeners = stubWindow();
        const handler = new InputHandler(new TestInputTarget());
        handler.frame.hold(TestAction.UP, true);
        listeners.get('blur')!();
        expect(handler.frame.isHeld(TestAction.UP)).toBe(false);
    });
});
