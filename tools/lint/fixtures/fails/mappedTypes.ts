// fails: asc. `keyof`, `Pick`, mapped and conditional types: name the type.
class Status {
    isAsleep : bool = false;
}

type Flag = keyof Status;

export function flagName() : bool {
    const flag : Flag = 'isAsleep';
    return flag === 'isAsleep';
}
