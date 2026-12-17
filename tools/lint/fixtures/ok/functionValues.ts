// Non-capturing arrow functions as values: stored in a field, passed as a parameter, kept in a
// module-level table, called later.
type Scorer = (value : f64) => f64;

class Rule {
    score : Scorer;

    constructor(score : Scorer) {
        this.score = score;
    }
}

function applyTwice(f : (value : f64) => f64, x : f64) : f64 {
    return f(f(x));
}

function triple(value : f64) : f64 {
    return value * 3;
}

const RULES : Rule[] = [new Rule((v : f64) : f64 => v + 1), new Rule(triple)];

export function arrowInField() : f64 {
    const rule = new Rule((v : f64) : f64 => v * v);
    const score = rule.score;
    return score(4);
}

export function functionParameter() : f64 {
    return applyTwice((v : f64) : f64 => v + 10, 1) + applyTwice(triple, 1);
}

export function functionTable() : f64 {
    let sum : f64 = 0;
    for (let i = 0; i < RULES.length; i++) sum += RULES[i].score(2);
    return sum;
}
