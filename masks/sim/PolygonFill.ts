/** What a filled pixel of a mask is set to. */
export const SEEN : i32 = 255;

const PIXEL_CENTRE : number = 0.5;
const FIRST_CROSSINGS : i32 = 64;
const FEWEST_POINTS : i32 = 3;

/**
 * Fills a polygon into a square mask of bytes, row by row: every pixel whose centre the polygon covers is set to `SEEN`,
 * the rest left as they are. Its crossings are kept between fills, so it allocates nothing once grown.
 */
export class PolygonFill {
    /** Where the row being filled crosses the polygon's edges: held at float precision, as the polygon's points are. */
    private crossings : Float32Array = new Float32Array(FIRST_CROSSINGS);

    /**
     * Fills the polygon (`floats` numbers of `points`, x then y for each point) into `mask`, `size` pixels a side, whose top
     * left is (`left`, `top`) in the world and each of whose pixels is `pixelSize` across. Pixels off the mask are left out;
     * a polygon of fewer than three points fills nothing.
     */
    fill(mask : Uint8Array, size : i32, points : Float32Array, floats : i32, left : number, top : number, pixelSize : number) : void {
        const pointCount = i32(floats / 2);
        if (pointCount < FEWEST_POINTS) return;

        let minY : number = Infinity, maxY : number = -Infinity;
        for (let i = 1; i < floats; i += 2) {
            const y : number = points[i];
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
        }
        const firstRow = firstPixel(Math.ceil((minY - top) / pixelSize - PIXEL_CENTRE), size);
        const lastRow = lastPixel(Math.floor((maxY - top) / pixelSize - PIXEL_CENTRE), size);
        if (this.crossings.length < pointCount) {
            this.crossings = new Float32Array(pointCount * 2);
        }

        for (let row = firstRow; row <= lastRow; row++) {
            const y = top + (f64(row) + PIXEL_CENTRE) * pixelSize;
            const count = this.findCrossings(points, floats, y);
            this.sortCrossings(count);
            const crossings = this.crossings;
            for (let i = 0; i + 1 < count; i += 2) {
                fillSpan(mask, row * size, size, crossings[i], crossings[i + 1], left, pixelSize);
            }
        }
    }

    private findCrossings(points : Float32Array, floats : i32, y : number) : i32 {
        const crossings = this.crossings;
        let count : i32 = 0;
        let previousX : number = points[floats - 2], previousY : number = points[floats - 1];
        for (let i = 0; i < floats; i += 2) {
            const x : number = points[i], pointY : number = points[i + 1];
            if ((pointY <= y) !== (previousY <= y)) {
                crossings[count++] = (previousX + (y - previousY) * (x - previousX) / (pointY - previousY)) as f32;
            }
            previousX = x;
            previousY = pointY;
        }
        return count;
    }

    private sortCrossings(count : i32) : void {
        const crossings = this.crossings;
        for (let i = 1; i < count; i++) {
            const value = crossings[i];
            let j = i - 1;
            while (j >= 0 && crossings[j] > value) {
                crossings[j + 1] = crossings[j];
                j--;
            }
            crossings[j + 1] = value;
        }
    }
}

function fillSpan(mask : Uint8Array, rowStart : i32, size : i32, startX : number, endX : number, left : number, pixelSize : number) : void {
    const firstColumn = firstPixel(Math.ceil((startX - left) / pixelSize - PIXEL_CENTRE), size);
    const lastColumn = lastPixel(Math.ceil((endX - left) / pixelSize - PIXEL_CENTRE) - 1, size);
    for (let column = firstColumn; column <= lastColumn; column++) {
        mask[rowStart + column] = SEEN;
    }
}

/** The first pixel of a run that starts at `pixel` (whole), on a mask `size` across: never before 0, and `size` if past it. */
function firstPixel(pixel : number, size : i32) : i32 {
    return i32(Math.min(Math.max(0, pixel), size));
}

/** The last pixel of a run that ends at `pixel` (whole), on a mask `size` across: never past its last, and -1 if before it. */
function lastPixel(pixel : number, size : i32) : i32 {
    return i32(Math.max(Math.min(size - 1, pixel), -1));
}
