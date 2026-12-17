import { describe, expect, it } from 'vitest';
import { Claim, Claim0, Taker, Taker0 } from './Claim';
import { takesPart } from '../testing/roles';

/** A taker that notes down that it was asked, then answers. */
class Noting extends Taker0 {
    private readonly asked : string[];
    private readonly name : string;
    private readonly takes : boolean;

    constructor(asked : string[], name : string, takes : boolean, priority : number = 0) {
        super(priority);
        this.asked = asked;
        this.name = name;
        this.takes = takes;
    }

    take() : boolean {
        this.asked.push(this.name);
        return this.takes;
    }
}

class Spot {
    x : number = 0;
    y : number = 0;
}

/** Notes down the spot it's handed, and takes it from x 2 on if asked to. */
class SpotTaker extends Taker<Spot> {
    private readonly heard : number[][];
    private readonly takesFarOnes : boolean;

    constructor(heard : number[][], takesFarOnes : boolean) {
        super();
        this.heard = heard;
        this.takesFarOnes = takesFarOnes;
    }

    take(spot : Spot) : boolean {
        this.heard.push([spot.x, spot.y]);
        return this.takesFarOnes && spot.x > 1;
    }
}

/** Says no, but joins another taker in ahead of everyone as it's asked. */
class Recruiter extends Taker0 {
    private readonly claim : Claim0;
    private readonly newcomer : Taker0;

    constructor(claim : Claim0, newcomer : Taker0) {
        super();
        this.claim = claim;
        this.newcomer = newcomer;
    }

    take() : boolean {
        this.claim.add(this.newcomer);
        return false;
    }
}

describe('Claim', () => {
    it('is not taken when nobody has joined', () => {
        expect(new Claim0().claim()).toBe(false);
    });

    it('is not taken when everyone says no, and asks them all', () => {
        const claim = new Claim0();
        const asked : string[] = [];
        claim.add(new Noting(asked, 'a', false));
        claim.add(new Noting(asked, 'b', false));
        expect(claim.claim()).toBe(false);
        expect(asked).toEqual(['a', 'b']);
    });

    it('stops at the first taker: nobody after it is asked', () => {
        const claim = new Claim0();
        const asked : string[] = [];
        claim.add(new Noting(asked, 'a', false));
        claim.add(new Noting(asked, 'b', true));
        claim.add(new Noting(asked, 'c', true));
        expect(claim.claim()).toBe(true);
        expect(asked).toEqual(['a', 'b']);
    });

    it('asks the lowest priority number first, then in joining order, with 0 when none is given', () => {
        const claim = new Claim0();
        const asked : string[] = [];
        claim.add(new Noting(asked, 'late', false, 2));
        claim.add(new Noting(asked, 'default one', false));
        claim.add(new Noting(asked, 'urgent', false, -1));
        claim.add(new Noting(asked, 'default two', false, 0));
        claim.add(new Noting(asked, 'soon', false, 1));
        claim.claim();
        expect(asked).toEqual(['urgent', 'default one', 'default two', 'soon', 'late']);
    });

    it('hands every taker what it is about', () => {
        const claim = new Claim<Spot>();
        const heard : number[][] = [];
        claim.add(new SpotTaker(heard, false));
        claim.add(new SpotTaker(heard, true));
        const spot = new Spot();
        spot.x = 2;
        spot.y = 3;
        expect(claim.claim(spot)).toBe(true);
        expect(heard).toEqual([[2, 3], [2, 3]]);
    });

    it('lets a taker leave again', () => {
        const claim = new Claim0();
        const taker = new Noting([], 'leaving', true);
        claim.add(taker);
        expect(claim.claim()).toBe(true);
        claim.remove(taker);
        expect(claim.claim()).toBe(false);
        claim.remove(taker);
        expect(claim.claim()).toBe(false);
    });

    it('takes out only the taker left, even one added twice', () => {
        const claim = new Claim0();
        const asked : string[] = [];
        const twice = new Noting(asked, 'twice', false);
        claim.add(twice);
        claim.add(twice);
        claim.remove(twice);
        claim.claim();
        expect(asked).toEqual(['twice']);
    });

    it('asks one that joins while it is being asked from the next time', () => {
        const claim = new Claim0();
        const asked : string[] = [];
        claim.add(new Recruiter(claim, new Noting(asked, 'newcomer', true, -1)));
        expect(claim.claim()).toBe(false);
        expect(asked).toEqual([]);
        expect(claim.claim()).toBe(true);
        expect(asked).toEqual(['newcomer']);
    });

    it('takes a closure wrapped as a Taker (test support), and lets it leave', () => {
        const claim = new Claim<Spot>();
        const taker = takesPart(claim, (spot : Spot) => spot.x > 1);
        const spot = new Spot();
        spot.x = 2;
        expect(claim.claim(spot)).toBe(true);
        claim.remove(taker);
        expect(claim.claim(spot)).toBe(false);
    });
});
