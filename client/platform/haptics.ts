import { StoredFlag } from './storedFlag';
/** Time between ticks on a device that can only tick, in milliseconds. */
export const TICK_GAP = 80;
/** The same buzz again within this many milliseconds is dropped, so a flurry of them doesn't run into one long one. */
export const REPEAT_GAP = 150;

/** How a game's kinds of buzz feel. */
export interface BuzzTable<B extends PropertyKey> {
    /** Where the device can vibrate: on and off times in milliseconds. */
    readonly patterns : Readonly<Record<B, readonly number[]>>;
    /** How many light ticks each becomes where all the device can do is tick (an iPhone). */
    readonly ticks : Readonly<Record<B, number>>;
    /** The buzz given as the switch comes on, to show it works. */
    readonly switchedOn : B;
}

/** What a device can do, for `Haptics` to drive. */
export interface HapticDevice {
    /** Vibrates in this pattern, where the device can. */
    vibrate? : (pattern : readonly number[]) => void;
    /** One light tick, where all it can do is tick (an iPhone). */
    tick? : () => void;
    /** Calls `run` after `ms` milliseconds. */
    later : (run : () => void, ms : number) => void;
    now : () => number;
    /** Whether the player has vibration switched on (on unless they've turned it off). */
    isOn : () => boolean;
    remember : (isOn : boolean) => void;
}

/** Turns a game's kind of buzz into the device's own vibration, minding the player's switch and not doubling up. */
export class Haptics<B extends PropertyKey> {
    readonly #device : HapticDevice;
    readonly #table : BuzzTable<B>;
    readonly #lastAt = new Map<B, number>();

    constructor(device : HapticDevice, table : BuzzTable<B>) {
        this.#device = device;
        this.#table = table;
    }

    /** Whether this device can vibrate at all: if not, there's no switch to show. */
    get canVibrate() {
        return this.#device.vibrate !== undefined || this.#device.tick !== undefined;
    }

    get isOn() {
        return this.#device.isOn();
    }

    buzz(kind : B) {
        const device = this.#device;
        if (!this.canVibrate || !device.isOn()) return;
        const now = device.now();
        const last = this.#lastAt.get(kind);
        if (last !== undefined && now - last < REPEAT_GAP) return;
        this.#lastAt.set(kind, now);
        try {
            if (device.vibrate !== undefined) {
                device.vibrate(this.#table.patterns[kind]);
            } else if (device.tick !== undefined) {
                const tick = device.tick;
                tick();
                for (let i = 1; i < this.#table.ticks[kind]; i++) device.later(tick, i * TICK_GAP);
            }
        } catch {
            // A device that won't buzz just doesn't.
        }
    }

    /** The on/off switch: flips it, remembers it, gives a buzz when it comes on, and says whether it's now on. */
    toggle() {
        const isOn = !this.#device.isOn();
        this.#device.remember(isOn);
        if (isOn) this.buzz(this.#table.switchedOn);
        return isOn;
    }
}

/**
 * The device this page is on. `storageKey` is where the player's switch is kept (in localStorage),
 * and `canOnlyTick` says whether, with no vibration, it's a device that ticks when a switch is flicked
 * (an iPhone).
 */
export function browserHapticDevice(storageKey : string, canOnlyTick : () => boolean) : HapticDevice {
    return {
        vibrate: typeof navigator.vibrate === 'function' ? (pattern) => navigator.vibrate([...pattern]) : undefined,
        tick: typeof navigator.vibrate !== 'function' && canOnlyTick() ? switchTick : undefined,
        later: (run, ms) => setTimeout(run, ms),
        now: () => performance.now(),
        isOn: () => {
            try {
                return localStorage.getItem(storageKey) !== StoredFlag.OFF;
            } catch {
                return true;
            }
        },
        remember: (isOn) => {
            try {
                if (isOn) {
                    localStorage.removeItem(storageKey);
                } else {
                    localStorage.setItem(storageKey, StoredFlag.OFF);
                }
            } catch {
                // Nowhere to remember it: it's back on next time.
            }
        },
    };
}

/**
 * An iPhone has no vibration for web pages, but since iOS 18 flicking a switch gives a light tick:
 * so flick a hidden one. Where that doesn't work, it does nothing.
 */
function switchTick() {
    const label = document.createElement('label');
    label.ariaHidden = 'true';
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    label.remove();
}
