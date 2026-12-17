/**
 * The curtain's black layer on the page (`Curtain` says how dark): over the game's canvas and the debug view's, under
 * the page's own pieces (`#ui`: the HUD, menus and cards), never catching a tap. Shown only while it isn't clear.
 */
export class CurtainLayer {
    readonly #element : HTMLDivElement;
    #opacity = -1;

    /** Put just before `under` (the page's `#ui`). */
    constructor(under : HTMLElement) {
        const element = this.#element = document.createElement('div');
        element.className = 'game-curtain';
        under.before(element);
        this.show(1);
    }

    show(opacity : number) {
        if (opacity === this.#opacity) return;
        this.#opacity = opacity;
        this.#element.style.opacity = String(opacity);
        this.#element.style.visibility = opacity > 0 ? 'visible' : 'hidden';
    }

    remove() {
        this.#element.remove();
    }
}
