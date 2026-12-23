import assert from 'node:assert/strict';
import test from 'node:test';
import { env } from '../config/env';
import { assertSafeTargetUrl, UnsafeUrlError } from './ssrfGuard';

test('SSRF guard address matrix', async () => {
  const acceptedWhenLocalAllowed = [
    'http://192.168.1.1/',
    'http://10.0.0.1/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
  ];
  const blockedWhenLocalAllowed = 'http://169.254.169.254/';

  env.ALLOW_LOCAL_TARGETS = true;

  for (const targetUrl of acceptedWhenLocalAllowed) {
    await assert.doesNotReject(() => assertSafeTargetUrl(targetUrl));
  }
  await assert.rejects(
    () => assertSafeTargetUrl(blockedWhenLocalAllowed),
    UnsafeUrlError
  );

  env.ALLOW_LOCAL_TARGETS = false;

  for (const targetUrl of [
    ...acceptedWhenLocalAllowed,
    blockedWhenLocalAllowed,
  ]) {
    await assert.rejects(
      () => assertSafeTargetUrl(targetUrl),
      UnsafeUrlError
    );
  }
});
