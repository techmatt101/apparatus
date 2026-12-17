import type { IVector } from '../../contract/world/IVector';

/** The most canvas pixels to a css pixel unless told otherwise: what the game always drew at. */
const DEFAULT_MAX_PIXEL_RATIO = 2;

export class Canvas {
    element : HTMLCanvasElement;
    /** The screen's middle, in css pixels. */
    readonly center : IVector = { x: 0, y: 0 };
    width = 0;
    height = 0;
    pixelRatio = 1;
    /** The most canvas pixels to a css pixel (the Graphics setting's): the screen's own ratio is used up to this. */
    maxPixelRatio = DEFAULT_MAX_PIXEL_RATIO;

    /** The game's canvas, which the GPU draws on (`client/render/gpu/GpuDevice.ts` takes its `webgpu` context), sized to the window. */
    constructor(canvas : HTMLCanvasElement) {
        this.element = canvas;
        this.fitTo(window.innerWidth, window.innerHeight);
    }

    /** Sizes the canvas to cover this much of the screen from its top left corner, in css pixels. */
    fitTo(width : number, height : number) {
        this.pixelRatio = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
        this.width = width;
        this.height = height;
        this.element.width = Math.round(this.width * this.pixelRatio);
        this.element.height = Math.round(this.height * this.pixelRatio);
        this.element.style.width = `${this.width}px`;
        this.element.style.height = `${this.height}px`;
        this.center.x = this.width / 2;
        this.center.y = this.height / 2;
    }
}
