// fails: asc. A string enum (the repo has 91).
export enum Sound {
    POP = 'pop',
    CHIME = 'chime',
}

export function soundName() : string {
    return Sound.POP;
}
