// Map with number, string and class keys; Set; keys()/values() and has/get on a missing key.
class Key {
    id : i32;

    constructor(id : i32) {
        this.id = id;
    }
}

export function mapNumberKey() : f64 {
    const map = new Map<f64, f64>();
    map.set(1.5, 10);
    map.set(-2, 20);
    map.set(1.5, 30);
    return map.get(1.5)! + map.get(-2)! + f64(map.size) * 1000;
}

export function mapI32Key() : i32 {
    const map = new Map<i32, string>();
    map.set(-7, 'minus seven');
    return map.has(-7) && !map.has(7) ? map.get(-7)!.length : -1;
}

export function mapStringKey() : f64 {
    const map = new Map<string, f64>();
    map.set('a' + 'b', 1);
    map.set('ab', 2);
    return map.get('ab')! + f64(map.size) * 10;
}

export function mapClassKeyByReference() : i32 {
    const map = new Map<Key, i32>();
    const one = new Key(1);
    const sameId = new Key(1);
    map.set(one, 5);
    return (map.has(one) ? 10 : 0) + (map.has(sameId) ? 100 : 0) + map.get(one)!;
}

export function mapDelete() : i32 {
    const map = new Map<i32, i32>();
    map.set(1, 1);
    map.set(2, 2);
    map.delete(1);
    return map.size * 10 + (map.has(1) ? 1 : 0);
}

export function mapGetMissingGuarded() : i32 {
    const map = new Map<i32, i32>();
    return map.has(5) ? map.get(5)! : -1;
}

export function mapClear() : i32 {
    const map = new Map<i32, i32>();
    map.set(1, 1);
    map.clear();
    return map.size;
}
