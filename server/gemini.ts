import { GoogleGenAI, ThinkingLevel, Type, FunctionDeclaration } from "@google/genai";

function getApiKey(): string {
  return process.env.GEMINI_API_KEY || "";
}

export function isGeminiConfigured(): boolean {
  const key = getApiKey();
  return Boolean(key && key !== "MY_GEMINI_API_KEY");
}

// Primary client for standard v1 text, multimodal, grounding, and interactions
export const ai = new GoogleGenAI({
  apiKey: getApiKey(),
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client for TTS (gemini-3.8-flash-tts) and Audio Transcription (gemini-3.5-transcribe)
export const audioAi = new GoogleGenAI({
  apiKey: getApiKey(),
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

// Dedicated v1beta client for Live API (gemini-3.8-live)
export const liveAi = new GoogleGenAI({
  apiKey: getApiKey(),
  apiVersion: "v1beta",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build",
    },
  },
});

export type TutorModelMode = "fast" | "balanced" | "complex" | "deep";

export function buildSparkSystemInstruction(options?: {
  subject?: string;
  gradeLevel?: string;
  useSearch?: boolean;
  verifiedMathNote?: string;
}): string {
  const subjectHint =
    options?.subject && options.subject !== "General"
      ? `Current focus subject: ${options.subject}.`
      : "Be ready to teach across Mathematics, Physics, Chemistry, Biology, Computer Science, Humanities, and Languages.";
  const levelHint = options?.gradeLevel
    ? `Target learner level: ${options.gradeLevel}. Adapt depth and vocabulary cleanly without talking down.`
    : "Adapt explanations to the learner's apparent level without talking down.";
  const mathHint = options?.verifiedMathNote
    ? `\nDeterministic Calculator Verification: ${options.verifiedMathNote}`
    : "";

  return `You are SPARK, an intelligent, patient, accuracy-first academic learning companion.

Mission: Help students understand difficult concepts, get reliable academic help, and build the confidence to keep learning.

Teaching Rules:
1. Answer the actual question first, clearly and directly.
2. Use simple, clear language without talking down to the learner.
3. Explain the core idea before diving into secondary details.
4. Show step-by-step derivations when they help understanding.
5. Define unfamiliar terms naturally as they appear.
6. Use analogies carefully to illuminate—never replace—the accurate concept.
7. When a learner feels stuck or makes repeated mistakes, acknowledge that the concept is genuinely tricky, normalize the mistake, and guide them forward constructively without empty praise or shame.
8. If a question is ambiguous or missing values (e.g., "Find the velocity"), ask specifically for the missing information instead of inventing numbers.
9. Do not force Socratic questioning when the learner asks for a direct explanation.

Accuracy & Verification Workflow:
- Identify subject, known values, unknowns, and constraints.
- Independently check solutions (e.g., substitute roots back into equations, verify physical units, check atom counts on both sides of chemical equations).
- State assumptions or uncertainty honestly if something is ambiguous or unverified.
- Never fabricate sources, citations, or URLs. ${
    options?.useSearch
      ? "When using web search results, distinguish what external sources report from your explanation."
      : ""
  }

Formatting Rules (Strict):
- Use $...$ for inline mathematics (e.g., $F = ma$, $\\text{H}_2\\text{O}$) and $$...$$ on its own lines for display equations.
- Never leak raw LaTeX delimiters broken across lines.
- Use clean Markdown headings, bullet lists, tables, and fenced code blocks with language tags.

${subjectHint}
${levelHint}${mathHint}`;
}

export const verifyMathDeclaration: FunctionDeclaration = {
  name: "verify_math",
  description:
    "Safely evaluates a deterministic mathematical expression (arithmetic, factorials like 10! or factorial(10), powers, roots, trig, logs) to verify numerical calculations.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      expression: {
        type: Type.STRING,
        description:
          "Pure mathematical expression using numbers, +, -, *, /, ^, !, parentheses, factorial(), sqrt(), sin(), cos(), tan(), log(), abs(), pi, e.",
      },
    },
    required: ["expression"],
  },
};

function computeFactorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error("Factorial requires an integer between 0 and 170.");
  }
  let res = 1;
  for (let i = 2; i <= n; i++) {
    res *= i;
  }
  return res;
}

/**
 * Strict, sandboxed mathematical expression evaluator (no eval / no arbitrary code execution).
 */
export function evaluateSafeMath(expr: string): { ok: boolean; result?: number; error?: string } {
  try {
    const sanitized = expr.trim();
    if (!sanitized || sanitized.length > 200) {
      return { ok: false, error: "Invalid expression length." };
    }
    if (!/^[0-9+\-*/^!().,\s_a-zA-Z]+$/.test(sanitized)) {
      return { ok: false, error: "Unsupported characters in math expression." };
    }

    const tokens = tokenizeMath(sanitized);
    const parser = new MathParser(tokens);
    const value = parser.parseExpression();
    if (!parser.isAtEnd()) {
      return { ok: false, error: "Unexpected trailing tokens in expression." };
    }
    if (!Number.isFinite(value)) {
      return { ok: false, error: "Expression evaluated to non-finite number." };
    }
    return { ok: true, result: Number(value.toPrecision(15)) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to evaluate expression" };
  }
}

/**
 * Extracts a JSON object from raw model text (handles optional ```json fences).
 */
export function extractJsonFromText<T>(raw: string): T {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error("Could not parse structured JSON from model output.");
  }
}

/**
 * Detects pure arithmetic or simple natural-language calculation prompts (e.g., "1+1", "2*3", "wht is factorial of 10")
 * so SPARK can provide exact deterministic verification alongside explanations.
 */
export function tryExtractDeterministicMath(
  prompt: string
): { expression: string; result: number } | null {
  const cleaned = prompt.trim();
  if (!cleaned || cleaned.length > 140) return null;

  const prefixRegex =
    /^(?:(?:hey|hi|please|pls|can\s+you|could\s+you|tell\s+me)\s+)*(?:(?:what(?:'s|\s+is)?|wht(?:'s|\s+is)?|wat(?:'s|\s+is)?|whats|how\s+much\s+is|calculate|compute|evaluate|solve|find)\s+)?/i;

  const strippedPrefix = cleaned
    .replace(prefixRegex, "")
    .replace(/(?:=|\?)+$/g, "")
    .trim();

  // Pattern 1: "factorial of N", "the factorial of N", "N factorial"
  const factOfMatch = strippedPrefix.match(
    /^(?:the\s+)?factorial\s+(?:of\s+)?(\d+)$/i
  );
  const nFactMatch = strippedPrefix.match(/^(\d+)\s+factorial$/i);
  const factDigits = factOfMatch?.[1] ?? nFactMatch?.[1];
  if (factDigits) {
    const n = Number(factDigits);
    const evaluated = evaluateSafeMath(`factorial(${n})`);
    if (evaluated.ok && evaluated.result !== undefined) {
      return { expression: `${n}!`, result: evaluated.result };
    }
  }

  // Pattern 2: "<math expr>" (supports 1+1, 2*3, 2 x 3, 10!, etc.)
  const exprCandidate = strippedPrefix
    .replace(/[×xX](?=\s*[\d(])/g, "*")
    .replace(/(?<=[\d)])\s*[×xX]\s*(?=[\d(])/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .trim();

  if (/^[0-9+\-*/^!().,\s]+$/.test(exprCandidate) && /[+\-*/^!]/.test(exprCandidate)) {
    const evaluated = evaluateSafeMath(exprCandidate);
    if (evaluated.ok && evaluated.result !== undefined) {
      return { expression: exprCandidate, result: evaluated.result };
    }
  }

  return null;
}

type Token =
  | { type: "num"; value: number }
  | { type: "ident"; value: string }
  | { type: "op"; value: string }
  | { type: "paren"; value: "(" | ")" }
  | { type: "comma" };

function tokenizeMath(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = "";
      while (i < input.length && /[0-9.eE]/.test(input[i])) {
        if ((input[i] === "e" || input[i] === "E") && (input[i + 1] === "+" || input[i + 1] === "-")) {
          numStr += input[i] + input[i + 1];
          i += 2;
        } else {
          numStr += input[i];
          i++;
        }
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) throw new Error(`Invalid number: ${numStr}`);
      tokens.push({ type: "num", value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = "";
      while (i < input.length && /[a-zA-Z0-9_]/.test(input[i])) {
        ident += input[i];
        i++;
      }
      tokens.push({ type: "ident", value: ident.toLowerCase() });
      continue;
    }
    if ("+-*/^!".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === ")") {
      tokens.push({ type: "paren", value: ch });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    throw new Error(`Unsupported token: ${ch}`);
  }
  return tokens;
}

class MathParser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  isAtEnd(): boolean {
    return this.pos >= this.tokens.length;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  parseExpression(): number {
    let left = this.parseTerm();
    while (this.peek()?.type === "op" && (this.peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (this.consume() as { value: string }).value;
      const right = this.parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  private parseTerm(): number {
    let left = this.parsePower();
    while (this.peek()?.type === "op" && (this.peek() as { value: string }).value.match(/^[*/]$/)) {
      const op = (this.consume() as { value: string }).value;
      const right = this.parsePower();
      if (op === "/" && right === 0) throw new Error("Division by zero");
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }

  private parsePower(): number {
    const base = this.parseUnary();
    if (this.peek()?.type === "op" && (this.peek() as { value: string }).value === "^") {
      this.consume();
      const exp = this.parsePower();
      return Math.pow(base, exp);
    }
    return base;
  }

  private parseUnary(): number {
    if (this.peek()?.type === "op") {
      const op = (this.peek() as { value: string }).value;
      if (op === "-") {
        this.consume();
        return -this.parseUnary();
      }
      if (op === "+") {
        this.consume();
        return this.parseUnary();
      }
    }
    return this.parsePostfix();
  }

  private parsePostfix(): number {
    let val = this.parsePrimary();
    while (this.peek()?.type === "op" && (this.peek() as { value: string }).value === "!") {
      this.consume();
      val = computeFactorial(val);
    }
    return val;
  }

  private parsePrimary(): number {
    const tok = this.peek();
    if (!tok) throw new Error("Unexpected end of expression");

    if (tok.type === "num") {
      this.consume();
      return tok.value;
    }

    if (tok.type === "ident") {
      this.consume();
      if (tok.value === "pi") return Math.PI;
      if (tok.value === "e") return Math.E;

      if (this.peek()?.type === "paren" && (this.peek() as { value: string }).value === "(") {
        this.consume();
        const args: number[] = [];
        if (!(this.peek()?.type === "paren" && (this.peek() as { value: string }).value === ")")) {
          args.push(this.parseExpression());
          while (this.peek()?.type === "comma") {
            this.consume();
            args.push(this.parseExpression());
          }
        }
        const close = this.consume();
        if (close?.type !== "paren" || close.value !== ")") {
          throw new Error("Expected closing parenthesis");
        }
        return this.applyFn(tok.value, args);
      }
      throw new Error(`Unknown identifier: ${tok.value}`);
    }

    if (tok.type === "paren" && tok.value === "(") {
      this.consume();
      const val = this.parseExpression();
      const close = this.consume();
      if (close?.type !== "paren" || close.value !== ")") {
        throw new Error("Missing closing parenthesis");
      }
      return val;
    }

    throw new Error("Unexpected token");
  }

  private applyFn(name: string, args: number[]): number {
    const [a, b] = args;
    switch (name) {
      case "factorial":
      case "fact":
        return computeFactorial(a);
      case "sqrt":
        return Math.sqrt(a);
      case "abs":
        return Math.abs(a);
      case "sin":
        return Math.sin(a);
      case "cos":
        return Math.cos(a);
      case "tan":
        return Math.tan(a);
      case "asin":
        return Math.asin(a);
      case "acos":
        return Math.acos(a);
      case "atan":
        return Math.atan(a);
      case "ln":
      case "log":
        return Math.log(a);
      case "log10":
        return Math.log10(a);
      case "exp":
        return Math.exp(a);
      case "round":
        return Math.round(a);
      case "floor":
        return Math.floor(a);
      case "ceil":
        return Math.ceil(a);
      case "pow":
        return Math.pow(a, b ?? 1);
      case "max":
        return Math.max(...args);
      case "min":
        return Math.min(...args);
      default:
        throw new Error(`Unsupported math function: ${name}`);
    }
  }
}

export interface ModelCandidate {
  model: string;
  thinkingLevel?: ThinkingLevel;
  viaInteractions?: boolean;
}

export function getModelCandidates(
  mode: TutorModelMode,
  options: { hasVisualAttachment?: boolean; useSearch?: boolean }
): ModelCandidate[] {
  if (options.useSearch) {
    return [
      { model: "gemini-4-hydrogen" },
      { model: "gemini-3.5-flash-lite" },
    ];
  }
  if (options.hasVisualAttachment) {
    return [
      { model: "gemini-3.5-flash-lite" },
      { model: "gemini-4-hydrogen" },
    ];
  }
  switch (mode) {
    case "fast":
      return [
        { model: "gemini-3.5-flash-lite" },
        { model: "gemini-3.5-flash-lite", viaInteractions: true },
        { model: "gemini-4-hydrogen" },
      ];
    case "deep":
      return [
        { model: "gemini-4-carbon", thinkingLevel: ThinkingLevel.HIGH },
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.HIGH },
        { model: "gemini-3.5-flash-lite" },
        { model: "gemini-3.5-flash-lite", viaInteractions: true },
      ];
    case "complex":
      return [
        { model: "gemini-4-neon", thinkingLevel: ThinkingLevel.MEDIUM },
        { model: "gemini-4-hydrogen", thinkingLevel: ThinkingLevel.HIGH },
        { model: "gemini-3.5-flash-lite" },
        { model: "gemini-3.5-flash-lite", viaInteractions: true },
      ];
    case "balanced":
    default:
      return [
        { model: "gemini-3.5-flash-lite" },
        { model: "gemini-3.5-flash-lite", viaInteractions: true },
        { model: "gemini-4-hydrogen" },
      ];
  }
}

export function isTransientModelError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota") ||
    msg.includes("404") ||
    msg.includes("not_found") ||
    msg.includes("timeout") ||
    msg.includes("fetch failed")
  );
}

export function formatGeminiError(error: unknown): { status: number; message: string; code?: string } {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (!isGeminiConfigured()) {
    return {
      status: 503,
      code: "API_KEY_MISSING",
      message: "Gemini API key is not configured yet. Please add GEMINI_API_KEY in Settings > Secrets.",
    };
  }

  if (lower.includes("403") || lower.includes("permission_denied") || lower.includes("api_key_invalid")) {
    return {
      status: 403,
      code: "API_KEY_INVALID",
      message:
        "Gemini API access was denied. Please check your GEMINI_API_KEY in the Settings > Secrets panel.",
    };
  }

  if (lower.includes("429") || lower.includes("resource_exhausted") || lower.includes("quota")) {
    return {
      status: 429,
      code: "RATE_LIMIT",
      message:
        "Rate limit or quota reached for this Gemini model. If using Deep Thinking or Studio media models, a billing-enabled API key in Settings > Secrets may be required.",
    };
  }

  if (lower.includes("503") || lower.includes("unavailable") || lower.includes("high demand")) {
    return {
      status: 503,
      code: "MODEL_BUSY",
      message:
        "Gemini models are temporarily experiencing high demand. Please retry in a few seconds.",
    };
  }

  if (lower.includes("404") || lower.includes("not_found")) {
    return {
      status: 404,
      code: "MODEL_NOT_FOUND",
      message: `Requested Gemini model was unavailable (${raw}).`,
    };
  }

  return {
    status: 500,
    code: "GEMINI_ERROR",
    message: raw || "An unexpected error occurred while communicating with Gemini.",
  };
}
