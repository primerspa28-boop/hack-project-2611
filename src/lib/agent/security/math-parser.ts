/**
 * Pure TypeScript recursive-descent arithmetic evaluator supporting +, -, *, /, %,
 * parentheses, unary +/-, and decimal numbers only. Never invokes eval or Function.
 */

type Token =
  | { type: "number"; value: number }
  | { type: "operator"; value: "+" | "-" | "*" | "/" | "%" }
  | { type: "lparen" }
  | { type: "rparen" };

const MAX_EXPRESSION_LENGTH = 512;
const MAX_PARSER_DEPTH = 64;

function guardParserDepth(depth: number): void {
  if (depth > MAX_PARSER_DEPTH) {
    throw new Error("Expression exceeds maximum nesting depth.");
  }
}

function readNumericToken(expr: string, startIndex: number): { token: Token; nextIndex: number } {
  let i = startIndex;
  let numStr = "";
  let dotCount = 0;

  while (i < expr.length) {
    const cur = expr.charAt(i);
    if (cur >= "0" && cur <= "9") {
      numStr += cur;
      i += 1;
    } else if (cur === ".") {
      dotCount += 1;
      if (dotCount > 1) {
        throw new Error(`Invalid numeric literal near "${numStr}."`);
      }
      numStr += cur;
      i += 1;
    } else {
      break;
    }
  }

  if (numStr === "." || numStr.endsWith(".")) {
    throw new Error(`Malformed decimal number "${numStr}"`);
  }

  const value = Number(numStr);
  if (!Number.isFinite(value)) {
    throw new Error(`Numeric literal out of range: "${numStr}"`);
  }

  return { token: { type: "number", value }, nextIndex: i };
}

function tokenizeArithmetic(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr.charAt(i);
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }

    if ((ch >= "0" && ch <= "9") || ch === ".") {
      const { token, nextIndex } = readNumericToken(expr, i);
      tokens.push(token);
      i = nextIndex;
      continue;
    }

    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%") {
      tokens.push({ type: "operator", value: ch });
      i += 1;
      continue;
    }

    if (ch === "(" || ch === ")") {
      tokens.push({ type: ch === "(" ? "lparen" : "rparen" });
      i += 1;
      continue;
    }

    throw new Error(`Disallowed character "${ch}" in arithmetic expression.`);
  }

  return tokens;
}

/**
 * Evaluates a validated arithmetic expression via deterministic recursive descent.
 */
export function safeEvaluateExpression(expr: string): number {
  if (typeof expr !== "string") {
    throw new Error("Expression must be a string.");
  }

  const trimmed = expr.trim();
  if (!trimmed) {
    throw new Error("Expression cannot be empty.");
  }
  if (trimmed.length > MAX_EXPRESSION_LENGTH) {
    throw new Error(`Expression exceeds maximum length of ${MAX_EXPRESSION_LENGTH} characters.`);
  }

  const tokens = tokenizeArithmetic(trimmed);
  let cursor = 0;

  const peek = (): Token | undefined => tokens[cursor];
  const advance = (): Token | undefined => {
    const current = tokens[cursor];
    cursor += 1;
    return current;
  };

  function parseExpression(depth: number): number {
    guardParserDepth(depth);
    let left = parseTerm(depth + 1);

    while (true) {
      const next = peek();
      if (next?.type === "operator" && (next.value === "+" || next.value === "-")) {
        advance();
        const right = parseTerm(depth + 1);
        left = next.value === "+" ? left + right : left - right;
      } else {
        break;
      }
    }

    return left;
  }

  function parseTerm(depth: number): number {
    guardParserDepth(depth);
    let left = parseUnary(depth + 1);

    while (true) {
      const next = peek();
      if (
        next?.type === "operator" &&
        (next.value === "*" || next.value === "/" || next.value === "%")
      ) {
        advance();
        const right = parseUnary(depth + 1);
        if (next.value === "*") {
          left *= right;
        } else if (next.value === "/") {
          if (right === 0) throw new Error("Division by zero is not allowed.");
          left /= right;
        } else {
          if (right === 0) throw new Error("Modulo by zero is not allowed.");
          left %= right;
        }
      } else {
        break;
      }
    }

    return left;
  }

  function parseUnary(depth: number): number {
    guardParserDepth(depth);
    const next = peek();
    if (next?.type === "operator" && (next.value === "+" || next.value === "-")) {
      advance();
      const operand = parseUnary(depth + 1);
      return next.value === "-" ? -operand : operand;
    }
    return parsePrimary(depth + 1);
  }

  function parsePrimary(depth: number): number {
    guardParserDepth(depth);
    const next = peek();
    if (!next) {
      throw new Error('Unexpected end of expression; expected number or "(".');
    }

    if (next.type === "number") {
      advance();
      return next.value;
    }

    if (next.type === "lparen") {
      advance();
      const inner = parseExpression(depth + 1);
      const closing = peek();
      if (closing?.type !== "rparen") {
        throw new Error('Missing closing parenthesis ")".');
      }
      advance();
      return inner;
    }

    throw new Error(`Unexpected token "${next.type}" in expression.`);
  }

  const result = parseExpression(0);
  if (cursor < tokens.length) {
    throw new Error("Unexpected trailing tokens in arithmetic expression.");
  }
  if (!Number.isFinite(result)) {
    throw new Error("Evaluation resulted in a non-finite number.");
  }

  return result;
}
