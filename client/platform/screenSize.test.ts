import { describe, expect, it } from 'vitest';
import { screenSizeFor } from './screenSize';

/** An iPhone 15's screen, as iOS reports it whichever way it's held. */
const IPHONE = { width: 393, height: 852 };

describe('screenSizeFor', () => {
    it("fills the screen when a home-screen app's window comes up short by the status bar", () => {
        expect(screenSizeFor({ inner: { width: 393, height: 793 }, screen: IPHONE, isIOSHomeScreenApp: true })).toEqual({ width: 393, height: 852 });
        expect(screenSizeFor({ inner: { width: 852, height: 373 }, screen: IPHONE, isIOSHomeScreenApp: true })).toEqual({ width: 852, height: 393 });
    });

    it('keeps the window as it is when it already fills the screen', () => {
        expect(screenSizeFor({ inner: { width: 393, height: 852 }, screen: IPHONE, isIOSHomeScreenApp: true })).toEqual({ width: 393, height: 852 });
    });

    it("keeps a window narrower than the screen (an iPad's Split View)", () => {
        const ipad = { width: 820, height: 1180 };
        expect(screenSizeFor({ inner: { width: 507, height: 1100 }, screen: ipad, isIOSHomeScreenApp: true })).toEqual({ width: 507, height: 1100 });
    });

    it("keeps the window in a browser, whose bars take the rest of the screen", () => {
        expect(screenSizeFor({ inner: { width: 393, height: 659 }, screen: IPHONE, isIOSHomeScreenApp: false })).toEqual({ width: 393, height: 659 });
    });
});
