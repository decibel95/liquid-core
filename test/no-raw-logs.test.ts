import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Plan 2.9: no raw error object, state or user text reaches a log; every console call passes string literals or errorCode(...). */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.ts$/.test(name) ? [path] : [];
  });
}

/** The argument text of every `console.<method>(...)` call, taken to the matching parenthesis. */
function consoleCalls(code: string): string[] {
  const calls: string[] = [];
  const re = /\bconsole\.(log|info|warn|error|debug|trace)\s*\(/g;
  while (re.exec(code)) {
    let depth = 1;
    let i = re.lastIndex;
    let quote = '';
    for (; i < code.length && depth > 0; i++) {
      const c = code[i]!;
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = '';
      } else if (c === "'" || c === '"' || c === '`') quote = c;
      else if (c === '(') depth++;
      else if (c === ')') depth--;
    }
    calls.push(code.slice(re.lastIndex, i - 1));
  }
  return calls;
}

/**
 * `${name}` is allowed only in these files: in src/actions.ts the name is one of the two UNSUPPORTED constants
 * (actions.ts:74), never other config data. Anywhere else a `${name}` could carry user text.
 */
const NAME_FILES: readonly string[] = ['src/actions.ts'];

/** Strip the allowed parts: string literals, template literals whose every ${} is errorCode(...), the logLabel, or `name` in NAME_FILES, and errorCode(...). */
function nonLiteral(args: string, file: string): string {
  const own = NAME_FILES.includes(file.replace(/\\/g, '/')) ? args.split('${name}').join('') : args;
  return own
    .replace(/`(?:[^`\\$]|\\.|\$(?!\{)|\$\{(?:errorCode\([a-zA-Z]+\)|this\.opts\.logLabel \?\? '[^']*')\})*`/g, '')
    .replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, '')
    .replace(/[\s,+]/g, '');
}

describe('no raw values in logs (plan 2.9)', () => {
  const files = sources('src');
  const found = files.flatMap((f) => consoleCalls(readFileSync(f, 'utf8')).map((args) => ({ f, args })));

  it('src has console calls to check (the scan is not empty)', () => {
    expect(found.length).toBeGreaterThan(0);
  });

  it('every console call passes only string literals, errorCode(...), the logLabel or (in src/actions.ts) name in a template', () => {
    const bad = found.filter(({ f, args }) => nonLiteral(args, f) !== '').map(({ f, args }) => `${f}: ${args.trim()}`);
    expect(bad).toEqual([]);
  });

  it('the matcher rejects a raw error object', () => {
    expect(nonLiteral('err', 'src/writer.ts')).not.toBe('');
    expect(nonLiteral("'x', err", 'src/writer.ts')).not.toBe('');
    expect(nonLiteral('`x ${String(err)}`', 'src/writer.ts')).not.toBe('');
    expect(nonLiteral('`x ${errorCode(err)}`', 'src/writer.ts')).toBe('');
  });

  it('the matcher allows a `${name}` template only in src/actions.ts', () => {
    expect(nonLiteral("`liquid-core: the action '${name}' is not supported`", 'src/actions.ts')).toBe('');
    expect(nonLiteral("`liquid-core: the action '${name}' is not supported`", 'src/writer.ts')).not.toBe('');
    expect(nonLiteral('`x ${name}`', 'src/picker/loader.ts')).not.toBe('');
    expect(nonLiteral('`x ${name}`, err', 'src/actions.ts')).not.toBe('');
    expect(nonLiteral('`x ${names}`', 'src/actions.ts')).not.toBe('');
  });
});
