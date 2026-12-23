import assert from 'node:assert/strict';
import test from 'node:test';
import { createLoadTestSchema } from './loadTest.validator';
import { createMonitorSchema } from './monitor.validator';

test('monitor validator enforces interval boundaries', () => {
  const base = {
    name: 'QA Monitor',
    url: 'http://127.0.0.1:5000/demo/healthy',
  };

  assert.equal(
    createMonitorSchema.safeParse({ ...base, intervalSec: 9 }).success,
    false
  );
  assert.equal(
    createMonitorSchema.safeParse({ ...base, intervalSec: 10 }).success,
    true
  );
  assert.equal(
    createMonitorSchema.safeParse({ ...base, intervalSec: 3601 }).success,
    false
  );
});

test('load-test validator enforces VU boundaries', () => {
  const base = {
    targetUrl: 'http://127.0.0.1:5000/demo/healthy',
    durationSec: 5,
  };

  assert.equal(
    createLoadTestSchema.safeParse({ ...base, vus: 50 }).success,
    true
  );
  assert.equal(
    createLoadTestSchema.safeParse({ ...base, vus: 51 }).success,
    false
  );
});
