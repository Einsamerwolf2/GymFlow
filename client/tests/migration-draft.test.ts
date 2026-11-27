import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareMigrationDraft } from '../src/features/reception/migration-draft.ts';

test('a draft copies source rows without changing the saved batch', () => {
  const source = [{ rawData: { legacyCode: 'A01', name: 'Ana' } }];
  const draft = prepareMigrationDraft(source);
  draft[0].name = 'Maria';
  assert.equal(source[0].rawData.name, 'Ana');
  assert.equal(draft[0].name, 'Maria');
});

test('invalid or unsupported rows are rejected rather than changed silently', () => {
  assert.throws(() => prepareMigrationDraft([]), /entre 1 e 5000/);
  assert.throws(
    () => prepareMigrationDraft([{ rawData: { name: null } }]),
    /registo 1/,
  );
  assert.throws(
    () => prepareMigrationDraft([{ rawData: ['not a row'] }]),
    /registo 1/,
  );
  assert.throws(() => prepareMigrationDraft([{ rawData: {} }]), /registo 1/);
  assert.throws(
    () =>
      prepareMigrationDraft(
        Array.from({ length: 5001 }, () => ({ rawData: {} })),
      ),
    /entre 1 e 5000/,
  );
});

test('draft preserves unusual field names without altering the object prototype', () => {
  const rawData = JSON.parse('{"__proto__":"value","name":"Ana"}');
  const draft = prepareMigrationDraft([{ rawData }]);
  assert.equal(draft[0].__proto__, 'value');
  assert.equal(Object.getPrototypeOf(draft[0]), null);
});
