import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveKeyMappings } from './KeyMapper';
import { TestAction } from './testing/testInput';

beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
});

describe('resolveKeyMappings', () => {
    it('maps input codes to input actions', () => {
        const bindings = resolveKeyMappings({ KeyW: 'UP', Mouse0: 'ACTION_1', KeyE: 'INTERACT' }, TestAction);
        expect(bindings.get('KeyW')).toBe(TestAction.UP);
        expect(bindings.get('Mouse0')).toBe(TestAction.ACTION_1);
        expect(bindings.get('KeyE')).toBe(TestAction.INTERACT);
        expect(bindings.get('KeyQ')).toBeUndefined();
    });
});
