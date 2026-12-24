import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const cacheName = source.match(/const CACHE\s*=\s*['"]([^'"]+)['"]/)?.[1];

test('checks the registered application scope before intercepting requests', () => {
  assert.match(source, /new URL\(self\.registration\.scope\)/);
  assert.match(source, /pathname\.startsWith\(APP_SCOPE\.pathname\)/);
});

test('uses an application-specific cache identity', () => {
  assert.ok(cacheName);
  assert.ok(cacheName.startsWith('nexus-art-v116-pruebas-'));
});

test('never performs global CacheStorage matching or deletion', () => {
  assert.doesNotMatch(source, /\bcaches\.match\s*\(/);
  assert.doesNotMatch(source, /\bcaches\.delete\s*\(/);
});

test('reads resources through a named cache', () => {
  assert.match(source, /cache\.match\s*\(/);
});

test('browser-local state is namespaced to this NEXUS environment', () => {
  assert.match(app, /const STORAGE_PREFIX='nexus\.test\.'/);
  assert.doesNotMatch(app, /localStorage\.(?:getItem|setItem|removeItem)\((?:'|"|`)nexus\./);
});

test('NEXUS pruebas uses a named Firebase app for separate auth persistence', () => {
  assert.match(app, /const appName='NEXUS-PRUEBAS'/);
  assert.match(app, /firebaseApp=firebase\.apps\.find\(app=>app\.name===appName\)\|\|firebase\.initializeApp\(config,appName\)/);
  assert.match(app, /auth=firebaseApp\.auth\(\); db=firebaseApp\.database\(\)/);
});
