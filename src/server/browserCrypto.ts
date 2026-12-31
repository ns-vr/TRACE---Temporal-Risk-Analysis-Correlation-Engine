import { scrypt } from '@noble/hashes/scrypt.js';

const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

export const Buffer = {
  from(value: string, encoding?: 'hex'): Uint8Array {
    if (encoding === 'hex') return Uint8Array.from(value.match(/../g) ?? [], (h) => parseInt(h, 16));
    return new TextEncoder().encode(value);
  },
};

const bytes = (b: Uint8Array) => Object.assign(b, { toString: (_encoding?: 'hex') => toHex(b) });

export const crypto = {
  randomBytes: (n: number) => bytes(globalThis.crypto.getRandomValues(new Uint8Array(n))),
  scryptSync: (password: string, salt: string, len: number) =>
    bytes(scrypt(password, salt, { N: 16384, r: 8, p: 1, dkLen: len })),
  timingSafeEqual: (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0,
};
