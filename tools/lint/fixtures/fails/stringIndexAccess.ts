// fails: asc. Reading a field by a computed name (`this[state]`, `BUBU_STATES[name]`): flags in an array indexed by an enum.
class Status {
    isAsleep : bool = false;
}

export function computedName() : bool {
    const status = new Status();
    const name = 'isAsleep';
    return status[name];
}
