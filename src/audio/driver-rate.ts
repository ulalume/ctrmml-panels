/** The rates at which the `mdsdrv` platform plays samples. */

/** Samples per second between two steps. */
const DRIVER_STEP = 17500 / 8;
export const DRIVER_STEPS = 8;

/** The step, from 1 to 8, that a rate is played at. */
export const driverStep = (rate: number): number =>
  Math.min(DRIVER_STEPS, Math.max(1, Math.floor(rate / DRIVER_STEP + 0.5)));

export const driverRate = (step: number): number =>
  Math.round(step * DRIVER_STEP);
