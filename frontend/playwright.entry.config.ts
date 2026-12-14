import {defineConfig} from '@playwright/test';

const nativePort = Number(process.env.DOMUS_ENTRY_NATIVE_PORT ?? '56174');
const standalonePort = Number(process.env.DOMUS_ENTRY_STANDALONE_PORT ?? '56175');

export default defineConfig({
  testDir: 'tests/e2e', testMatch: ['entry.spec.ts','administration.spec.ts','tasks.spec.ts','workspace-navigation.spec.ts','shopping-annotations.spec.ts','shopping-workspace-navigation.spec.ts','shopping-free-units.spec.ts','sign-in-recovery.spec.ts','product-metadata.spec.ts','named-shopping-lists.spec.ts','automation-sequences.spec.ts'], forbidOnly: true, retries: 0, workers: 1,
  // The full source campaign exceeded 25 minutes on two shared CI runners.
  // Keep the individual deadlines and zero retries.
  globalTimeout: 1_800_000, outputDir: 'test-results/entry-artifacts',
  reporter: [['list'], ['json', {outputFile: 'test-results/entry-results.json'}]],
  // Playwright normally disables BFCache. Exercise the real production page lifecycle instead.
  use: {headless: true, launchOptions: {ignoreDefaultArgs: ['--disable-back-forward-cache']},
    screenshot: 'only-on-failure', trace: 'retain-on-failure'},
  webServer: (['native', 'standalone'] as const).map((mode) => ({
    command: `cd .. && mkdir -p frontend/test-results/entry-server-logs && exec uv run --frozen python tests/browser/entry_server.py --mode ${mode} --port ${mode === 'native' ? nativePort : standalonePort} 2>frontend/test-results/entry-server-logs/${mode}.log`,
    url: `http://127.0.0.1:${mode === 'native' ? nativePort : standalonePort}/__fixture__/ready`,
    // Docker-owned fixtures need a chance to retire their exact container before runner exit.
    gracefulShutdown: {signal: 'SIGTERM', timeout: 5_000},
    reuseExistingServer: false, timeout: 30_000,
  })),
});
