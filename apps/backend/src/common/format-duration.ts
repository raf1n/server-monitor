const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Formats a duration for people, e.g. "6 minutes" or "2 hours 5 minutes". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return plural(minutes, 'minute');

  const hours = Math.floor(minutes / 60);
  const [major, minor] =
    hours < 24
      ? [plural(hours, 'hour'), minutes % 60 ? plural(minutes % 60, 'minute') : '']
      : [
          plural(Math.floor(hours / 24), 'day'),
          hours % 24 ? plural(hours % 24, 'hour') : '',
        ];
  return minor ? `${major} ${minor}` : major;
}
