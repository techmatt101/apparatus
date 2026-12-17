// Run before anything of the page (Page.addScriptToEvaluateOnNewDocument), so the game draws the same frame on every
// load: Math.random seeded, the clock stepped by hand, requestAnimationFrame queued until stepped, and (once frozen)
// timers run off the stepped clock in order, and CSS moving nothing. Driven from the tool by `__frames.freeze()` and `__frames.step(n)`.
(() => {
    let seed = 0x9e3779b9;
    Math.random = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let now = 1000;
    performance.now = () => now;
    Date.now = () => 1700000000000 + now;
    const frames = [];
    let frameId = 0;
    window.requestAnimationFrame = (callback) => {
        frames.push([++frameId, callback]);
        return frameId;
    };
    window.cancelAnimationFrame = (id) => {
        const at = frames.findIndex((frame) => frame[0] === id);
        if (at >= 0) frames.splice(at, 1);
    };
    const realSetTimeout = window.setTimeout.bind(window), realClear = window.clearTimeout.bind(window);
    const timers = [];
    let timerId = 1e6, frozen = false;
    window.setTimeout = (callback, ms = 0, ...args) => {
        if (!frozen) return realSetTimeout(callback, ms, ...args);
        timers.push({ id: ++timerId, due: now + ms, run: () => callback(...args) });
        return timerId;
    };
    window.setInterval = (callback, ms = 0, ...args) => {
        if (!frozen) return realSetTimeout(() => {}, 0);
        timers.push({ id: ++timerId, due: now + ms, every: Math.max(ms, 1), run: () => callback(...args) });
        return timerId;
    };
    window.clearTimeout = window.clearInterval = (id) => {
        const at = timers.findIndex((timer) => timer.id === id);
        if (at >= 0) timers.splice(at, 1);
        else realClear(id);
    };
    const runTimers = () => {
        for (let guard = 0; guard < 1000; guard++) {
            timers.sort((a, b) => a.due - b.due || a.id - b.id);
            const timer = timers[0];
            if (timer === undefined || timer.due > now) return;
            if (timer.every !== undefined) timer.due += timer.every;
            else timers.shift();
            timer.run();
        }
    };
    // The page's own pieces (the HUD's gauges, its toasts) move by CSS on the real clock: each goes straight to where it ends,
    // so two runs show the same.
    document.addEventListener('DOMContentLoaded', () => {
        const still = document.createElement('style');
        still.textContent = '*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; animation-duration: 0s !important; animation-delay: 0s !important; }';
        document.head.append(still);
    });
    window.__frames = {
        freeze() {
            frozen = true;
        },
        /** Runs n frames at 60 a second. */
        step(n) {
            for (let i = 0; i < n; i++) {
                now += 1000 / 60;
                runTimers();
                const due = frames.splice(0);
                for (const [, callback] of due) callback(now);
            }
            return now;
        },
    };
})();
