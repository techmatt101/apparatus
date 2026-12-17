import { describe, expect, it } from 'vitest';
import { pictureRequest } from './PictureRequest';
import { currentRequest, enterRequest, leaveRequest, withRequest } from './requestContext';

describe('the request being answered', () => {
    it('is none outside any request', () => {
        expect(currentRequest()).toBeNull();
    });

    it('is the innermost while requests nest, and the outer again once the inner ends', () => {
        const outer = pictureRequest('outer', [1]), inner = pictureRequest('inner', ['a']);
        const seen = withRequest(outer, () => {
            const before = currentRequest();
            const during = withRequest(inner, () => currentRequest());
            return [before, during, currentRequest()];
        });
        expect(seen).toEqual([outer, inner, outer]);
        expect(currentRequest()).toBeNull();
    });

    it('is put back when the call answering it throws', () => {
        const outer = pictureRequest('outer', []);
        withRequest(outer, () => {
            expect(() => withRequest(pictureRequest('throws', []), () => {
                throw new Error('painting failed');
            })).toThrow('painting failed');
            expect(currentRequest()).toBe(outer);
        });
        expect(currentRequest()).toBeNull();
    });

    it('is made as a request only when asked for, from the name and arguments entered', () => {
        const args = [3, 'b'];
        enterRequest('named', args);
        try {
            const request = currentRequest();
            expect(request).toEqual({ art: 'named', args });
            // Asked again, the same request.
            expect(currentRequest()).toBe(request);
        } finally {
            leaveRequest();
        }
        expect(currentRequest()).toBeNull();
    });
});
