import test from 'node:test'; import assert from 'node:assert/strict'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { scan } from '../tools/scan.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('the public tree contains no protected names', () => assert.deepEqual(scan(ROOT), []));
