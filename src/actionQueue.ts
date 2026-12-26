const PAUSE_MS = 300;

// Runs one action at a time, so quick key presses can't overlap
export class ActionQueue {
    private last: Promise<unknown> = Promise.resolve();
    private timer?: NodeJS.Timeout;

    run<T>(action: () => Promise<T>): Promise<T> {
        const result = this.last.then(action);
        this.last = result.catch(() => {});
        return result;
    }

    // Waits for a pause, since agents often change several files at once
    runSoon(action: () => Promise<void>): void {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.run(action).catch((error) => console.error(error)), PAUSE_MS);
    }
}
