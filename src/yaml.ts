/** A plain JSON value as the YAML subset reads it. */
export type YamlValue = string | number | boolean | null | YamlValue[] | { [key: string]: YamlValue };
/** A mapping at the top level: what an action's `data` holds. */
export type YamlMap = { [key: string]: YamlValue };

/** Why a text was refused: not valid in this subset, over the length limit, or one of the refused constructs. */
export type YamlFailureKind = 'invalid' | 'tooLong' | 'notAllowed';

/**
 * The result of parseYamlMap(): the mapping, or the 1-based line of the first problem, its kind (the editor maps it to
 * `core.yaml.invalid`, `core.yaml.tooLong` or `core.yaml.notAllowed`) and a fixed English message. Never any of the
 * text itself.
 */
export type YamlParseResult =
  | { ok: true; value: YamlMap }
  | { ok: false; line: number; message: string; kind: YamlFailureKind };

/** The longest text parseYamlMap() reads (D-10). */
export const YAML_MAX_LENGTH = 8000;

const MESSAGES: Record<YamlFailureKind, string> = {
  invalid: 'Not valid YAML',
  tooLong: `Longer than ${YAML_MAX_LENGTH} characters`,
  notAllowed: 'Not allowed: anchors, aliases, tags, more than one document and reserved keys',
};

/** Keys that are refused at every level (prototype pollution). */
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 64;
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;

class Fail extends Error {
  constructor(
    readonly kind: YamlFailureKind,
    readonly line: number,
  ) {
    super(kind);
  }
}
const invalid = (line: number): never => {
  throw new Fail('invalid', line);
};
const refused = (line: number): never => {
  throw new Fail('notAllowed', line);
};

const isMap = (v: unknown): v is YamlMap => typeof v === 'object' && v !== null && !Array.isArray(v);
const space = (c: string | undefined) => c !== undefined && /\s/.test(c);

/** A plain (unquoted) scalar: number, boolean, null or the string itself. Anchors, aliases and tags are refused. */
function plain(s: string, line: number): YamlValue {
  const v = s.trim();
  if (v === '' || v === '~' || /^(?:null|Null|NULL)$/.test(v)) return null;
  if (/^(?:true|True|TRUE)$/.test(v)) return true;
  if (/^(?:false|False|FALSE)$/.test(v)) return false;
  if (NUMBER.test(v)) {
    const n = Number(v);
    return Number.isFinite(n) ? n : invalid(line);
  }
  if (/^[&*!]/.test(v)) return refused(line);
  // Block scalars, directives, comments, `? ` keys and block list marks are not this subset; nor is a nested `a: b`.
  if (/^(?:[|>%@`#]|\?(?:\s|$)|-(?:\s|$))/.test(v) || /:(?:\s|$)/.test(v)) return invalid(line);
  return v;
}

/** Strip a trailing comment: a `#` at the start or after a space, outside quotes. */
function stripComment(s: string): string {
  let quote: string | null = null;
  let prev: string | undefined;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (quote === '"' && c === '\\') i++;
      else if (c === quote) {
        if (quote === "'" && s[i + 1] === "'") i++;
        else quote = null;
      }
    } else if ((c === '"' || c === "'") && (prev === undefined || ':-[{,'.includes(prev))) quote = c;
    else if (c === '#' && (i === 0 || space(s[i - 1]))) return s.slice(0, i);
    if (!space(c)) prev = c;
  }
  return s;
}

/**
 * The index of the bracket that closes the collection opening the text, or -1 while the text ends first. The scan keeps
 * its depth, quote and position between calls, so a flow collection that grows line by line is read once in all (not
 * once per line); each call gets the text so far, which only ever grows at its end.
 */
class FlowEnd {
  private depth = 0;
  private quote: string | null = null;
  private prev: string | undefined;
  /** The next index to read; it may pass the end after an escape, exactly as one scan of the whole text would. */
  private i = 0;

  scan(src: string): number {
    for (; this.i < src.length; this.i++) {
      const c = src[this.i];
      if (this.quote) {
        if (this.quote === '"' && c === '\\') this.i++;
        else if (c === this.quote) {
          if (this.quote === "'" && src[this.i + 1] === "'") this.i++;
          else this.quote = null;
        }
      } else if ((c === '"' || c === "'") && (this.prev === undefined || ':-[{,'.includes(this.prev))) this.quote = c;
      else if (c === '{' || c === '[') this.depth++;
      else if ((c === '}' || c === ']') && --this.depth === 0) return this.i;
      if (!space(c)) this.prev = c;
    }
    return -1;
  }
}

/** A piece of text with the 1-based source line of each of its parts, so a problem names the right line. */
class Scan {
  constructor(
    readonly src: string,
    private readonly starts: readonly { at: number; n: number }[],
  ) {}

  /** The source line of `pos`: the last part starting at or before it (`starts` is ordered by `at`; binary search). */
  line(pos: number): number {
    const st = this.starts;
    let lo = 0;
    let hi = st.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (st[mid].at <= pos) lo = mid;
      else hi = mid - 1;
    }
    return st[lo].n;
  }

  skip(pos: number): number {
    while (pos < this.src.length && space(this.src[pos])) pos++;
    return pos;
  }

  /** A quoted string at `pos`: double quotes with JSON escapes, single quotes with `''`; returns it and its end. */
  quoted(pos: number): [string, number] {
    const q = this.src[pos];
    let i = pos + 1;
    if (q === '"') {
      while (i < this.src.length && this.src[i] !== '"') i += this.src[i] === '\\' ? 2 : 1;
      if (i >= this.src.length) return invalid(this.line(pos));
      try {
        return [JSON.parse(this.src.slice(pos, i + 1)) as string, i + 1];
      } catch {
        return invalid(this.line(pos));
      }
    }
    let out = '';
    for (;;) {
      if (i >= this.src.length) return invalid(this.line(pos));
      if (this.src[i] === "'") {
        if (this.src[i + 1] !== "'") return [out, i + 1];
        i++;
      }
      out += this.src[i++];
    }
  }

  /** A flow mapping key: quoted, or plain up to `:` followed by a space, a flow mark or the end. */
  private key(pos: number): [string, number] {
    pos = this.skip(pos);
    if (this.src[pos] === '"' || this.src[pos] === "'") return this.quoted(pos);
    let end = pos;
    while (end < this.src.length && !/[,{}[\]]/.test(this.src[end]) && !(this.src[end] === ':' && (end + 1 >= this.src.length || /[\s,}\]]/.test(this.src[end + 1])))) end++;
    const k = this.src.slice(pos, end).trim();
    if (!k) return invalid(this.line(pos));
    if (/^[&*!]/.test(k)) return refused(this.line(pos));
    if (/^[|>%@`#?-]/.test(k) || k.includes('\n')) return invalid(this.line(pos));
    return [k, end];
  }

  /** The value at `pos` inside a flow collection (`{...}`, `[...]`, quoted or plain); a plain one ends at `,` `]` `}`. */
  value(pos: number, depth: number): [YamlValue, number] {
    pos = this.skip(pos);
    if (depth > MAX_DEPTH) return invalid(this.line(pos));
    const c = this.src[pos];
    if (c === '"' || c === "'") return this.quoted(pos);
    if (c !== '{' && c !== '[') {
      let end = pos;
      while (end < this.src.length && !/[,\]}]/.test(this.src[end])) end++;
      const raw = this.src.slice(pos, end).trim();
      if (raw.includes('\n')) return invalid(this.line(pos));
      return [plain(raw, this.line(pos)), end];
    }
    const close = c === '{' ? '}' : ']';
    const map: YamlMap = {};
    const list: YamlValue[] = [];
    pos = this.skip(pos + 1);
    if (this.src[pos] === close) return [c === '{' ? map : list, pos + 1];
    for (;;) {
      if (c === '{') {
        const keyAt = this.skip(pos);
        const [k, afterKey] = this.key(pos);
        if (RESERVED.has(k)) return refused(this.line(keyAt));
        pos = this.skip(afterKey);
        if (this.src[pos] !== ':') return invalid(this.line(pos));
        if (Object.hasOwn(map, k)) return invalid(this.line(keyAt));
        [map[k], pos] = this.value(pos + 1, depth + 1);
      } else {
        let v: YamlValue;
        [v, pos] = this.value(pos, depth + 1);
        list.push(v);
      }
      pos = this.skip(pos);
      if (this.src[pos] === ',') {
        pos = this.skip(pos + 1);
        if (this.src[pos] === close) return [c === '{' ? map : list, pos + 1];
        continue;
      }
      if (this.src[pos] === close) return [c === '{' ? map : list, pos + 1];
      return invalid(this.line(pos));
    }
  }
}

interface Ln {
  /** 1-based source line. */
  n: number;
  indent: number;
  /** The indent holds a tab: fine on a continuation line of a flow collection, never as block indentation. */
  tab?: boolean;
  /** The content after the indent, comment and trailing space removed. */
  text: string;
}

/** The content lines: blank and comment-only lines dropped, tabs in the indent refused, one leading `---` allowed. */
function lines(text: string): Ln[] {
  const out: Ln[] = [];
  let marked = false;
  text.split(/\r\n|\n|\r/).forEach((raw, i) => {
    const n = i + 1;
    const lead = /^[ \t]*/.exec(raw)![0];
    const body = stripComment(raw.slice(lead.length)).trimEnd();
    if (body === '') return;
    if (lead === '') {
      if (body === '---') {
        // A second marker, or one after content, starts another document.
        if (marked || out.length) refused(n);
        marked = true;
        return;
      }
      if (body === '...' || body.startsWith('--- ') || body[0] === '%') refused(n);
    }
    out.push({ n, indent: lead.length, text: body, ...(lead.includes('\t') ? { tab: true } : {}) });
  });
  return out;
}

const isSeq = (t: string) => t === '-' || t.startsWith('- ');

/** A `key: rest` entry at the start of `text`, or undefined when `text` is not one. */
function splitKey(text: string, n: number): { key: string; rest: string } | undefined {
  const c = text[0];
  if (c === '"' || c === "'") {
    const sc = new Scan(text, [{ at: 0, n }]);
    const [key, end] = sc.quoted(0);
    const at = sc.skip(end);
    return text[at] === ':' && (at + 1 >= text.length || space(text[at + 1])) ? { key, rest: text.slice(at + 1).trim() } : undefined;
  }
  if (c === '{' || c === '[') return undefined;
  let at = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ':' && (i + 1 === text.length || text[i + 1] === ' ')) {
      at = i;
      break;
    }
  }
  if (at < 0) return undefined;
  const key = text.slice(0, at).trimEnd();
  if (!key) return invalid(n);
  if (/^[&*!]/.test(key)) return refused(n);
  if (/^(?:[|>%@`#]|\?(?:\s|$)|-(?:\s|$))/.test(key)) return invalid(n);
  return { key, rest: text.slice(at + 1).trim() };
}

/** The block-structure reader: mappings and sequences by indent, scalars and flow collections as values. */
class Block {
  private i = 0;

  constructor(private readonly ls: Ln[]) {}

  top(): YamlMap {
    const first = this.ls[0];
    if (first.tab) invalid(first.n);
    const v = this.node(first.indent, 0);
    if (this.i < this.ls.length) invalid(this.ls[this.i].n);
    if (!isMap(v)) invalid(first.n);
    return v as YamlMap;
  }

  private node(indent: number, depth: number): YamlValue {
    const ln = this.ls[this.i];
    if (ln.tab || depth > MAX_DEPTH) return invalid(ln.n);
    if (isSeq(ln.text)) return this.seq(indent, depth);
    if (ln.text[0] === '{' || ln.text[0] === '[') {
      this.i++;
      return this.flow(ln.text, ln);
    }
    return this.map(indent, depth);
  }

  private map(indent: number, depth: number): YamlMap {
    const out: YamlMap = {};
    while (this.i < this.ls.length) {
      const ln = this.ls[this.i];
      if (ln.tab) invalid(ln.n);
      if (ln.indent < indent) break;
      if (ln.indent > indent || isSeq(ln.text)) invalid(ln.n);
      const entry = splitKey(ln.text, ln.n);
      if (!entry) return invalid(ln.n);
      if (RESERVED.has(entry.key)) refused(ln.n);
      if (Object.hasOwn(out, entry.key)) invalid(ln.n);
      this.i++;
      if (entry.rest !== '') {
        out[entry.key] = this.inline(entry.rest, ln);
        continue;
      }
      const next = this.ls[this.i];
      if (next && next.indent > indent) out[entry.key] = this.node(next.indent, depth + 1);
      // A sequence may sit at the same indent as its key.
      else if (next && next.indent === indent && isSeq(next.text)) out[entry.key] = this.seq(indent, depth + 1);
      else out[entry.key] = null;
    }
    return out;
  }

  private seq(indent: number, depth: number): YamlValue[] {
    const out: YamlValue[] = [];
    while (this.i < this.ls.length) {
      const ln = this.ls[this.i];
      if (ln.tab) invalid(ln.n);
      if (ln.indent < indent) break;
      if (ln.indent > indent) invalid(ln.n);
      if (!isSeq(ln.text)) break;
      const after = ln.text.slice(1);
      const rest = after.trimStart();
      if (rest === '') {
        this.i++;
        const next = this.ls[this.i];
        out.push(next && next.indent > indent ? this.node(next.indent, depth + 1) : null);
      } else if (isSeq(rest) || splitKey(rest, ln.n)) {
        // `- key: value` or `- - item`: the rest of the line is a nested block whose column is where `rest` starts.
        const at = indent + 1 + (after.length - rest.length);
        this.ls[this.i] = { n: ln.n, indent: at, text: rest };
        out.push(this.node(at, depth + 1));
      } else {
        this.i++;
        out.push(this.inline(rest, ln));
      }
    }
    return out;
  }

  /** The value written after `key:` or `- ` on one line: a flow collection, a quoted or a plain scalar. */
  private inline(rest: string, ln: Ln): YamlValue {
    const c = rest[0];
    if (c === '{' || c === '[') return this.flow(rest, ln);
    if (c === '&' || c === '*' || c === '!') return refused(ln.n);
    if (c === '|' || c === '>') return invalid(ln.n);
    if (c === '"' || c === "'") {
      const [s, end] = new Scan(rest, [{ at: 0, n: ln.n }]).quoted(0);
      return rest.slice(end).trim() === '' ? s : invalid(ln.n);
    }
    return plain(rest, ln.n);
  }

  /** A flow collection that starts with `first` on `ln` and may run over the next lines. */
  private flow(first: string, ln: Ln): YamlValue {
    let src = first;
    const starts = [{ at: 0, n: ln.n }];
    const ends = new FlowEnd();
    let end = ends.scan(src);
    while (end < 0) {
      const next = this.ls[this.i++];
      if (!next) return invalid(ln.n);
      src += '\n';
      starts.push({ at: src.length, n: next.n });
      src += next.text;
      end = ends.scan(src);
    }
    const sc = new Scan(src, starts);
    const [v, at] = sc.value(0, 0);
    if (at !== end + 1) return invalid(sc.line(at));
    if (src.slice(end + 1).trim() !== '') return invalid(sc.line(end + 1));
    return v;
  }
}

/**
 * The textarea YAML of the action editor's data field (plan 2.1.2, P6-CHO-24 A, D-10): JSON, flow mappings and block
 * mappings with nested mappings and sequences, plain scalars (numbers, `true`, `false`, `null`, strings) and quoted
 * strings. Anchors, aliases, tags, several documents and the keys `__proto__`, `constructor` and `prototype` are
 * refused, as are block scalars and multi-line plain scalars; at most {@link YAML_MAX_LENGTH} characters. Nothing is
 * evaluated: the result holds plain JSON values only. Moved and extended from Liquid Home 0.6 `src/editor/yaml.ts`.
 * Empty text is an empty mapping.
 */
export function parseYamlMap(text: string): YamlParseResult {
  const fail = (kind: YamlFailureKind, line: number): YamlParseResult => ({ ok: false, line, message: MESSAGES[kind], kind });
  if (text.length > YAML_MAX_LENGTH) return fail('tooLong', 1);
  try {
    const ls = lines(text);
    return { ok: true, value: ls.length ? new Block(ls).top() : {} };
  } catch (e) {
    if (e instanceof Fail) return fail(e.kind, e.line);
    throw e;
  }
}

/** A scalar or key: quoted when the plain form would read back as something else, or holds a control character. */
function scalar(v: string | number | boolean | null): string {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null';
  if (typeof v !== 'string') return String(v);
  let safe =
    v !== '' &&
    v === v.trim() &&
    !/[:#{}[\],&*!|>'"%@`\\?]/.test(v) &&
    // eslint-disable-next-line no-control-regex
    !/[\x00-\x1f\x7f\u0085\u2028\u2029]/.test(v) &&
    !v.startsWith('-');
  if (safe) {
    try {
      safe = plain(v, 1) === v;
    } catch {
      safe = false;
    }
  }
  return safe ? v : JSON.stringify(v);
}

/** The lines of a mapping at `indent` spaces. */
function blockMap(map: YamlMap, indent: number): string[] {
  const pad = ' '.repeat(indent);
  const out: string[] = [];
  for (const k of Object.keys(map)) {
    const v = map[k];
    if (Array.isArray(v)) {
      if (v.length) out.push(`${pad}${scalar(k)}:`, ...blockSeq(v, indent + 2));
      else out.push(`${pad}${scalar(k)}: []`);
    } else if (isMap(v)) {
      if (Object.keys(v).length) out.push(`${pad}${scalar(k)}:`, ...blockMap(v, indent + 2));
      else out.push(`${pad}${scalar(k)}: {}`);
    } else out.push(`${pad}${scalar(k)}: ${scalar(v)}`);
  }
  return out;
}

/** The lines of a sequence at `indent` spaces; a mapping or sequence item starts on the dash line. */
function blockSeq(list: YamlValue[], indent: number): string[] {
  const pad = ' '.repeat(indent);
  const out: string[] = [];
  for (const v of list) {
    if (Array.isArray(v) && v.length) {
      const sub = blockSeq(v, indent + 2);
      out.push(`${pad}- ${sub[0].slice(indent + 2)}`, ...sub.slice(1));
    } else if (isMap(v) && Object.keys(v).length) {
      const sub = blockMap(v, indent + 2);
      out.push(`${pad}- ${sub[0].slice(indent + 2)}`, ...sub.slice(1));
    } else if (Array.isArray(v)) out.push(`${pad}- []`);
    else if (isMap(v)) out.push(`${pad}- {}`);
    else out.push(`${pad}- ${scalar(v)}`);
  }
  return out;
}

/** The mapping in block form for the textarea, which parseYamlMap() reads back to the same value; `''` for an empty one. */
export function dumpYaml(map: YamlMap): string {
  return blockMap(map, 0).join('\n');
}

function flow(v: YamlValue): string {
  if (Array.isArray(v)) return `[${v.map(flow).join(', ')}]`;
  if (isMap(v)) {
    const keys = Object.keys(v);
    return keys.length ? `{ ${keys.map((k) => `${scalar(k)}: ${flow(v[k])}`).join(', ')} }` : '{}';
  }
  return scalar(v);
}

/** The mapping as one line (Liquid Home 0.6's form, kept for compatibility): `brightness_pct: 100` for one plain key, else a flow mapping; `''` for an empty one. */
export function dumpFlowYaml(map: YamlMap): string {
  const keys = Object.keys(map);
  if (!keys.length) return '';
  if (keys.length === 1) {
    const v = map[keys[0]];
    if (!isMap(v) && !Array.isArray(v)) return `${scalar(keys[0])}: ${scalar(v)}`;
  }
  return flow(map);
}
