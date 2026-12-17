/**
 * How a command's pixels land on what's under them. Every one is a blend state on the GPU, none needs
 * the frame read back: `NORMAL` (Canvas `source-over`), `ADD` (Canvas `lighter`), `MULTIPLY`, `SCREEN`.
 */
export enum Blend { NORMAL, ADD, MULTIPLY, SCREEN }
