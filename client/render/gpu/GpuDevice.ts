/*
 * The GPU the frame is drawn with: an adapter, its device, and the canvas's `webgpu` context set to
 * the GPU's preferred format, opaque. A device can be lost (the GPU reset, the tab put away, a
 * driver's whim, `device.destroy()` from the console): this one gets a new device and tells whoever
 * listens, who builds everything again from what's kept on the CPU (every sprite's canvas is kept by
 * the sprite cache). Errors nobody caught are said loudly and counted.
 */

/** Told once a new device is ready after the last was lost. */
export type DeviceRebuilt = (gpu : GpuDevice) => void;

/** Why there's no GPU to draw with, for the console: the player is told only that the browser's too old. */
export enum NoGpu {
    /** No `navigator.gpu`: a browser without WebGPU, or a page that isn't secure (`http://` anywhere but `localhost`). */
    NO_API,
    /** WebGPU, but no adapter (blocked, or no GPU it will use). */
    NO_ADAPTER,
    /** An adapter that wouldn't give a device. */
    NO_DEVICE,
    /** The canvas wouldn't give a `webgpu` context. */
    NO_CONTEXT,
}

const NO_GPU_REASONS : readonly string[] = [
    'no navigator.gpu (no WebGPU in this browser, or the page is not secure)',
    'no adapter',
    'the adapter gave no device',
    'the canvas gave no webgpu context',
];

/** What `NoGpu` means, for the console. */
export function noGpuReason(why : NoGpu) : string {
    return NO_GPU_REASONS[why];
}

export class GpuDevice {
    readonly canvas : HTMLCanvasElement;
    readonly context : GPUCanvasContext;
    readonly format : GPUTextureFormat;
    #device : GPUDevice;
    /** False from a loss until the new device is ready. */
    #ready = true;
    #destroyed = false;
    /** Errors no error scope caught, all told. */
    uncapturedErrors = 0;
    /** How many times a lost device has been replaced. */
    rebuilds = 0;
    /** Told when a new device is ready after a loss. */
    onRebuilt : DeviceRebuilt | null = null;
    /** Told when a lost device can't be replaced: nothing more can be drawn. */
    onGone : ((why : NoGpu) => void) | null = null;

    private constructor(canvas : HTMLCanvasElement, context : GPUCanvasContext, device : GPUDevice) {
        this.canvas = canvas;
        this.context = context;
        this.format = navigator.gpu.getPreferredCanvasFormat();
        this.#device = device;
        this.#take(device);
    }

    /**
     * The GPU for this canvas, or why there's none to be had (no `navigator.gpu`, as on a page that
     * isn't secure, no adapter, no device): then the canvas is left untouched.
     */
    static async create(canvas : HTMLCanvasElement) : Promise<GpuDevice | NoGpu> {
        const device = await GpuDevice.#newDevice();
        // A number is why not (GPUDevice itself isn't there to test against where there's no WebGPU).
        if (typeof device === 'number') return device;
        const context = canvas.getContext('webgpu') as GPUCanvasContext | null;
        if (context === null) {
            device.destroy();
            return NoGpu.NO_CONTEXT;
        }
        return new GpuDevice(canvas, context, device);
    }

    static async #newDevice() : Promise<GPUDevice | NoGpu> {
        if (!('gpu' in navigator)) return NoGpu.NO_API;
        try {
            const adapter = await navigator.gpu.requestAdapter();
            if (adapter === null) return NoGpu.NO_ADAPTER;
            return await adapter.requestDevice();
        } catch (error) {
            console.warn('[gpu] no device to be had', error);
            return NoGpu.NO_DEVICE;
        }
    }

    get device() : GPUDevice {
        return this.#device;
    }

    /** Whether the device can be drawn with now: not while a lost one is being replaced, nor once destroyed. */
    get isReady() : boolean {
        return this.#ready && !this.#destroyed;
    }

    /** Sets up the canvas for a device, and listens for its errors and its loss. */
    #take(device : GPUDevice) {
        this.#device = device;
        this.context.configure({ device, format: this.format, alphaMode: 'opaque' });
        device.addEventListener('uncapturederror', (event) => {
            this.uncapturedErrors++;
            console.error(`[gpu] uncaptured error: ${(event as GPUUncapturedErrorEvent).error.message}`);
        });
        void device.lost.then((info) => this.#lost(device, info));
    }

    async #lost(device : GPUDevice, info : GPUDeviceLostInfo) {
        if (this.#destroyed || device !== this.#device) return;
        this.#ready = false;
        console.warn(`[gpu] device lost (${info.reason}): ${info.message}; making a new one`);
        const fresh = await GpuDevice.#newDevice();
        if (this.#destroyed) {
            if (typeof fresh !== 'number') fresh.destroy();
            return;
        }
        if (typeof fresh === 'number') {
            console.error(`[gpu] no device to be had after a loss (${noGpuReason(fresh)}): nothing more is drawn`);
            this.onGone?.(fresh);
            return;
        }
        this.#take(fresh);
        this.rebuilds++;
        this.#ready = true;
        this.onRebuilt?.(this);
    }

    /** Lets go of the GPU for good (this level's game is over): the canvas unconfigured, the device destroyed. */
    destroy() {
        if (this.#destroyed) return;
        this.#destroyed = true;
        this.context.unconfigure();
        this.#device.destroy();
    }
}
