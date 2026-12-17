import { describe, expect, it } from 'vitest';
import { createRandom } from '../../contract/math/random';
import { base64ToBytes, bytesToBase64 } from './base64';

/** The bytes as the browser's btoa sees them: each one a character. */
function browserBase64(bytes : Uint8Array) : string {
    let text = '';
    for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
    return btoa(text);
}

/** What the browser's atob makes of the text, as bytes, or null where it throws. */
function browserBytes(text : string) : number[] | null {
    let raw : string;
    try {
        raw = atob(text);
    } catch {
        return null;
    }
    return Array.from(raw, (char) => char.charCodeAt(0));
}

const random = createRandom(20261127);
const randomBytes = (length : number) => Uint8Array.from({ length }, () => Math.floor(random.next() * 256));

describe('base64', () => {
    it('writes every length of random bytes, and the edges, as btoa does', () => {
        const cases = [new Uint8Array(0), new Uint8Array(1), Uint8Array.of(255), Uint8Array.of(255, 255), Uint8Array.of(255, 255, 255),
            Uint8Array.of(0, 0, 0, 0), Uint8Array.from({ length: 256 }, (_, i) => i), new Uint8Array(1024).fill(255)];
        for (let length = 0; length < 300; length++) cases.push(randomBytes(length));
        // A chunk's worth of colour, as a save keeps it.
        for (let n = 0; n < 50; n++) cases.push(randomBytes(1024));
        for (const bytes of cases) {
            const text = bytesToBase64(bytes);
            expect(text).toBe(browserBase64(bytes));
            expect([...base64ToBytes(text)!]).toEqual([...bytes]);
        }
    });

    it('reads any text as atob does, and refuses what it refuses', () => {
        const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        const odd = ['=', '=', ' ', '\n', '\t', '\r', '\f', '-', '_', '.', 'é', ' '];
        const edges = ['', '=', '==', '===', '====', 'A', 'AA', 'AAA', 'AAAA', 'AA==', 'AA=', 'AAA=', 'A===', 'AA=A', 'A=AA', '=AAA',
            ' AA AA ', 'AB\nCD', 'QUJD', 'QUJDRA', 'QUJDRA==', 'QUJDRA=', 'QUJDRA===', '////', '+/+/', 'AAAA====', 'AAAAA', 'Zm9v YmFy'];
        const texts = [...edges];
        for (let n = 0; n < 5000; n++) {
            const length = Math.floor(random.next() * 14);
            let text = '';
            for (let i = 0; i < length; i++) {
                text += random.next() < 0.8 ? letters[Math.floor(random.next() * letters.length)] : odd[Math.floor(random.next() * odd.length)];
            }
            texts.push(text);
        }
        for (const text of texts) {
            const ours = base64ToBytes(text);
            expect(ours === null ? null : [...ours], JSON.stringify(text)).toEqual(browserBytes(text));
        }
    });
});
