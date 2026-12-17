/*
 * WebGPU's usage and stage flags, as the spec numbers them (`GPUTextureUsage`, `GPUBufferUsage`,
 * `GPUShaderStage`): the browser has them as globals, which TypeScript's DOM library doesn't
 * declare and node (the tests) doesn't have.
 */

export enum TextureUse {
    COPY_SRC = 0x01,
    COPY_DST = 0x02,
    TEXTURE_BINDING = 0x04,
    RENDER_ATTACHMENT = 0x10,
}

export enum BufferUse {
    COPY_DST = 0x08,
    VERTEX = 0x20,
    UNIFORM = 0x40,
    STORAGE = 0x80,
}

export enum ShaderStage {
    VERTEX = 0x1,
    FRAGMENT = 0x2,
}
