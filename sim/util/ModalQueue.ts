import { Signal0 } from './Signal';

/** Closes the dialog it was given to (see Modal.show): the next one waiting goes up. Closing twice is closing once. */
export class ModalCloser {
    private readonly queue : ModalQueue;
    private isClosed : boolean = false;

    constructor(queue : ModalQueue) {
        this.queue = queue;
    }

    close() : void {
        // Closing twice (a double tap on the button) mustn't skip whoever is next.
        if (this.isClosed) return;
        this.isClosed = true;
        this.queue.next();
    }
}

/** A dialog that stops the game, as an object: `show` puts it up, and it calls `closer.close()` once it's dismissed (never, for one that ends the game). */
export class Modal {
    show(closer : ModalCloser) : void {}
}

/**
 * The dialogs that stop the game (a friend's chat, a tutorial card, an outfit to try on, the ending),
 * one at a time: one asked for while another is up waits its turn, in the order they were asked for.
 * The game stays stopped from the first going up until the last has closed, and nothing a dialog was
 * waiting to do when it closes is ever skipped.
 */
export class ModalQueue {
    /** The first dialog has stopped the game, or the last one has closed. */
    readonly changed : Signal0 = new Signal0();
    private waiting : Modal[] = [];
    private isOpenValue : boolean = false;
    private isHeldValue : boolean = false;

    /** Whether a dialog is up (with maybe more waiting behind it). */
    get isOpen() : boolean {
        return this.isOpenValue;
    }

    /** Whether dialogs are being held back for now (see `hold`). */
    get isHeld() : boolean {
        return this.isHeldValue;
    }

    /** Shows a dialog: straight away if nothing else is up, otherwise once everything ahead of it has closed (and once `release`d, if held). */
    openModal(modal : Modal) : void {
        this.waiting.push(modal);
        this.showWaiting();
    }

    /**
     * Holds every dialog asked for from now on back, without stopping the game, until `release`:
     * for a cutscene nothing may pause (the opening at her desk). They wait in order, and go up
     * one at a time as ever once it's over.
     */
    hold() : void {
        this.isHeldValue = true;
    }

    /** Lets the dialogs held back go up, in the order they were asked for. */
    release() : void {
        if (!this.isHeldValue) return;
        this.isHeldValue = false;
        this.showWaiting();
    }

    private showWaiting() : void {
        if (this.isOpenValue || this.isHeldValue || this.waiting.length === 0) return;
        this.isOpenValue = true;
        this.changed.emit();
        this.next();
    }

    /** Puts up the next dialog waiting, or lets the game carry on if there's none (or they're held). Only a ModalCloser calls it. */
    next() : void {
        // Held meanwhile: the game carries on, and the rest wait for `release`.
        if (this.isHeldValue || this.waiting.length === 0) {
            this.isOpenValue = false;
            this.changed.emit();
            return;
        }
        const modal = this.waiting[0];
        this.waiting.splice(0, 1);
        modal.show(new ModalCloser(this));
    }
}
