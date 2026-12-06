/** A code as HA's websocket errors carry it (`not_found`, `home_assistant_error`): short, lower case, digits, underscores. */
const CODE = /^[a-z0-9_]{1,64}$/;
/** The same shape for an Error's name, any case (`TypeError`): a custom name with spaces or over 64 characters is not logged. */
const NAME = /^[a-z0-9_]{1,64}$/i;

/**
 * A loggable code for a caught error (plan 2.1.4, the logging fix, D-21): `err.code` when it is a string matching
 * `^[a-z0-9_]{1,64}$`, else `err.name` for an Error when it has that shape in any case, else `'unknown'`. Never the error's message, data or stack, so a
 * console line built from it carries no service data or error text.
 */
export function errorCode(err: unknown): string {
  if (err && typeof err === 'object') {
    let code: unknown;
    try {
      code = (err as { code?: unknown }).code;
    } catch {
      // A throwing getter has no code to give.
    }
    if (typeof code === 'string' && CODE.test(code)) return code;
  }
  return err instanceof Error && typeof err.name === 'string' && NAME.test(err.name) ? err.name : 'unknown';
}
