/** Each key or mouse button's code (`KeyW`, `Mouse0`), and the name of the action in a game's table it holds. */
export type KeyMappings<A extends string> = Partial<Record<string, A>>;
/** Each key or mouse button's code, and the number of the action it holds. */
export type KeyBindings = Map<string, number>;

/** The key mappings as numbers, each action's name looked up in the game's table of actions (its enum: `{ UP: 0, ... }`). */
export function resolveKeyMappings<A extends string>(mappings : KeyMappings<A>, actions : Readonly<Record<A, number>>) : KeyBindings {
    const bindings : KeyBindings = new Map();
    const codes = Object.keys(mappings);
    for (let i = 0; i < codes.length; i++) {
        const actionName = mappings[codes[i]];
        if (actionName !== undefined) {
            bindings.set(codes[i], actions[actionName]);
        }
    }
    console.info('Key Mappings Loaded');
    return bindings;
}
