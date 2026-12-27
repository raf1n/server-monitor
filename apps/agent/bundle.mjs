import esbuild from 'esbuild';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { cpSync } from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, 'dist');

await esbuild.build({
  entryPoints: [path.join(__dirname, 'src/index.ts')],
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  outfile: path.join(distDir, 'agent.js'),
  banner: {
    js: '#!/usr/bin/env node',
  },
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  logLevel: 'info',
});

cpSync(path.join(__dirname, 'install.sh'), path.join(distDir, 'install.sh'));
