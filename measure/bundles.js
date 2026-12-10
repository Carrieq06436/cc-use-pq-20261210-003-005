import { rollup } from 'rollup';
import { brotliCompressSync } from 'node:zlib';
import { minify } from 'terser';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { basename, resolve } from 'node:path';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const ui = resolve(root, 'station');

function guideMinifyPlugin() {
  return {
    name: 'lean-guide',
    async renderChunk(code, chunk) {
      if (chunk.name !== 'guide-entry' && chunk.name !== 'guide') return null;
      const result = await minify(code, {
        module: true,
        ecma: 2022,
        compress: { ecma: 2022, passes: 2 },
        mangle: { toplevel: false },
        format: { ecma: 2022, comments: false },
      });
      if (result.error) throw result.error;
      return { code: result.code, map: null };
    },
  };
}

function describeAssets(output) {
  return output.filter(entry => entry.type === 'chunk').map(entry => ({
    entry: entry.isEntry,
    path: '/' + entry.fileName,
    bytes: Buffer.byteLength(entry.code),
    brotliBytes: brotliCompressSync(entry.code).length,
    imports: entry.imports,
    dynamicImports: entry.dynamicImports,
    modules: Object.keys(entry.modules).map(name => basename(name)).sort(),
  }));
}

async function bundle(input, directory, inlineDynamicImports) {
  const bundle = await rollup({ input, plugins: [guideMinifyPlugin()] });
  try {
    const { output } = await bundle.write({
      dir: directory, format: 'es', inlineDynamicImports,
      entryFileNames: 'chunks/[name]-[hash].js', chunkFileNames: 'chunks/[name]-[hash].js',
    });
    return describeAssets(output);
  } finally {
    await bundle.close();
  }
}

export async function build(mode, directory) {
  if (!['split', 'single'].includes(mode)) throw new RangeError('未知构建方式');
  await mkdir(directory, { recursive: true });
  const assets = [];

  const spaAssets = await bundle(resolve(ui, 'entrance.js'), directory, mode === 'single');
  const main = spaAssets.find(asset => asset.entry);
  const html = await readFile(resolve(ui, 'index.html'), 'utf8');
  await writeFile(resolve(directory, 'index.html'), html.replace('__ENTRY__', main.path));
  assets.push(...spaAssets);

  const guideAssets = await bundle(resolve(ui, 'guide-entry.js'), directory, false);
  const guideMain = guideAssets.find(asset => asset.entry);
  const guideHtml = await readFile(resolve(ui, 'guide.html'), 'utf8');
  await writeFile(resolve(directory, 'guide.html'),
    guideHtml.replace('__GUIDE_ENTRY__', guideMain.path));
  assets.push(...guideAssets);

  await copyFile(resolve(ui, 'station.css'), resolve(directory, 'station.css'));
  await writeFile(resolve(directory, 'manifest.json'), JSON.stringify({ mode, assets }, null, 2));
  return { mode, assets };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const directory = resolve(process.argv[2] ?? 'build');
  console.log(JSON.stringify(await build('split', resolve(directory, 'split')), null, 2));
  console.log(JSON.stringify(await build('single', resolve(directory, 'single')), null, 2));
}
