// Reads the test key from JEV_API_KEY or .secrets/jev-key. Never prints it.
import fs from 'node:fs';
import path from 'node:path';
import { EXT } from '../e2e/harness.mjs';

export function testKey() {
  const k = process.env.JEV_API_KEY || (fs.existsSync(path.join(EXT, '.secrets/jev-key')) ? fs.readFileSync(path.join(EXT, '.secrets/jev-key'), 'utf8').trim() : '');
  if (!k) throw new Error('Set JEV_API_KEY or create .secrets/jev-key');
  return k;
}
