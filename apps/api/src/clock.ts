/** The API's time, injected so tests can move it on (link expiry, rate limits). */
export interface Clock {
  now(): Date;
}

/** The system clock. */
export const systemClock: Clock = { now: () => new Date() };
