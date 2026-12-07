import {readFileSync, readdirSync} from 'node:fs';
import {defineConfig} from 'vite';

const packageRoot = new URL('../../', import.meta.resolve('@vypdev/ha-ui/tabs'));
const licenses = readdirSync(new URL('LICENSES/', packageRoot))
  .filter(name => name.endsWith('.txt'))
  .sort()
  .map(name => 'LICENSES/' + name);
const noticeFiles = ['LICENSE', 'NOTICE', ...licenses];
const notices = noticeFiles.map(path => readFileSync(new URL(path, packageRoot), 'utf8')).join('\n\n');
// Keep the npm notices in the distributed asset without adding files to the validated bundle layout.
const postBanner = '/*! @vypdev/ha-ui notices\n' + notices.replaceAll('*/', '* /') + '\n*/';

export default defineConfig({base: './', build: {outDir: '../backend/src/domus/ui', emptyOutDir: true,
  target: 'es2024', manifest: true, assetsInlineLimit: 0,
  modulePreload: {polyfill: false}, rolldownOptions: {output: {postBanner}}}});
