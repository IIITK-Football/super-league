#!/usr/bin/env node
// Opens the local site to a phone on the same Wi-Fi, over https (phones give a page their motion sensors only when it is
// secure): `node scripts/dev-phone.mjs`. It needs the usual local stack (Supabase on 54321 and the Worker on 8787).
// The certificate is a throwaway one, so the phone shows a warning once; sign-in is not supported here (Auth sends you back to
// 127.0.0.1). The ordinary `pnpm dev:frontend` on 127.0.0.1:5173 is left alone.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = process.env.SL_PHONE_PORT || '5443';
const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address;
if (!lan) throw new Error('No Wi-Fi/LAN address found: connect this computer to the same network as the phone.');

process.stdout.write(`\nOpen on the phone (same Wi-Fi):\n  https://${lan}:${port}/design   (card tilt, tap the card once)\n  https://${lan}:${port}/          (the site)\nTap "Advanced" then "Proceed" at the certificate warning, once.\n\n`);
// A phone that opens the plain http address (browsers often do when the scheme is left out) is sent on to https.
const plain = Number(port) + 1;
createServer((req, res) => {
  res.writeHead(302, { Location: `https://${(req.headers.host || lan).split(':')[0]}:${port}${req.url}` });
  res.end();
}).listen(plain, '0.0.0.0');
process.stdout.write(`(http://${lan}:${plain}/design also works and redirects)\n`);

const child = spawn('pnpm', ['exec', 'vite', '--port', port, '--strictPort'], {
  cwd: join(root, 'frontend'), stdio: 'inherit',
  env: { ...process.env, SL_PHONE: '1', VITE_SUPABASE_URL: '/supabase' },
});
child.on('exit', (code) => process.exit(code ?? 0));
