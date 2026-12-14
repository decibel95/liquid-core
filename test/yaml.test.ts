import { describe, expect, it } from 'vitest';
import { YAML_MAX_LENGTH, dumpFlowYaml, dumpYaml, parseYamlMap, type YamlMap } from '../src/yaml';

const ok = (text: string): YamlMap => {
  const r = parseYamlMap(text);
  if (!r.ok) throw new Error(`refused line ${r.line}: ${r.message}`);
  return r.value;
};
const fail = (text: string) => {
  const r = parseYamlMap(text);
  if (r.ok) throw new Error(`accepted ${JSON.stringify(text)}`);
  return r;
};

describe('parseYamlMap: the Home 0.6 one-line cases', () => {
  it.each([
    ['brightness_pct: 100', { brightness_pct: 100 }],
    ['{ brightness_pct: 100, transition: 2 }', { brightness_pct: 100, transition: 2 }],
    ['{"rgb_color": [255, 0, 0], "flash": "short"}', { rgb_color: [255, 0, 0], flash: 'short' }],
    ['message: "Front door: open"', { message: 'Front door: open' }],
    ["title: 'it''s late'", { title: "it's late" }],
    ['{ entity_id: [light.a, light.b], on: true, off: false, none: null, t: ~ }', { entity_id: ['light.a', 'light.b'], on: true, off: false, none: null, t: null }],
    ['offset: -5', { offset: -5 }],
    ['', {}],
    ['   \n\n', {}],
  ])('parses %j', (src, value) => {
    expect(ok(src)).toEqual(value);
  });

  it.each(['a: b: c', 'text only', '{a: 1', 'a: "open', '- a', '[1, 2]', '{a: 1, a: 2}'])('refuses %j', (src) => {
    expect(parseYamlMap(src).ok).toBe(false);
  });

  it.each([{ brightness_pct: 100 }, { a: 'yes' }, { a: '1' }, { a: 'true' }, { a: '' }, { a: '-x' }, { 'k k': 'v, w' }, { a: { b: [1, 'two', null] } }, { u: 'http://x.y/z' }, { a: 'x\ny' }, { a: 'a\tb' }])(
    'dumpFlowYaml %j gives one line that parses back',
    (map) => {
      const line = dumpFlowYaml(map as never);
      expect(line).not.toContain('\n');
      expect(ok(line)).toEqual(map);
    },
  );
});

describe('parseYamlMap: block mappings and sequences', () => {
  it('reads nested mappings and sequences by indent', () => {
    const text = ['entity_id:', '  - light.a', '  - light.b', 'data:', '  brightness_pct: 40', '  rgb_color: [255, 0, 0]', '  effect:', '    name: wave', '    speed: 2', 'transition: 1.5'].join('\n');
    expect(ok(text)).toEqual({
      entity_id: ['light.a', 'light.b'],
      data: { brightness_pct: 40, rgb_color: [255, 0, 0], effect: { name: 'wave', speed: 2 } },
      transition: 1.5,
    });
  });

  it('reads a sequence at the same indent as its key, and sequences of mappings', () => {
    const text = ['targets:', '- entity_id: light.a', '  brightness: 5', '- entity_id: light.b', 'after: true', 'grid:', '  - - 1', '    - 2', '  - - 3'].join('\n');
    expect(ok(text)).toEqual({
      targets: [{ entity_id: 'light.a', brightness: 5 }, { entity_id: 'light.b' }],
      after: true,
      grid: [[1, 2], [3]],
    });
  });

  it('reads empty values as null and ignores comments, blank lines and a leading document marker', () => {
    const text = ['---', '# data for the service', 'a:  # nothing here', '', 'b: "x # not a comment" # but this is', "c: 'it''s'", 'd: 1'].join('\n');
    expect(ok(text)).toEqual({ a: null, b: 'x # not a comment', c: "it's", d: 1 });
  });

  it('reads flow collections that run over several lines, in a block and at the top', () => {
    expect(ok('a: [1,\n  2,\n  3]\nb: { c: 1,\n  d: 2 }\ne: 5')).toEqual({ a: [1, 2, 3], b: { c: 1, d: 2 }, e: 5 });
    expect(ok('{\n  "a": 1,\n  "b": [true, null]\n}')).toEqual({ a: 1, b: [true, null] });
  });

  it('reads CRLF text, scalars of every kind and quoted keys', () => {
    expect(ok('"a b": 1\r\nc: ~\r\nd: False\r\ne: 2e3\r\nf: 0.5')).toEqual({ 'a b': 1, c: null, d: false, e: 2000, f: 0.5 });
  });

  it('allows a trailing comma in a flow collection and keeps keys named like Object.prototype members', () => {
    expect(ok('a: [1, 2,]')).toEqual({ a: [1, 2] });
    for (const k of ['toString', 'hasOwnProperty', 'valueOf']) {
      const m = ok(`${k}: 1`);
      expect(Object.hasOwn(m, k)).toBe(true);
    }
  });

  it('returns plain objects with no inherited keys polluted', () => {
    const m = ok('a: { b: 1 }');
    expect(Object.getPrototypeOf(m)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).b).toBeUndefined();
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });
});

describe('parseYamlMap: refusals and line numbers', () => {
  it.each([
    ['an anchor', 'a: &x 1', 1],
    ['an anchor on a key line below', 'a: 1\nb: &x 2', 2],
    ['an alias', 'a: 1\nb: *a', 2],
    ['an anchor in a sequence', 'a:\n  - &x 1', 2],
    ['an alias in a flow list', 'a: [*x]', 1],
    ['a tag', 'a: !!str 1', 1],
    ['a tag in a flow mapping', '{ a: !t 1 }', 1],
    ['a tagged key', '!t a: 1', 1],
    ['a second document', 'a: 1\n---\nb: 2', 2],
    ['a leading marker twice', '---\n---\na: 1', 2],
    ['a document end', 'a: 1\n...', 2],
    ['a directive', '%YAML 1.2\na: 1', 1],
    ['__proto__ in block', 'a: 1\n__proto__: 1', 2],
    ['constructor in block', 'constructor: 1', 1],
    ['prototype nested', 'a:\n  b:\n    prototype: 1', 3],
    ['__proto__ in JSON', '{ "__proto__": { "x": 1 } }', 1],
    ['constructor in a flow mapping on line 2', '{\n  "constructor": 1\n}', 2],
    ['a quoted reserved key', '"__proto__": 1', 1],
    ['a reserved key in a sequence item', 'a:\n  - constructor: 1', 2],
  ])('refuses %s as not allowed on line %i', (_name, text, line) => {
    const r = fail(text);
    expect(r.ok === false && r.kind).toBe('notAllowed');
    expect(r.ok === false && r.line).toBe(line);
  });

  it.each([
    ['a missing colon on line 3', 'a: 1\nb: 2\nnope', 3],
    ['a bad indent', 'a: 1\n   b: 2', 2],
    ['a tab in the indent', 'a:\n\tb: 1', 2],
    ['a duplicate key', 'a: 1\nb: 2\na: 3', 3],
    ['a duplicate key in flow on line 2', '{ a: 1,\n  a: 2 }', 2],
    ['a nested mapping on one line', 'a: b: c', 1],
    ['a block scalar', 'a: |\n  text', 1],
    ['a folded scalar', 'a: >', 1],
    ['an unclosed flow list', 'a: [1,\n  2', 1],
    ['an unclosed quote', 'a: 1\nb: "open', 2],
    ['trailing text after a quote', 'a: "x" y', 1],
    ['a sequence at the top', '- a\n- b', 1],
    ['a top-level list', '[1, 2]', 1],
    ['a bare scalar', 'hello', 1],
    ['a bad escape', 'a: "\\q"', 1],
    ['text after a flow mapping', '{a: 1} x', 1],
    ['a continuation line of a plain scalar', 'a: one\n  two', 2],
    ['a complex key mark', '? a\n: 1', 1],
  ])('refuses %s as invalid', (_name, text, line) => {
    const r = fail(text);
    expect(r.ok === false && r.kind).toBe('invalid');
    expect(r.ok === false && r.line).toBe(line);
  });

  it('refuses a text over 8,000 characters, and reads exactly 8,000', () => {
    const r = fail(`a: ${'x'.repeat(YAML_MAX_LENGTH)}`);
    expect(r.ok === false && r.kind).toBe('tooLong');
    expect(r.ok === false && r.message).toContain('8000');
    const edge = `a: ${'x'.repeat(YAML_MAX_LENGTH - 3)}`;
    expect(edge.length).toBe(YAML_MAX_LENGTH);
    expect(ok(edge)).toEqual({ a: 'x'.repeat(YAML_MAX_LENGTH - 3) });
  });

  it('never puts the text in the message and returns a fixed message per kind', () => {
    const a = fail('secret: &token abc');
    const b = fail('other: &x def');
    expect(a.ok === false && a.message).toBe(b.ok === false && b.message);
    expect(JSON.stringify(a)).not.toContain('secret');
  });

  it('refuses numbers that overflow to Infinity, on their line', () => {
    for (const text of ['a: 1e999', 'a: 1\nb: -1e999', 'a: [1e999]', '{ "a": 1e999 }']) {
      const r = fail(text);
      expect(r.ok === false && r.kind, text).toBe('invalid');
    }
    expect(fail('a: 1\nb: -1e999').ok === false && (fail('a: 1\nb: -1e999') as { line: number }).line).toBe(2);
    expect(ok('a: 1e300')).toEqual({ a: 1e300 });
  });

  it('allows tabs on continuation lines of a flow collection or JSON, never as block indentation', () => {
    expect(ok('{\n\t"a": 1,\n\t"b": [\n\t\t2,\n\t\t3\n\t]\n}')).toEqual({ a: 1, b: [2, 3] });
    expect(ok('k: [1,\n\t2]\nm: 3')).toEqual({ k: [1, 2], m: 3 });
    for (const [text, line] of [['a:\n\tb: 1', 2], ['\ta: 1', 1], ['a:\n  - x\n\t- y', 3], ['a: 1\n\tb: 2', 2]] as const) {
      const r = fail(text);
      expect(r.ok === false && r.kind, text).toBe('invalid');
      expect(r.ok === false && r.line, text).toBe(line);
    }
  });

  it('refuses a very deep nesting instead of overflowing the stack', () => {
    expect(fail(`a: ${'['.repeat(500)}${']'.repeat(500)}`).ok).toBe(false);
    const deep = Array.from({ length: 200 }, (_, i) => `${' '.repeat(i)}k${i}:`).join('\n');
    expect(fail(deep).ok).toBe(false);
  });

  it('evaluates nothing: a function-looking or script-looking value stays a string', () => {
    expect(parseYamlMap('a: !!js/function "x"').ok).toBe(false);
    expect(ok('a: __import__("os")')).toEqual({ a: '__import__("os")' });
    expect(parseYamlMap('a: !!python/object/apply:os.system ["x"]').ok).toBe(false);
  });
});

describe('dumpYaml', () => {
  it('writes the block form', () => {
    expect(dumpYaml({ entity_id: ['light.a', 'light.b'], data: { brightness_pct: 40, effect: { name: 'wave' } }, transition: 1.5 })).toBe(
      ['entity_id:', '  - light.a', '  - light.b', 'data:', '  brightness_pct: 40', '  effect:', '    name: wave', 'transition: 1.5'].join('\n'),
    );
    expect(dumpYaml({})).toBe('');
    expect(dumpYaml({ a: {}, b: [], c: [{}, [], { d: 1 }] })).toBe(['a: {}', 'b: []', 'c:', '  - {}', '  - []', '  - d: 1'].join('\n'));
  });

  it.each<YamlMap>([
    {},
    { brightness_pct: 100 },
    { a: 'yes', b: '1', c: 'true', d: '', e: '-x', f: '~', g: 'null', h: ' pad ', i: 'x: y', j: 'a #b', k: '? q', l: '&a', m: '*a', n: '!t', o: '|', p: '[1]' },
    { 'k k': 'v, w', 'a:b': 1, '': 2, 'true': 3, '- x': 4, '#c': 5 },
    { a: { b: [1, 'two', null, true, false, 1.5, -2e-7] } },
    { u: 'http://x.y/z', t: '10:30', msg: 'it\'s "quoted" \\ back' },
    { a: 'x\ny', b: 'a\tb', c: '\u2028' },
    { list: [[1, 2], [[3]], [{ a: 1, b: { c: [4] } }], [], {}] },
    { deep: { a: { b: { c: { d: { e: [{ f: [{ g: 1 }] }] } } } } } },
    { '你好': 'wörld', emoji: '\u{1F600}' },
  ])('reads %j back to the same value in both forms', (map) => {
    expect(ok(dumpYaml(map))).toEqual(map);
    expect(ok(dumpFlowYaml(map))).toEqual(map);
  });

  it('dumps what it read from a block text, and the dump of a dump is stable', () => {
    const text = 'a:\n  - b: 1\n    c:\n      - 2\n      - x\n  - d\ne: { f: 1 }';
    const once = dumpYaml(ok(text));
    expect(dumpYaml(ok(once))).toBe(once);
    expect(ok(once)).toEqual(ok(text));
  });

  it('writes a non-finite number as null', () => {
    expect(dumpYaml({ a: Number.NaN, b: Number.POSITIVE_INFINITY })).toBe('a: null\nb: null');
  });
});

// RC3s (Liquid Home 0.7, C3 round 2): the parse runs on every keystroke of the action data textarea, so the worst
// 8,000-character inputs stay linear: a flow collection over many lines and an unterminated multi-line quote.
describe('parse time at the length limit', () => {
  const fill = (head: string, unit: string, tail = '') => {
    let s = head;
    while (s.length + unit.length + tail.length <= YAML_MAX_LENGTH) s += unit;
    return s + tail;
  };
  const cases: [string, string][] = [
    ['an open multi-line flow sequence', fill('a: [\n', '1,\n')],
    ['a closed multi-line flow sequence', fill('a: [\n', '1,\n', '1]')],
    ['an unterminated multi-line double quote', fill('a: ["', 'x\n')],
    ['an unterminated multi-line single quote', fill("a: ['", "x''\n")],
    ['an open multi-line flow mapping', fill('a: {\n', 'k: 1,\n')],
    ['multi-line JSON', fill('{"a": [', '1,\n', '1]}')],
  ];
  for (const [name, text] of cases) {
    // A wall-clock budget means nothing on Stryker's instrumented code, so mutation runs skip it; npm test and CI run it.
    it.skipIf(process.env.STRYKER_MUTATOR_WORKER !== undefined)(`${name} (${text.length} characters) parses in well under 100 ms`, () => {
      parseYamlMap(text);
      const t0 = performance.now();
      parseYamlMap(text);
      expect(performance.now() - t0).toBeLessThan(100);
    });
  }
  it('the line numbers stay right in a long flow collection', () => {
    const text = 'a: [\n' + '1,\n'.repeat(500) + '{ b: c: d }]';
    expect(parseYamlMap(text)).toMatchObject({ ok: false, line: 502, kind: 'invalid' });
  });
});
