// fails: asc. An arrow function in a class field that uses `this` (`onTick = () => this.tick()`): a method, and a listener class to pass.
class Clock {
    ticks : i32 = 0;
    onTick : () => void = () : void => {
        this.ticks++;
    };
}

export function arrowField() : i32 {
    const clock = new Clock();
    clock.onTick();
    return clock.ticks;
}
