// Builds index.html from src/.  Usage: npm install, then npm run build
import { build } from 'esbuild'; import fs from 'fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, target: 'chrome120', legalComments: 'eof', charset: 'utf8' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
fs.writeFileSync('index.html', fs.readFileSync('src/index.html', 'utf8').replace('/*BUNDLE*/', () => js)); console.log('index.html built,', js.length, 'characters');
