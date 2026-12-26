export interface WindowSize {
  limit: number;
  length: number;
}

/** Counts what is spent in a stretch of time that starts with the first spend and starts over once it has passed. */
class FixedWindow {
  private start = 0;
  private spent = 0;

  constructor(
    private size: WindowSize,
    private now: () => number,
  ) {}

  waitBefore(amount: number): number | null {
    this.startOverOncePast();
    return this.spent + amount > this.size.limit ? this.start + this.size.length - this.now() : null;
  }

  count(amount: number): void {
    this.startOverOncePast();
    this.spent += amount;
  }

  private startOverOncePast(): void {
    if (this.now() - this.start < this.size.length) return;
    this.start = this.now();
    this.spent = 0;
  }
}

/** One window per key, such as a client. */
export class Budget {
  private windows = new Map<string, FixedWindow>();

  constructor(
    private size: WindowSize,
    private now: () => number,
  ) {}

  /** Counts the amount when it fits and returns null, or returns the milliseconds to wait and counts nothing. */
  spend(key: string, amount = 1): number | null {
    const window = this.windows.get(key) ?? new FixedWindow(this.size, this.now);
    this.windows.set(key, window);
    const wait = window.waitBefore(amount);
    if (wait === null) window.count(amount);
    return wait;
  }
}
