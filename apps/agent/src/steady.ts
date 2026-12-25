/**
 * Wraps a system read so it can never hold up a report. A read that is slow or fails
 * gives the last good value, and a stuck read is not started a second time.
 */
export function steady<T>(
  name: string,
  read: () => Promise<T>,
  initial: T,
  timeoutMs = 5000,
): () => Promise<T> {
  let last = initial;
  let pending: Promise<void> | null = null;

  return async () => {
    pending ??= read()
      .then((value) => {
        last = value;
      })
      .catch((err: Error) => console.warn(`[${name}] read failed: ${err.message}`))
      .finally(() => {
        pending = null;
      });

    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        console.warn(`[${name}] no answer after ${timeoutMs}ms, using the last known value`);
        resolve();
      }, timeoutMs);
    });
    await Promise.race([pending, timeout]);
    clearTimeout(timer);
    return last;
  };
}
