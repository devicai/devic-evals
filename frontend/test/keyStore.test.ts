import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createKeyStore } from '../src/lib/keyStore.ts';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (name: string) => values.get(name) ?? null,
    setItem: (name: string, value: string) => values.set(name, value),
    removeItem: (name: string) => values.delete(name),
  };
}

test('the default preserves existing tab sessions without persisting the key', () => {
  const tab = storage(), browser = storage();
  tab.setItem('devic-evals-api-key', 'existing');
  const keys = createKeyStore(tab, browser);
  assert.equal(keys.get(), 'existing');
  keys.set('temporary');
  assert.equal(createKeyStore(tab, browser).get(), 'temporary');
  assert.equal(createKeyStore(storage(), browser).get(), '');
});

test('remember, replace and forget refresh other tabs and survive a new visit', () => {
  const browser = storage(), tab = storage();
  const first = createKeyStore(tab, browser), second = createKeyStore(storage(), browser);
  first.set('temporary');
  first.set('saved', true);
  assert.equal(first.remembered(), true);
  assert.equal(second.refresh(), true);
  assert.equal(second.get(), 'saved');
  assert.equal(createKeyStore(storage(), browser).get(), 'saved');
  second.set('replacement', true);
  assert.equal(first.refresh(), true);
  assert.equal(first.get(), 'replacement');
  first.set('');
  assert.equal(second.refresh(), true);
  assert.equal(second.get(), '');
  assert.equal(createKeyStore(tab, browser).get(), '');
});

test('a tab with its own key stays isolated on shared sign-in and private logout', () => {
  const browser = storage(), tab = storage();
  const first = createKeyStore(tab, browser), second = createKeyStore(storage(), browser);
  first.set('private');
  second.set('shared', true);
  assert.equal(first.refresh(), false);
  assert.equal(first.get(), 'private');
  first.set('');
  assert.equal(createKeyStore(tab, browser).get(), '');
  assert.equal(createKeyStore(storage(), browser).get(), 'shared');
});

test('switching a saved key to tab only removes the saved key', () => {
  const browser = storage();
  const keys = createKeyStore(storage(), browser);
  keys.set('shared', true);
  keys.set('private');
  assert.equal(keys.get(), 'private');
  assert.equal(createKeyStore(storage(), browser).get(), '');
});
