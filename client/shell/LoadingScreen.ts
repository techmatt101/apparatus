/** What the loading screen says (the game's script hands it over, as it does the overlays' words). */
export interface LoadingWords {
    readonly heading : string;
    /** While the page starts. */
    readonly starting : string;
    /** While the paint worker fills its store, with a bar of how far it has got. */
    readonly painting : string;
}

/**
 * The loading screen: a card like the title card, over everything (the game, its curtain and the title card
 * included), taking every tap meant for them. It is in the page's HTML (the game's index.html), so it's up
 * from the first moment, before any of the game's code has arrived. It stays up while the page starts (the game's
 * module, the paint worker, its fonts), with a bar going to and fro, until `started`; and whenever the paint worker
 * fills its store of pictures (the first time the game is played here, and when the graphics change), with a bar of
 * how far it has got. The HTML holds its card, with no words: they're put in here, from the script.
 */
export class LoadingScreen {
    readonly #element : HTMLElement;
    readonly #heading : HTMLElement;
    readonly #line : HTMLElement;
    readonly #bar : HTMLElement;
    readonly #barFill : HTMLElement;
    readonly #words : LoadingWords;
    #isStarting = true;
    /** How far the fill has got, as a whole percent; null with no fill under way. */
    #fill : number | null = null;

    /** Takes over the page's loading screen (`element`, its card already in it). */
    constructor(element : HTMLElement, words : LoadingWords) {
        this.#element = element;
        this.#words = words;
        this.#heading = part(element, 'h1');
        this.#line = part(element, '.line');
        this.#bar = part(element, '.loading-bar');
        this.#barFill = part(this.#bar, 'span');
        this.#heading.textContent = words.heading;
        this.#show();
    }

    /** Whether it's up. */
    get isShown() : boolean {
        return !this.#element.hidden;
    }

    /** The fill has got `done` of `total` of the way: shown until they're all done. */
    filling(done : number, total : number) {
        this.#fill = done >= total ? null : Math.floor((done / total) * 100);
        this.#show();
    }

    /** The page has started (the title card, the game or a card saying why it can't be played is up): it's up from now on only for a fill. */
    started() {
        this.#isStarting = false;
        this.#show();
    }

    #show() {
        const fill = this.#fill;
        if (fill === null && !this.#isStarting) {
            this.#element.hidden = true;
            return;
        }
        this.#line.textContent = fill === null ? this.#words.starting : this.#words.painting;
        this.#bar.classList.toggle('waiting', fill === null);
        if (fill === null) {
            this.#bar.removeAttribute('aria-valuenow');
            this.#barFill.style.width = '';
        } else {
            this.#bar.setAttribute('aria-valuenow', String(fill));
            this.#barFill.style.width = `${fill}%`;
        }
        this.#element.hidden = false;
    }
}

function part(element : HTMLElement, selector : string) : HTMLElement {
    const found = element.querySelector<HTMLElement>(selector);
    if (found === null) {
        throw new Error(`The loading screen has no ${selector}`);
    }
    return found;
}
