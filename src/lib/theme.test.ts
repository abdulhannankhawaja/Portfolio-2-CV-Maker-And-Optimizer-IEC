import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidTheme,
  resolveInitialTheme,
  resolveNextTheme,
} from './theme';

test('isValidTheme accepts only light and dark strings', () => {
  assert.equal(isValidTheme('light'), true);
  assert.equal(isValidTheme('dark'), true);
  assert.equal(isValidTheme('system'), false);
  assert.equal(isValidTheme(''), false);
  assert.equal(isValidTheme(null), false);
  assert.equal(isValidTheme(undefined), false);
});

test('resolveInitialTheme prefers valid stored preference over system preference', () => {
  assert.equal(resolveInitialTheme('dark', false), 'dark');
  assert.equal(resolveInitialTheme('light', true), 'light');
});

test('resolveInitialTheme falls back to system preference when storage is missing or invalid', () => {
  assert.equal(resolveInitialTheme(null, true), 'dark');
  assert.equal(resolveInitialTheme(null, false), 'light');
  assert.equal(resolveInitialTheme('invalid', true), 'dark');
  assert.equal(resolveInitialTheme(undefined, false), 'light');
});

test('resolveNextTheme toggles deterministically between light and dark', () => {
  assert.equal(resolveNextTheme('light'), 'dark');
  assert.equal(resolveNextTheme('dark'), 'light');
  assert.equal(resolveNextTheme(resolveNextTheme('light')), 'light');
});
