/**
 * Restricted arithmetic expression language for custom-tracker derived fields.
 *
 * Grammar (no property access, no assignment, no function definitions, no strings):
 *   expr   := term (('+' | '-') term)*
 *   term   := factor (('*' | '/' | '%') factor)*
 *   factor := unary ('^' factor)?
 *   unary  := '-' unary | primary
 *   primary:= NUMBER | IDENT | IDENT '(' args ')' | '(' expr ')'
 *
 * Identifiers resolve only to the provided variables. Only whitelisted math functions exist.
 * Never uses eval/Function — user input cannot execute JavaScript.
 */

type Token = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

const FUNCS: Record<string, (...args: number[]) => number> = {
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
  abs: (a = 0) => Math.abs(a),
  round: (a = 0, d = 0) => Math.round(a * 10 ** d) / 10 ** d,
  floor: (a = 0) => Math.floor(a),
  ceil: (a = 0) => Math.ceil(a),
  sqrt: (a = 0) => Math.sqrt(a),
  pct: (a = 0, b = 0) => (b === 0 ? NaN : (a / b) * 100),
  if: (c = 0, a = 0, b = 0) => (c ? a : b),
};

const MAX_LEN = 500;
const MAX_DEPTH = 40;

export class ExprError extends Error {}

function tokenize(src: string): Token[] {
  if (src.length > MAX_LEN) throw new ExprError('Expression is too long');
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j]!)) j++;
      const n = Number(src.slice(i, j));
      if (!Number.isFinite(n)) throw new ExprError(`Invalid number "${src.slice(i, j)}"`);
      out.push({ t: 'num', v: n });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j]!)) j++;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    if ('+-*/%^(),'.includes(c)) {
      out.push({ t: 'op', v: c });
      i++;
      continue;
    }
    throw new ExprError(`Unexpected character "${c}"`);
  }
  return out;
}

export function evaluate(src: string, vars: Record<string, number | null | undefined>): number {
  const tokens = tokenize(src);
  let pos = 0;
  let depth = 0;
  const peek = () => tokens[pos];
  const eat = (v?: string) => {
    const tok = tokens[pos];
    if (!tok || (v !== undefined && (tok.t !== 'op' || tok.v !== v))) throw new ExprError(v ? `Expected "${v}"` : 'Unexpected end');
    pos++;
    return tok;
  };
  const guard = () => {
    if (++depth > MAX_DEPTH) throw new ExprError('Expression is nested too deeply');
  };

  function expr(): number {
    guard();
    let v = term();
    for (let tok = peek(); tok?.t === 'op' && (tok.v === '+' || tok.v === '-'); tok = peek()) {
      pos++;
      v = tok.v === '+' ? v + term() : v - term();
    }
    depth--;
    return v;
  }
  function term(): number {
    let v = factor();
    for (let tok = peek(); tok?.t === 'op' && (tok.v === '*' || tok.v === '/' || tok.v === '%'); tok = peek()) {
      pos++;
      const r = factor();
      v = tok.v === '*' ? v * r : tok.v === '/' ? (r === 0 ? NaN : v / r) : r === 0 ? NaN : v % r;
    }
    return v;
  }
  function factor(): number {
    const base = unary();
    const tok = peek();
    if (tok?.t === 'op' && tok.v === '^') {
      pos++;
      guard();
      const exp = factor();
      depth--;
      return base ** exp;
    }
    return base;
  }
  function unary(): number {
    const tok = peek();
    if (tok?.t === 'op' && tok.v === '-') {
      pos++;
      guard();
      const v = -unary();
      depth--;
      return v;
    }
    return primary();
  }
  function primary(): number {
    const tok = eat();
    if (tok.t === 'num') return tok.v;
    if (tok.t === 'id') {
      const next = peek();
      if (next?.t === 'op' && next.v === '(') {
        const fn = Object.prototype.hasOwnProperty.call(FUNCS, tok.v.toLowerCase()) ? FUNCS[tok.v.toLowerCase()] : undefined;
        if (!fn) throw new ExprError(`Unknown function "${tok.v}"`);
        pos++;
        const args: number[] = [];
        if (!(peek()?.t === 'op' && (peek() as Token).v === ')')) {
          args.push(expr());
          while (peek()?.t === 'op' && (peek() as Token).v === ',') {
            pos++;
            args.push(expr());
          }
        }
        eat(')');
        if (args.length > 20) throw new ExprError('Too many arguments');
        return fn(...args);
      }
      if (!Object.prototype.hasOwnProperty.call(vars, tok.v)) throw new ExprError(`Unknown field "${tok.v}"`);
      const v = vars[tok.v];
      return typeof v === 'number' && Number.isFinite(v) ? v : NaN;
    }
    if (tok.v === '(') {
      const v = expr();
      eat(')');
      return v;
    }
    throw new ExprError(`Unexpected "${tok.v}"`);
  }

  const result = expr();
  if (pos < tokens.length) throw new ExprError(`Unexpected "${(tokens[pos] as Token).v}"`);
  return result;
}

/** Returns an error message, or null if the expression is valid for the given field keys. */
export function validateExpression(src: string, keys: string[]): string | null {
  try {
    evaluate(src, Object.fromEntries(keys.map((k) => [k, 1])));
    return null;
  } catch (e) {
    return e instanceof ExprError ? e.message : 'Invalid expression';
  }
}
