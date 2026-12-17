/**
 * How the sprite shader greys a picture drawn with some `grey` (0 its own colours, 1 all grey): its colours drained
 * to their luminance by `weights` (red, green, blue), multiplied by `shade`, lifted by `tint` (0 to 1 each of red,
 * green, blue) and mixed over it, with `backing` (0 to 1) the grey filled under a see-through picture to drain it.
 * A game gives its own to the executor (`GpuExecutor`).
 */
export interface GreyLook {
    readonly weights : readonly number[];
    readonly shade : number;
    readonly backing : number;
    readonly tint : readonly number[];
}

/** The numbers the shader reads its grey from (`floats` of them, the look uniform's size). */
export function greyUniform(grey : GreyLook, floats : number) : Float32Array {
    const look = new Float32Array(floats);
    look.set(grey.weights, 0);
    look[4] = grey.shade;
    look[5] = grey.backing;
    for (let k = 0; k < 3; k++) look[8 + k] = grey.tint[k];
    return look;
}
