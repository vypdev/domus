export function formatUtcOffset(seconds: number): string {
  const value = Math.abs(seconds);
  const parts = [Math.floor(value / 3600), Math.floor(value % 3600 / 60)];
  if (value % 60) parts.push(value % 60);
  return 'UTC' + (seconds < 0 ? '−' : '+') + parts.map(part => String(part).padStart(2, '0')).join(':');
}
