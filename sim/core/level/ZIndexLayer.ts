export enum ZIndexLayer {
    /** Under everything else that lies on the floor: a rug, which the flat things set down on it (a basket, slippers) must never be hidden by. */
    UNDERFOOT = -1,
    BACKGROUND = 0,
    ENEMY = 9,
    FOREGROUND = 10,
    OVERLAY = 99999
}
