import fs from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const plugin = path.resolve(import.meta.dirname, '..');
const root = path.dirname(plugin);
const shared = path.join(root, 'shared', 'ui');
const stylesDir = path.join(shared, 'styles');
const web = path.join(root, 'studio', 'web');

const STYLE_ORDER = [
  'tokens',
  'base',
  'layout',
  'chat',
  'panels',
  'workbench',
  'modals',
  'overlays',
  'reading',
  'mobile',
];

const svgBase64Plugin = {
  name: 'svg-base64',
  setup(build) {
    build.onLoad({ filter: /\.svg$/ }, async (args) => {
      const b64 = fs.readFileSync(args.path).toString('base64');
      return { contents: `export default "data:image/svg+xml;base64,${b64}";`, loader: 'js' };
    });
  },
};

const rawCss = STYLE_ORDER
  .map((name) => fs.readFileSync(path.join(stylesDir, `${name}.css`), 'utf8'))
  .join('\n');
const css = (await esbuild.transform(rawCss, { loader: 'css', minify: true, charset: 'utf8' })).code;

for (const name of ['plugin', 'desktop']) {
  const entry = name === 'plugin' ? path.join(plugin, 'ui', 'app.js') : path.join(shared, 'desktop.js');
  const build = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: 'esm',
    minify: true,
    write: false,
    platform: 'browser',
    target: 'es2022',
    charset: 'utf8',
    jsx: 'automatic',
    tsconfigRaw: JSON.stringify({ compilerOptions: { jsx: 'react-jsx', target: 'ES2022' } }),
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.png': 'dataurl' },
    plugins: [svgBase64Plugin],
    nodePaths: [path.join(plugin, 'node_modules')],
    legalComments: 'inline',
  });
  const js = build.outputFiles[0].text;
  const pluginMode = name === 'plugin';
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>榫合 | Tenmor · Agent 协作室</title>${
    pluginMode
      ? '<style>' + css + '</style>'
      : '<link rel="icon" type="image/png" href="/favicon.png"><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="stylesheet" href="/styles.css">'
  }</head>
<body><div id="app"></div>${
    pluginMode
      ? '<script type="module">' + js.replaceAll('</script', '<\\/script') + '</script>'
      : '<script type="module" src="/app.js"></script>'
  }</body></html>`;
  if (pluginMode) {
    fs.mkdirSync(path.join(plugin, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(plugin, 'dist', 'chat.html'), html);
  } else {
    fs.mkdirSync(web, { recursive: true });
    for (const [key, data] of Object.entries({ 'app.js': js, 'styles.css': css, 'index.html': html })) {
      fs.writeFileSync(path.join(web, key), data);
    }
  }
  console.log(name, Math.ceil(js.length / 1024) + ' KB (css ' + Math.ceil(css.length / 1024) + ' KB)');
}
