/** Runs `run` with the last arguments once `ms` have passed without a call. */
export function debounce<A extends unknown[]>(
  ms: number,
  run: (...args: A) => void,
): (...args: A) => void {
  let timer: number | undefined;
  return (...args) => {
    clearTimeout(timer);
    timer = window.setTimeout(run, ms, ...args);
  };
}
