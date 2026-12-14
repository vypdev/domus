export type EntryMode = 'native' | 'standalone';

const ports = {
  native: Number(process.env.DOMUS_ENTRY_NATIVE_PORT ?? '56174'),
  standalone: Number(process.env.DOMUS_ENTRY_STANDALONE_PORT ?? '56175'),
} as const;

export const entryPort = (mode: EntryMode): number => ports[mode];
export const entryOrigin = (mode: EntryMode): string => `http://127.0.0.1:${entryPort(mode)}`;
