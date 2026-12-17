// PNG read and written with Node's zlib alone: enough for Chrome's screenshots (8 bits a channel, RGB or RGBA, not
// interlaced) and for writing RGBA pictures back out.
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 2: 3, 6: 4 };

/** A PNG as { width, height, data }: RGBA, a byte a channel, row after row. */
export function readPng(file) {
    if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('Not a PNG');
    let at = 8, width = 0, height = 0, colourType = 0;
    const compressed = [];
    while (at < file.length) {
        const length = file.readUInt32BE(at);
        const type = file.toString('latin1', at + 4, at + 8);
        const body = file.subarray(at + 8, at + 8 + length);
        if (type === 'IHDR') {
            width = body.readUInt32BE(0);
            height = body.readUInt32BE(4);
            const depth = body[8];
            colourType = body[9];
            if (depth !== 8 || CHANNELS[colourType] === undefined || body[12] !== 0) throw new Error(`A PNG this reader doesn't read (depth ${depth}, colour type ${colourType}, interlace ${body[12]})`);
        } else if (type === 'IDAT') {
            compressed.push(body);
        } else if (type === 'IEND') {
            break;
        }
        at += 12 + length;
    }
    const channels = CHANNELS[colourType];
    const raw = inflateSync(Buffer.concat(compressed));
    const stride = width * channels;
    const rows = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
        const out = rows.subarray(y * stride, (y + 1) * stride);
        const above = y > 0 ? rows.subarray((y - 1) * stride, y * stride) : null;
        for (let x = 0; x < stride; x++) {
            const left = x >= channels ? out[x - channels] : 0;
            const up = above !== null ? above[x] : 0;
            const upLeft = above !== null && x >= channels ? above[x - channels] : 0;
            let value = line[x];
            switch (filter) {
                case 1: value += left; break;
                case 2: value += up; break;
                case 3: value += (left + up) >> 1; break;
                case 4: {
                    const guess = left + up - upLeft;
                    const pa = Math.abs(guess - left), pb = Math.abs(guess - up), pc = Math.abs(guess - upLeft);
                    value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
                    break;
                }
                default: break;
            }
            out[x] = value & 255;
        }
    }
    const data = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        data[i * 4] = rows[i * channels];
        data[i * 4 + 1] = rows[i * channels + 1];
        data[i * 4 + 2] = rows[i * channels + 2];
        data[i * 4 + 3] = channels === 4 ? rows[i * channels + 3] : 255;
    }
    return { width, height, data };
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(bytes) {
    let c = 0xffffffff;
    for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, body) {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'latin1');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, tail]);
}

/** { width, height, data } (RGBA) as a PNG file. */
export function writePng({ width, height, data }) {
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    header[9] = 6;
    const raw = Buffer.alloc((width * 4 + 1) * height);
    for (let y = 0; y < height; y++) data.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
    return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
