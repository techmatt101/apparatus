// fails: asc. An object literal for an interface (`world.actions.add({ priority, press })`): a class extending an abstract base.
interface Source {
    priority() : f64;
}

export function literalForInterface() : f64 {
    const source : Source = { priority: () : f64 => 1 };
    return source.priority();
}
