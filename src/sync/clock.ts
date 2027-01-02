/**
 * A hybrid logical clock. Stamps are strings that sort in causal order:
 * wall time, then a counter for stamps within one millisecond, then the
 * device id so two devices never produce equal stamps.
 */
export class Clock {
  private wall = 0;
  private counter = 0;

  constructor(
    readonly device: string,
    private now: () => number = Date.now,
  ) {}

  tick(): string {
    const wall = this.now();
    if (wall > this.wall) {
      this.wall = wall;
      this.counter = 0;
    } else if (this.counter < MAX_COUNTER) {
      this.counter += 1;
    } else {
      this.wall += 1;
      this.counter = 0;
    }
    return stamp(this.wall, this.counter, this.device);
  }

  /** Moves past a stamp seen from elsewhere, so the next local stamp is later than it. */
  observe(seen: string): void {
    const { wall, counter } = parseStamp(seen);
    if (wall > this.wall || (wall === this.wall && counter > this.counter)) {
      this.wall = wall;
      this.counter = counter;
    }
  }
}

const WALL_WIDTH = 11;
const COUNTER_WIDTH = 5;
const MAX_COUNTER = 36 ** COUNTER_WIDTH - 1;

/** How far ahead of the server a clock may run. */
export const MOST_AHEAD_MS = 24 * 60 * 60 * 1000;

function stamp(wall: number, counter: number, device: string): string {
  return `${wall.toString(36).padStart(WALL_WIDTH, "0")}-${counter.toString(36).padStart(COUNTER_WIDTH, "0")}-${device}`;
}

function parseStamp(value: string): { wall: number; counter: number } {
  return {
    wall: parseInt(value.slice(0, WALL_WIDTH), 36),
    counter: parseInt(value.slice(WALL_WIDTH + 1, WALL_WIDTH + 1 + COUNTER_WIDTH), 36),
  };
}

const STAMPED = new RegExp(`^[0-9a-z]{${WALL_WIDTH}}-[0-9a-z]{${COUNTER_WIDTH}}-`);

/** Whether a clock starts with a stamp; after it comes a device id, which a migration may have added to. */
export function isStamped(clock: string): boolean {
  return STAMPED.test(clock);
}

export function timeOf(clock: string): number {
  return parseStamp(clock).wall;
}

const EMPTYING = "~";

/** Sorts after `clock` and before every later stamp, and is the same on every replica that empties the field. */
export function emptiedAfter(clock: string): string {
  return `${clock}${EMPTYING}`;
}

export function isOfEmptying(clock: string): boolean {
  return clock.endsWith(EMPTYING);
}

/** Sorts after `clock` and before every later stamp. */
export function rightAfter(clock: string): string {
  return `${clock}+`;
}

export function newDeviceId(): string {
  return Math.random().toString(36).slice(2, 10);
}
