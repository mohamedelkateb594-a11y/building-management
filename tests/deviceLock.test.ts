import { expect, test } from 'vitest';
import { userVerified } from '../src/deviceLock';

test('unlock requires the user-verified flag', () => {
  const data = new Uint8Array(37);
  data[32] = 0x01; // present only
  expect(userVerified(data.buffer)).toBe(false);
  data[32] = 0x05; // present and verified
  expect(userVerified(data.buffer)).toBe(true);
  expect(userVerified(new ArrayBuffer(0))).toBe(false);
});
