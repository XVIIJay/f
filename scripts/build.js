// Produces dist/index.html: one self-contained file that plays solo offline, or online when served by server/index.js.
import { build } from 'esbuild'; import fs from 'node:fs';
const js = (await build({ entryPoints: ['client/main.js'], bundle: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8' })).outputFiles[0].text.replaceAll('</script', '<\\/script');
const font = fs.readFileSync('node_modules/@fontsource/jersey-10/files/jersey-10-latin-400-normal.woff2').toString('base64'), css = fs.readFileSync('client/style.css', 'utf8').replace('%FONT%', () => font);
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/index.html', fs.readFileSync('client/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js)); console.log('dist/index.html', (fs.statSync('dist/index.html').size / 1024 | 0) + ' KB');
