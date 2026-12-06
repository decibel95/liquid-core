import { describe, expect, it } from 'vitest';
import { errorCode } from '../src/errors';

// Liquid Home 0.7 plan 2.1.4, the logging fix (D-21): a code for the console, never the error's message.
describe('errorCode', () => {
  it("HA's websocket error: the code", () => {
    expect(errorCode({ code: 'home_assistant_error', message: 'Value 120 for number.lh_fixture is outside the range' })).toBe('home_assistant_error');
    expect(errorCode({ code: 'not_found' })).toBe('not_found');
    expect(errorCode({ code: 'a'.repeat(64) })).toBe('a'.repeat(64));
  });

  it('an Error with a valid code: the code', () => {
    const err = Object.assign(new Error('secret text'), { code: 'invalid_format' });
    expect(errorCode(err)).toBe('invalid_format');
  });

  it('an Error without a usable code: its name', () => {
    expect(errorCode(new Error('secret text'))).toBe('Error');
    expect(errorCode(new TypeError('secret text'))).toBe('TypeError');
    for (const code of ['Not_Valid', 'has space', 'x'.repeat(65), '', 'dash-code', 'a.b', 42, null, { s: 1 }]) {
      expect(errorCode(Object.assign(new Error('secret text'), { code }))).toBe('Error');
    }
  });

  it("an Error whose name is not a short identifier: 'unknown' (RC4 5)", () => {
    class SpacedError extends Error {
      override name = 'Spaced Error with secret text';
    }
    class LongError extends Error {
      override name = 'E'.repeat(65);
    }
    class ShortError extends Error {
      override name = 'Short_Error_2';
    }
    expect(errorCode(new SpacedError('x'))).toBe('unknown');
    expect(errorCode(new LongError('x'))).toBe('unknown');
    expect(errorCode(new ShortError('x'))).toBe('Short_Error_2');
    expect(errorCode(Object.assign(new Error('x'), { name: '' }))).toBe('unknown');
  });

  it("anything else without a usable code: 'unknown'", () => {
    for (const err of [undefined, null, 'secret text', 42, {}, { code: 'BAD' }, { message: 'secret text' }, Symbol('x')]) {
      expect(errorCode(err)).toBe('unknown');
    }
  });

  it('a throwing code getter does not throw', () => {
    const err = Object.defineProperty(new Error('secret text'), 'code', {
      get() {
        throw new Error('boom');
      },
    });
    expect(errorCode(err)).toBe('Error');
  });

  it('never contains the message', () => {
    for (const err of [new Error('secret text'), { code: 'BAD secret text' }, 'secret text']) expect(errorCode(err)).not.toContain('secret');
  });
});
