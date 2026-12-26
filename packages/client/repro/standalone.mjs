// A file:// build for inspecting the art and playing local practice without a web server.
// Rapier is already embedded. Use the client's main-thread sim so no worker URL needs fetching.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const { output } = await build({
  root, configFile: false, mode: 'standalone', base: './',
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  worker: { format: 'es' },
  // fonts are the only asset files; inline them so the page stays a single file
  build: { write: false, target: 'es2022', assetsInlineLimit: () => true, rollupOptions: { input: resolve(root, 'src/main.ts'), output: { codeSplitting: false } } },
});
const entry = output.find((part) => part.type === 'chunk' && part.isEntry);
// what the page fetches on demand (the cockpit, src/vr/entry.ts) is in the script too, which then lists itself
if (!entry || [...entry.imports, ...entry.dynamicImports].some((name) => name !== entry.fileName)) throw new Error('Standalone build must fit in one script');
const js = entry.code;
const css = output.find((part) => part.fileName.endsWith('.css')).source;
const html = (await readFile(resolve(root, 'index.html'), 'utf8')).replace(
  '<script type="module" src="/src/main.ts"></script>',
  () => `<style>${css}</style><script type="module">${js.replaceAll('</script', '<\\/script')}</script>`,
);
await mkdir(resolve(root, 'dist'), { recursive: true });
await writeFile(resolve(root, 'dist/ProjectOrange.html'), html);
