/** A size on the screen, in CSS pixels. */
export interface ScreenSize {
    width : number;
    height : number;
}

/** What the browser says about the window and the screen, in CSS pixels. */
export interface WindowShape {
    /** `window.innerWidth` and `innerHeight`. */
    inner : ScreenSize;
    /** `screen.width` and `height`: an iPhone gives them held upright, however it's turned. */
    screen : ScreenSize;
    /** Opened from an iPhone or iPad's home screen. */
    isIOSHomeScreenApp : boolean;
}

/**
 * The size of the screen the game fills. Opened from an iOS home screen, with the status bar drawn
 * over the page, `innerHeight` can come up short of the screen by the status bar's height, leaving
 * a strip of the page's background along the bottom: the window then fills the whole screen, so the
 * screen's own size is the one to draw at. Not when the window is narrower than the screen (an iPad's
 * Split View or Stage Manager), where the window really is smaller.
 */
export function screenSizeFor({ inner, screen, isIOSHomeScreenApp } : WindowShape) : ScreenSize {
    if (!isIOSHomeScreenApp) return inner;
    const isSideways = inner.width > inner.height;
    const long = Math.max(screen.width, screen.height), short = Math.min(screen.width, screen.height);
    const full = isSideways ? { width: long, height: short } : { width: short, height: long };
    if (inner.width !== full.width || inner.height >= full.height) return inner;
    return { width: inner.width, height: full.height };
}
