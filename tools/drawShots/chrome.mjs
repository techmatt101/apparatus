// The installed Chrome, headless, driven over the DevTools protocol with Node's own WebSocket: no packages.
//
//   const chrome = await Chrome.launch();            // --headless=new (WebGPU and all) on a port of its own
//   const page = await chrome.page();                 // a tab, with its console and exceptions collected
//   await page.open(url, { harness });                // navigate, the harness script run first in every document
//   const value = await page.eval('1 + 1');           // an expression, awaited, by value
//   const png = await page.screenshot();               // a PNG, as a Buffer
//   chrome.close();
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Chrome {
    /** Starts headless Chrome on `port` (a profile of its own, thrown away at close), or attaches to one already listening there. */
    static async launch({ port = 9333, attach = false, width = 1280, height = 720 } = {}) {
        let child = null, profile = null;
        if (!attach) {
            profile = mkdtempSync(join(tmpdir(), 'draw-shots-'));
            child = spawn(CHROME, [
                '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
                `--window-size=${width},${height}`, '--hide-scrollbars', '--mute-audio', 'about:blank',
            ], { stdio: 'ignore' });
        }
        for (let tries = 0; tries < 100; tries++) {
            try {
                const response = await fetch(`http://127.0.0.1:${port}/json/version`);
                if (response.ok) return new Chrome(port, child, profile, width, height);
            } catch {
                // Not up yet.
            }
            await sleep(100);
        }
        child?.kill();
        throw new Error(`No Chrome answering on port ${port}`);
    }

    constructor(port, child, profile, width, height) {
        this.port = port;
        this.child = child;
        this.profile = profile;
        this.width = width;
        this.height = height;
    }

    /**
     * A new tab, `width` by `height` CSS pixels at one device pixel each; with `sized: false`, the browser's own screen as
     * it is (a phone's, attached).
     */
    async page({ sized = true } = {}) {
        const response = await fetch(`http://127.0.0.1:${this.port}/json/new?about:blank`, { method: 'PUT' });
        const target = await response.json();
        const page = new Page(target, this.port);
        await page.connect();
        if (sized) await page.send('Emulation.setDeviceMetricsOverride', { width: this.width, height: this.height, deviceScaleFactor: 1, mobile: false });
        return page;
    }

    close() {
        if (this.child !== null) {
            this.child.kill();
            this.child = null;
        }
        if (this.profile !== null) {
            try {
                rmSync(this.profile, { recursive: true, force: true });
            } catch {
                // Chrome may still hold it for a moment: it's in the system's temporary folder.
            }
        }
    }
}

export class Page {
    constructor(target, port) {
        this.target = target;
        this.port = port;
        this.nextId = 0;
        this.waiting = new Map();
        /** Every console error, warning, exception and log error, as lines. */
        this.errors = [];
        this.warnings = [];
        this.logs = [];
    }

    async connect() {
        this.socket = new WebSocket(this.target.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
            this.socket.addEventListener('open', resolve);
            this.socket.addEventListener('error', reject);
        });
        this.socket.addEventListener('message', (event) => this.#message(JSON.parse(event.data)));
        await this.send('Runtime.enable');
        await this.send('Log.enable');
        await this.send('Page.enable');
    }

    #message(message) {
        if (message.id !== undefined && this.waiting.has(message.id)) {
            const { resolve, reject } = this.waiting.get(message.id);
            this.waiting.delete(message.id);
            if (message.error !== undefined) reject(new Error(`${message.error.message} ${message.error.data ?? ''}`));
            else resolve(message.result);
            return;
        }
        if (message.method === 'Runtime.consoleAPICalled') {
            const text = message.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ');
            if (message.params.type === 'error' || message.params.type === 'assert') this.errors.push(`console.error: ${text}`);
            else if (message.params.type === 'warning') this.warnings.push(text);
            else this.logs.push(text);
        } else if (message.method === 'Runtime.exceptionThrown') {
            const details = message.params.exceptionDetails;
            this.errors.push(`exception: ${details.exception?.description ?? details.text}`);
        } else if (message.method === 'Log.entryAdded') {
            const entry = message.params.entry;
            // WebGPU's validation messages come through here too.
            // A page with no icon of its own asks for /favicon.ico: not the page's fault.
            if (entry.level === 'error' && !(entry.url ?? '').endsWith('/favicon.ico')) this.errors.push(`log: ${entry.text} ${entry.url ?? ''}`);
            else if (entry.level === 'warning') this.warnings.push(entry.text);
        }
    }

    send(method, params = {}) {
        const id = ++this.nextId;
        return new Promise((resolve, reject) => {
            this.waiting.set(id, { resolve, reject });
            this.socket.send(JSON.stringify({ id, method, params }));
        });
    }

    /** Goes to `url`, with `harness` (a script) run before anything of the page in every document; resolves once it has loaded. */
    async open(url, { harness = null } = {}) {
        if (harness !== null) await this.send('Page.addScriptToEvaluateOnNewDocument', { source: harness });
        const loaded = new Promise((resolve) => {
            const listener = (event) => {
                if (JSON.parse(event.data).method === 'Page.loadEventFired') {
                    this.socket.removeEventListener('message', listener);
                    resolve();
                }
            };
            this.socket.addEventListener('message', listener);
        });
        await this.send('Page.navigate', { url });
        await loaded;
    }

    /** An expression's value (promises awaited), or a thrown Error with the page's message. */
    async eval(expression) {
        const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 120000 });
        if (result.exceptionDetails !== undefined) {
            throw new Error(`In the page: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
        }
        return result.result.value;
    }

    /** Waits until an expression is true in the page. */
    async until(expression, timeoutMs = 60000) {
        const started = Date.now();
        while (Date.now() - started < timeoutMs) {
            if (await this.eval(`Boolean(${expression})`)) return;
            await sleep(100);
        }
        throw new Error(`Gave up waiting for ${expression}`);
    }

    async screenshot() {
        const { data } = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
        return Buffer.from(data, 'base64');
    }

    close() {
        this.socket.close();
    }

    /** Closes the tab itself, as well as the connection to it (for a browser that was attached to, and stays open). */
    async closeTab() {
        this.close();
        try {
            await fetch(`http://127.0.0.1:${this.port}/json/close/${this.target.id}`);
        } catch {
            // The browser has gone already.
        }
    }
}
