// The self-host encryption policy, held by tests (see the note at the top of
// src/services/encryption/index.ts). The local back end reads the congregation
// data, so the per-field encryption of the records stays switched off, while the
// congregation gates (master key, access code) keep real AES. An upstream merge
// that brings back the per-field encryption, whole or in half, turns these red.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { TABLE_ENCRYPTION_MAP } from '../src/constants/table_encryption_map';
import {
  decryptData,
  decryptObject,
  encryptData,
  encryptObject,
} from '../src/services/encryption/index';

const ACCESS_CODE = 'access-code-for-tests';
const MASTER_KEY = 'master-key-for-tests';

// One record per table, every mapped field filled, plus a nested object, the
// shape the upstream encryption walks into.
const recordFor = (table: string) => {
  const fields = Object.keys(TABLE_ENCRYPTION_MAP[table]);
  const record: Record<string, unknown> = {};
  for (const field of fields) record[field] = `${table}.${field}`;
  record.nested = Object.fromEntries(fields.map((f) => [f, `nested.${f}`]));
  return record;
};

const tables = Object.keys(TABLE_ENCRYPTION_MAP);

test('the map lists tables, so the record tests below cover something', () => {
  assert.ok(tables.length > 0);
  assert.ok(Object.keys(TABLE_ENCRYPTION_MAP.persons).length > 0);
});

for (const table of tables) {
  test(`encryptObject leaves a ${table} record as it was`, () => {
    const record = recordFor(table);
    const before = structuredClone(record);
    encryptObject({
      data: record,
      table,
      accessCode: ACCESS_CODE,
      masterKey: MASTER_KEY,
    });
    assert.deepEqual(record, before);
  });

  test(`decryptObject leaves a ${table} record as it was`, () => {
    const record = recordFor(table);
    const before = structuredClone(record);
    decryptObject({
      data: record,
      table,
      accessCode: ACCESS_CODE,
      masterKey: MASTER_KEY,
    });
    assert.deepEqual(record, before);
  });
}

test('the congregation gate: the right passphrase opens what it closed', () => {
  const sealed = encryptData('the master key', MASTER_KEY);
  assert.notEqual(sealed, 'the master key');
  assert.equal(
    decryptData(sealed, MASTER_KEY, 'cong_master_key'),
    'the master key'
  );
});

test('the congregation gate: a wrong passphrase is refused', () => {
  const sealed = encryptData('the access code', ACCESS_CODE);
  assert.throws(
    () => decryptData(sealed, 'not-the-code', 'cong_access_code'),
    /cong_access_code/
  );
});

// Upstream encrypts by field through this map. Outside its own file, nothing
// in the application reads it: an import of it elsewhere is the per-field
// encryption coming back by another door.
test('no application file reads the per-field encryption map', () => {
  const src = join(import.meta.dirname, '..', 'src');
  const readers: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (
        /\.(ts|tsx|js|jsx)$/.test(entry.name) &&
        !path.endsWith(join('constants', 'table_encryption_map.ts')) &&
        /import[^;]*TABLE_ENCRYPTION_MAP/s.test(readFileSync(path, 'utf8'))
      )
        readers.push(path.slice(src.length + 1));
    }
  };
  walk(src);
  assert.deepEqual(readers, []);
});
