/**
 * Tiny, safe arithmetic evaluator (no eval / Function).
 * Supports + - * / % ^, parentheses, unary minus, decimals and a few functions.
 */
const FUNCS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  ln: Math.log,
  log: Math.log10,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  round: Math.round,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E };

type Token = { kind: "num"; value: number } | { kind: "op"; value: string } | { kind: "id"; value: string };

function tokenize(src: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) {
      i++;
    } else if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9._]/.test(src[j]!)) j++;
      const raw = src.slice(i, j).replaceAll("_", "");
      const value = Number(raw);
      if (Number.isNaN(value)) throw new Error(`Invalid number "${raw}"`);
      tokens.push({ kind: "num", value });
      i = j;
    } else if (/[a-z]/i.test(c)) {
      let j = i;
      while (j < src.length && /[a-z]/i.test(src[j]!)) j++;
      tokens.push({ kind: "id", value: src.slice(i, j).toLowerCase() });
      i = j;
    } else if ("+-*/%^()".includes(c)) {
      tokens.push({ kind: "op", value: c });
      i++;
    } else {
      throw new Error(`Unexpected character "${c}"`);
    }
  }
  return tokens;
}

export function evaluate(expression: string): number {
  if (expression.length > 500) throw new Error("Expression too long");
  const tokens = tokenize(expression);
  let pos = 0;
  const peek = () => tokens[pos];
  const eat = (value?: string) => {
    const t = tokens[pos];
    if (!t || (value !== undefined && t.value !== value)) {
      throw new Error(`Expected "${value ?? "token"}"`);
    }
    pos++;
    return t;
  };

  // expr := term (('+'|'-') term)*
  const expr = (): number => {
    let v = term();
    while (peek()?.kind === "op" && (peek()!.value === "+" || peek()!.value === "-")) {
      v = eat().value === "+" ? v + term() : v - term();
    }
    return v;
  };
  // term := power (('*'|'/'|'%') power)*
  const term = (): number => {
    let v = power();
    while (peek()?.kind === "op" && "*/%".includes(String(peek()!.value))) {
      const op = eat().value;
      const r = power();
      if ((op === "/" || op === "%") && r === 0) throw new Error("Division by zero");
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  };
  // power := unary ('^' power)?   (right associative)
  const power = (): number => {
    const base = unary();
    if (peek()?.kind === "op" && peek()!.value === "^") {
      eat("^");
      return base ** power();
    }
    return base;
  };
  const unary = (): number => {
    if (peek()?.kind === "op" && peek()!.value === "-") {
      eat("-");
      return -unary();
    }
    if (peek()?.kind === "op" && peek()!.value === "+") {
      eat("+");
      return unary();
    }
    return primary();
  };
  const primary = (): number => {
    const t = peek();
    if (!t) throw new Error("Unexpected end of expression");
    if (t.kind === "num") {
      pos++;
      return t.value;
    }
    if (t.kind === "id") {
      pos++;
      const name = t.value;
      if (name in CONSTS) return CONSTS[name]!;
      const fn = FUNCS[name];
      if (!fn) throw new Error(`Unknown identifier "${name}"`);
      eat("(");
      const arg = expr();
      eat(")");
      return fn(arg);
    }
    if (t.value === "(") {
      eat("(");
      const v = expr();
      eat(")");
      return v;
    }
    throw new Error(`Unexpected "${t.value}"`);
  };

  const result = expr();
  if (pos !== tokens.length) throw new Error(`Unexpected "${tokens[pos]!.value}"`);
  if (!Number.isFinite(result)) throw new Error("Result is not a finite number");
  return result;
}
