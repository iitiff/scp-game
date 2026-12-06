// 建置：將 src/ 打包並內嵌成單一 index.html（不依賴任何外部資源）
import * as esbuild from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dev = process.argv.includes('--dev');
const threeLicense = readFileSync(path.join(root, 'node_modules/three/LICENSE'), 'utf8').trim();

const result = await esbuild.build({
  entryPoints: [path.join(root, 'src/main.js')],
  bundle: true, format: 'iife', minify: !dev, write: false, target: ['es2020'],
  legalComments: 'none', charset: 'utf8',
  banner: { js: `/*! 嘟嘟 GAME：最後一名收容員 — 原創遊戲\n * 內含 three.js（MIT License）：\n${threeLicense.split('\n').map(l => ' * ' + l).join('\n')}\n */` },
});
let js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const tpl = readFileSync(path.join(root, 'src/index.template.html'), 'utf8');
const html = tpl.replace('/*__GAME_JS__*/', () => js);
writeFileSync(path.join(root, 'index.html'), html);
console.log(`index.html 已產生：${(html.length / 1024).toFixed(0)} KB`);
