import { dataset } from './domain';
import { generateInput } from './generate-input';
import { createHash } from 'node:crypto';

const source = {
  kind: 'reference',
  referenceId: 'r',
  sha256: createHash('sha256').update('Hello').digest('hex'),
};
const base = { id: 'case', input: 'Hello', plan: {}, referenceIds: ['r'] };
const freeze = (...cases: unknown[]) =>
  dataset({
    name: 'Test',
    references: [
      { id: 'r', steps: [] },
      { id: 'other', steps: [] },
    ],
    cases,
  });
test('legacy inputs remain unclassified, explicit sources bind to the case', () => {
  expect(freeze(base).cases[0]).not.toHaveProperty('inputSource');
  expect(freeze({ ...base, inputSource: source }).cases[0].inputSource).toEqual(source);
  expect(() => freeze({ ...base, inputSource: source, input: 'Edited' })).toThrow(/SHA-256/);
  expect(() =>
    freeze(
      { ...base, inputSource: source },
      { ...base, id: 'two', input: 'Edited', inputSource: { kind: 'reference', referenceId: 'r' } },
    ),
  ).toThrow(/Different/);
  for (const inputSource of [
    { kind: 'reference', referenceId: 'other' },
    { kind: 'synthetic', referenceId: 'r' },
    { kind: 'other' },
    null,
  ])
    expect(() => freeze({ ...base, inputSource })).toThrow();
  expect(() => freeze({ ...base, inputPreview: ' ' })).toThrow();
  expect(freeze({ ...base, inputSource: { kind: 'synthetic' }, referenceIds: [] })).toBeDefined();
});
test('generation is opt-in', async () => {
  await expect(generateInput(undefined, { instructions: 'New question' })).rejects.toThrow(
    /disabled/,
  );
});

test('case expectations use distinct ids and non-empty labels', () => {
  const point = { id: 'one', text: 'Read before writing' };
  expect(() => freeze({ ...base, title: ' ' })).toThrow();
  for (const expectations of [[point, point], [{ ...point, text: ' ' }], [null], 'bad']) {
    expect(() => freeze({ ...base, expectations })).toThrow();
  }
});
