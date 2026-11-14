import { Frac, show, type Rng } from "./core";
import { evalExpr, isPrime } from "./verify";
import type { BuiltInGame } from "./catalog";

// Brain Arena question generators. Each one builds a question and its answer, and also says how
// to check that answer independently (`expr` is re-evaluated by verify.ts; `check` re-derives it
// another way). The engine throws away any question whose check fails and makes another.

export type Draft = {
  topic: string; // shown in analysis, e.g. "Two-digit × two-digit"
  skill: string; // the underlying maths skill / JEE concept
  text: string; // the question as shown
  answer: Frac | string; // a number, or the exact text of the right choice
  choices?: string[]; // fixed options (the question only makes sense as a choice)
  decimalOnly?: boolean; // "3/8 as a decimal": typing "3/8" back must not count
  explain: string;
  complexity: number; // 1 (instant) to 5 (multi-step)
  expr?: string; // machine form, evaluated independently
  check?: () => boolean; // another independent check
};

type Gen = (r: Rng, d: number) => Draft;

// ---------- helpers ----------
const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉" };
export const sup = (n: number | string) => String(n).split("").map((c) => SUP[c] ?? c).join("");
const sub = (n: number) => String(n).split("").map((c) => SUB[c] ?? c).join("");
const fr = (n: number, d: number) => `${n}⁄${d}`; // a fraction inside a question, with the fraction slash
// Readable number inside question text (thousands separators, real minus sign).
const N = (x: number | Frac) => show(x);
// Machine form → display form: * → ×, / → ÷, - → −, ^2 → ², (3/4) number literals stay as fractions.
function pretty(expr: string) {
  return expr
    .replace(/\((\d+)\/(\d+)\)(\^)?/g, (_, a, b, p) => (p ? `(#${a}⁄${b}#)^` : `#${a}⁄${b}#`)) // fraction literals; keep brackets before a power
    .replace(/\^\(?(-?\d+)\)?/g, (_, e) => sup(e))
    .replace(/\*/g, " × ")
    .replace(/\//g, " ÷ ")
    .replace(/(?<=[\d)\]²³#])\s*-\s*/g, " − ")
    .replace(/(?<=[\d)\]²³#])\s*\+\s*/g, " + ")
    .replace(/-/g, "−")
    .replace(/#/g, "")
    .replace(/(?<![\d.])(\d{4,})/g, (m) => Number(m).toLocaleString("en-IN"));
}
const fromExpr = (expr: string, extra: Omit<Draft, "text" | "answer" | "expr">): Draft => {
  const v = evalExpr(expr);
  return { ...extra, text: pretty(expr), answer: v, expr };
};
const divisorsOf = (n: number) => {
  const out: number[] = [];
  for (let k = 2; k <= Math.min(Math.abs(n), 99); k++) if (n % k === 0) out.push(k);
  return out;
};
const lcm = (a: number, b: number) => (a * b) / gcdN(a, b);
const gcdN = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcdN(b, a % b));
const neg = (n: number) => (n < 0 ? `(${n})` : `${n}`); // a negative number inside an expression
const term = (coef: number, v = "x") => (coef === 1 ? v : coef === -1 ? `−${v}` : `${coef < 0 ? "−" : ""}${Math.abs(coef)}${v}`);
const signed = (n: number) => (n === 0 ? "" : n < 0 ? ` − ${Math.abs(n)}` : ` + ${n}`);
// " + 3x", " − x", "" for a zero coefficient.
const signedTerm = (coef: number, v = "x") => (coef === 0 ? "" : `${coef < 0 ? " − " : " + "}${Math.abs(coef) === 1 ? "" : Math.abs(coef)}${v}`);

// ---------- 1. Speed Arithmetic ----------
const speed: Gen = (r, d) => {
  const kind = r.int(0, 3);
  if (d === 0) {
    if (kind === 0) { const a = r.int(2, 9), b = r.int(2, 9); return fromExpr(`${a}+${b}`, { topic: "Addition", skill: "Single-digit addition", explain: `${a} + ${b} = ${a + b}.`, complexity: 1 }); }
    if (kind === 1) { const a = r.int(6, 19), b = r.int(2, Math.min(9, a - 1)); return fromExpr(`${a}-${b}`, { topic: "Subtraction", skill: "Basic subtraction", explain: `${a} − ${b} = ${a - b}.`, complexity: 1 }); }
    const a = r.int(2, 9), b = r.int(2, 9);
    return fromExpr(`${a}*${b}`, { topic: "Multiplication", skill: "Times tables", explain: `${a} × ${b} = ${a * b}.`, complexity: 1 });
  }
  if (d === 1) {
    if (kind === 0) { const a = r.int(12, 89), b = r.int(12, 89); return fromExpr(`${a}+${b}`, { topic: "Two-digit addition", skill: "Addition with carry", explain: `Tens first: ${a - (a % 10)} + ${b - (b % 10)} = ${a - (a % 10) + b - (b % 10)}, then units: ${a % 10} + ${b % 10}. Total ${a + b}.`, complexity: 2 }); }
    if (kind === 1) { const a = r.int(40, 99), b = r.int(11, a - 5); return fromExpr(`${a}-${b}`, { topic: "Two-digit subtraction", skill: "Subtraction with borrowing", explain: `${a} − ${b} = ${a - b}.`, complexity: 2 }); }
    if (kind === 2) { const a = r.int(12, 49), b = r.int(3, 9); return fromExpr(`${a}*${b}`, { topic: "Two-digit × one-digit", skill: "Distributive multiplication", explain: `${a} × ${b} = ${a - (a % 10)} × ${b} + ${a % 10} × ${b} = ${(a - (a % 10)) * b} + ${(a % 10) * b} = ${a * b}.`, complexity: 2 }); }
    const b = r.int(3, 9), q = r.int(11, 30);
    return fromExpr(`${b * q}/${b}`, { topic: "Division", skill: "Exact division", explain: `${b} × ${q} = ${b * q}, so ${b * q} ÷ ${b} = ${q}.`, complexity: 2 });
  }
  if (d === 2) {
    if (kind === 0) { const a = r.int(120, 899), b = r.int(101, 899); return fromExpr(`${a}+${b}`, { topic: "Three-digit addition", skill: "Column addition", explain: `${a} + ${b} = ${a + b}.`, complexity: 2 }); }
    if (kind === 1) { const a = r.int(400, 999), b = r.int(101, a - 50); return fromExpr(`${a}-${b}`, { topic: "Three-digit subtraction", skill: "Column subtraction", explain: `${a} − ${b} = ${a - b}.`, complexity: 3 }); }
    if (kind === 2) { const a = r.int(12, 39), b = r.int(12, 39); return fromExpr(`${a}*${b}`, { topic: "Two-digit × two-digit", skill: "Two-digit multiplication", explain: `${a} × ${b} = ${a} × ${b - (b % 10)} + ${a} × ${b % 10} = ${a * (b - (b % 10))} + ${a * (b % 10)} = ${a * b}.`, complexity: 3 }); }
    const a = r.int(12, 25), b = r.int(3, 9), c = r.int(11, 99);
    const plus = r.chance(0.5);
    return fromExpr(`${a}*${b}${plus ? "+" : "-"}${c}`, { topic: "Multi-step", skill: "Order of operations", explain: `Multiply first: ${a} × ${b} = ${a * b}, then ${plus ? "+" : "−"} ${c} = ${plus ? a * b + c : a * b - c}.`, complexity: 3 });
  }
  if (kind === 0) { const a = r.int(102, 499), b = r.int(12, 49); return fromExpr(`${a}*${b}`, { topic: "Three-digit × two-digit", skill: "Long multiplication", explain: `${a} × ${b} = ${a} × ${b - (b % 10)} + ${a} × ${b % 10} = ${a * (b - (b % 10))} + ${a * (b % 10)} = ${a * b}.`, complexity: 5 }); }
  if (kind === 1) { const b = r.int(12, 39), q = r.int(12, 79); return fromExpr(`${b * q}/${b}`, { topic: "Long division", skill: "Division by a two-digit number", explain: `${b} × ${q} = ${b * q}, so the answer is ${q}.`, complexity: 4 }); }
  if (kind === 2) { const a = r.int(12, 29), b = r.int(11, 19), c = r.int(11, 25), e = r.int(3, 9); return fromExpr(`${a}*${b}-${c}*${e}`, { topic: "Mixed arithmetic", skill: "Order of operations", explain: `${a} × ${b} = ${a * b}; ${c} × ${e} = ${c * e}; ${a * b} − ${c * e} = ${a * b - c * e}.`, complexity: 4 }); }
  const a = r.int(14, 68), b = r.int(15, 77), c = r.int(3, 9);
  return fromExpr(`(${a}+${b})*${c}`, { topic: "Mixed arithmetic", skill: "Brackets first", explain: `${a} + ${b} = ${a + b}; × ${c} = ${(a + b) * c}.`, complexity: 4 });
};

// ---------- 2. Multiplication Master ----------
const multiply: Gen = (r, d) => {
  const kind = r.int(0, 3);
  if (d === 0) { const a = r.int(2, 12), b = r.int(2, 12); return fromExpr(`${a}*${b}`, { topic: "Tables 2–12", skill: "Times tables", explain: `${a} × ${b} = ${a * b}.`, complexity: 1 }); }
  if (d === 1) {
    if (kind <= 1) { const a = r.int(13, 30), b = r.int(2, 10); return fromExpr(`${a}*${b}`, { topic: "Tables 13–30", skill: "Higher tables", explain: `${a} × ${b} = ${a - (a % 10)} × ${b} + ${a % 10} × ${b} = ${a * b}.`, complexity: 2 }); }
    if (kind === 2) { const t = r.int(1, 9), a = 10 * t + 5, b = r.int(2, 8) * 2; return fromExpr(`${a}*${b}`, { topic: "Numbers ending in 5", skill: "Halve and double", explain: `${a} × ${b} = ${a * 2} × ${b / 2} = ${a * b}.`, complexity: 2 }); }
    const a = r.int(11, 19), b = r.int(11, 19);
    return fromExpr(`${a}*${b}`, { topic: "Teens × teens", skill: "Add the units trick", explain: `${a} + ${b % 10} = ${a + (b % 10)}, × 10 = ${(a + (b % 10)) * 10}, + ${a % 10} × ${b % 10} = ${(a % 10) * (b % 10)} → ${a * b}.`, complexity: 2 });
  }
  if (d === 2) {
    if (kind === 0) { const a = r.int(21, 69), b = r.int(21, 69); return fromExpr(`${a}*${b}`, { topic: "Two-digit × two-digit", skill: "Two-digit multiplication", explain: `${a} × ${b} = ${a * (b - (b % 10))} + ${a * (b % 10)} = ${a * b}.`, complexity: 3 }); }
    if (kind === 1) { const x = r.int(1, 9), y = r.int(1, 9), a = 100 - x, b = 100 - y; return fromExpr(`${a}*${b}`, { topic: "Near 100", skill: "Base-100 method", explain: `${a} is ${x} below 100, ${b} is ${y} below. ${a} − ${y} = ${a - y}; ${x} × ${y} = ${String(x * y).padStart(2, "0")} → ${a * b}.`, complexity: 3 }); }
    if (kind === 2) { const t = r.int(1, 9), a = 10 * t + 5; return fromExpr(`${a}*${a}`, { topic: "Squares ending in 5", skill: "n5² = n(n+1) | 25", explain: `${t} × ${t + 1} = ${t * (t + 1)}, then write 25: ${a * a}.`, complexity: 2 }); }
    const a = r.int(12, 98), b = 11;
    return fromExpr(`${a}*${b}`, { topic: "× 11 shortcut", skill: "Multiply by 11", explain: `Write the digits of ${a} apart and put their sum between: ${a * 11}.`, complexity: 2 });
  }
  if (kind === 0) { const a = r.int(102, 899), b = r.int(12, 99); return fromExpr(`${a}*${b}`, { topic: "Three-digit × two-digit", skill: "Long multiplication", explain: `${a} × ${b} = ${a * (b - (b % 10))} + ${a * (b % 10)} = ${a * b}.`, complexity: 5 }); }
  if (kind === 1) { const x = r.int(1, 15), y = r.int(1, 15), a = 1000 - x, b = 1000 - y; return fromExpr(`${a}*${b}`, { topic: "Near 1000", skill: "Base-1000 method", explain: `${a} − ${y} = ${a - y}; ${x} × ${y} = ${String(x * y).padStart(3, "0")} → ${N(a * b)}.`, complexity: 4 }); }
  if (kind === 2) { const x = r.int(2, 12), y = r.int(2, 12), a = 100 + x, b = 100 - y; return fromExpr(`${a}*${b}`, { topic: "Around 100", skill: "Base-100 with mixed signs", explain: `${a} × ${b} = 100 × (${a} − ${y}) − ${x} × ${y} = ${100 * (a - y)} − ${x * y} = ${a * b}.`, complexity: 4 }); }
  const which = r.int(0, 1);
  if (which === 0) { const a = r.int(12, 96); return fromExpr(`${a}*25`, { topic: "× 25 shortcut", skill: "× 100 ÷ 4", explain: `${a} × 100 = ${a * 100}; ÷ 4 = ${a * 25}.`, complexity: 3 }); }
  const a = r.int(13, 99);
  return fromExpr(`${a}*99`, { topic: "× 99 shortcut", skill: "× 100 − self", explain: `${a} × 100 − ${a} = ${a * 100} − ${a} = ${N(a * 99)}.`, complexity: 3 });
};

// ---------- 3. Squares, Cubes & Roots ----------
const powers: Gen = (r, d) => {
  const sq = [25, 30, 50, 50][d], cu = [12, 15, 20, 30][d];
  const kinds = d === 0 ? ["sq", "cu", "sqrt", "missing2"] : d === 1 ? ["sq", "cu", "sqrt", "cbrt", "missing2", "closest"] : ["sq", "cu", "sqrt", "cbrt", "missing2", "missing3", "closest", ...(d === 3 ? ["diff"] : [])];
  const kind = r.pick(kinds);
  const lo = d === 3 ? 21 : 2;
  if (kind === "sq") { const n = r.int(lo, sq); return fromExpr(`${n}^2`, { topic: "Squares", skill: `Squares 1–${sq}`, explain: `${n}² = ${n * n}.`, complexity: n > 30 ? 3 : 2 }); }
  if (kind === "cu") { const n = r.int(d === 3 ? 11 : 2, cu); return fromExpr(`${n}^3`, { topic: "Cubes", skill: `Cubes 1–${cu}`, explain: `${n}³ = ${N(n ** 3)}.`, complexity: n > 12 ? 4 : 2 }); }
  if (kind === "sqrt") {
    const n = r.int(lo, sq);
    return { topic: "Square roots", skill: "Roots of perfect squares", text: `√${N(n * n)}`, answer: new Frac(n), explain: `${n} × ${n} = ${n * n}.`, complexity: n > 30 ? 3 : 2, check: () => Math.round(Math.sqrt(n * n)) === n };
  }
  if (kind === "cbrt") {
    const n = r.int(d === 3 ? 11 : 2, Math.max(cu, 12));
    return { topic: "Cube roots", skill: "Roots of perfect cubes", text: `∛${N(n ** 3)}`, answer: new Frac(n), explain: `${n}³ = ${N(n ** 3)}. Tip: the last digit of the cube fixes the last digit of the root.`, complexity: n > 12 ? 4 : 2, check: () => Math.round(Math.cbrt(n ** 3)) === n };
  }
  if (kind === "missing2") {
    const n = r.int(d === 0 ? 4 : 11, d === 0 ? 15 : sq);
    return { topic: "Missing square", skill: "Recognising squares", text: `?² = ${N(n * n)}  (positive ?)`, answer: new Frac(n), explain: `${n}² = ${n * n}.`, complexity: 3, check: () => n * n === Number((n * n).toString()) };
  }
  if (kind === "missing3") {
    const n = r.int(5, cu);
    return { topic: "Missing cube", skill: "Recognising cubes", text: `?³ = ${N(n ** 3)}`, answer: new Frac(n), explain: `${n}³ = ${N(n ** 3)}.`, complexity: 3, check: () => Math.round(Math.cbrt(n ** 3)) === n };
  }
  if (kind === "closest") {
    const k = r.int(d === 3 ? 30 : 8, d === 3 ? 49 : d === 1 ? 20 : 30);
    const n = r.int(k * k + 1, (k + 1) * (k + 1) - 1); // never exactly between: the gap is odd
    const ans = n - k * k < (k + 1) * (k + 1) - n ? k * k : (k + 1) * (k + 1);
    return { topic: "Closest perfect square", skill: "Estimating square roots", text: `Perfect square closest to ${N(n)}?`, answer: new Frac(ans), explain: `${k}² = ${k * k} and ${k + 1}² = ${(k + 1) * (k + 1)}; ${N(n)} is nearer ${ans}.`, complexity: 3, check: () => Math.abs(n - ans) < Math.min(Math.abs(n - (k - 1) ** 2), Math.abs(n - (k + 2) ** 2), Math.abs(n - (ans === k * k ? (k + 1) ** 2 : k * k))) };
  }
  const a = r.int(31, 59), b = r.int(21, a - 2);
  return fromExpr(`${a}^2-${b}^2`, { topic: "Difference of squares", skill: "a² − b² = (a + b)(a − b)", explain: `(${a} + ${b})(${a} − ${b}) = ${a + b} × ${a - b} = ${(a + b) * (a - b)}.`, complexity: 4 });
};

// ---------- 4. BODMAS Battle ----------
// Fixed shapes per level, so every expression is unambiguous; divisions always come out exact.
const bodmas: Gen = (r, d) => {
  const s = { topic: "Order of operations", skill: "BODMAS" };
  if (d === 0) {
    const a = r.int(2, 12), b = r.int(2, 9), c = r.int(2, 9);
    const shapes = [
      () => fromExpr(`${a}+${b}*${c}`, { ...s, explain: `Multiply first: ${b} × ${c} = ${b * c}; then ${a} + ${b * c} = ${a + b * c}.`, complexity: 2 }),
      () => fromExpr(`(${a}+${b})*${c}`, { ...s, topic: "Brackets", explain: `Brackets first: ${a + b}; × ${c} = ${(a + b) * c}.`, complexity: 2 }),
      () => fromExpr(`${a * c + b}-${b * c}/${c}`, { ...s, explain: `Divide first: ${b * c} ÷ ${c} = ${b}; ${a * c + b} − ${b} = ${a * c}.`, complexity: 2 }),
      () => fromExpr(`${b * c}/${c}+${a}`, { ...s, explain: `${b * c} ÷ ${c} = ${b}; + ${a} = ${a + b}.`, complexity: 2 }),
      () => fromExpr(`${a}*${b}-${c}`, { ...s, explain: `${a} × ${b} = ${a * b}; − ${c} = ${a * b - c}.`, complexity: 2 }),
    ];
    return r.pick(shapes)();
  }
  if (d === 1) {
    const a = r.int(2, 15), b = r.int(2, 15), c = r.int(2, 9), e = r.int(2, 20);
    const shapes = [
      () => fromExpr(`(${a}-${b})*${c}+${e}`, { ...s, skill: "Negatives in brackets", explain: `(${a} − ${b}) = ${a - b}; × ${c} = ${(a - b) * c}; + ${e} = ${(a - b) * c + e}.`, complexity: 3 }),
      () => fromExpr(`${a}*(${b}+${c})-${e}`, { ...s, explain: `${b} + ${c} = ${b + c}; × ${a} = ${a * (b + c)}; − ${e} = ${a * (b + c) - e}.`, complexity: 3 }),
      () => { const t = c * r.int(2, 9); return fromExpr(`(${t - a}+${a})/${c}-${e}`, { ...s, explain: `Bracket = ${t}; ÷ ${c} = ${t / c}; − ${e} = ${t / c - e}.`, complexity: 3 }); },
      () => fromExpr(`-${a}+${b}*${c}`, { ...s, skill: "Negative numbers", explain: `${b} × ${c} = ${b * c}; −${a} + ${b * c} = ${b * c - a}.`, complexity: 3 }),
      () => fromExpr(`${e}-(${b}-${c})*${a}`, { ...s, skill: "Negatives in brackets", explain: `${b} − ${c} = ${b - c}; × ${a} = ${(b - c) * a}; ${e} − ${neg((b - c) * a)} = ${e - (b - c) * a}.`, complexity: 3 }),
    ];
    return r.pick(shapes)();
  }
  if (d === 2) {
    const a = r.int(2, 9), b = r.int(2, 9), c = r.int(2, 12), e = r.int(2, 9);
    const shapes = [
      () => { const inner = (a + b) * c - e; const div = r.pick(divisorsOf(inner).filter((x) => x <= 12)); if (!div) throw new Error("no exact divisor"); return fromExpr(`((${a}+${b})*${c}-${e})/${div}`, { ...s, topic: "Nested brackets", explain: `(${a} + ${b}) × ${c} = ${(a + b) * c}; − ${e} = ${inner}; ÷ ${div} = ${inner / div}.`, complexity: 4 }); },
      () => fromExpr(`${a}^2-${b}*(${c}-${e})`, { ...s, topic: "Powers", explain: `${a}² = ${a * a}; ${c} − ${e} = ${c - e}; ${b} × ${c - e} = ${b * (c - e)}; ${a * a} − ${neg(b * (c - e))} = ${a * a - b * (c - e)}.`, complexity: 4 }),
      () => fromExpr(`(-${a})^2+${b}*${c}`, { ...s, topic: "Negative powers", skill: "(−a)² is positive", explain: `(−${a})² = ${a * a}; ${b} × ${c} = ${b * c}; total ${a * a + b * c}.`, complexity: 3 }),
      () => fromExpr(`(${a}-${b + a})^3+${c}`, { ...s, topic: "Powers", skill: "Odd powers keep the sign", explain: `${a} − ${a + b} = −${b}; (−${b})³ = ${-(b ** 3)}; + ${c} = ${c - b ** 3}.`, complexity: 4 }),
      () => fromExpr(`${c}-(${a}-(${b}+${e}))*${a}`, { ...s, topic: "Nested brackets", explain: `${b} + ${e} = ${b + e}; ${a} − ${b + e} = ${a - b - e}; × ${a} = ${(a - b - e) * a}; ${c} − ${neg((a - b - e) * a)} = ${c - (a - b - e) * a}.`, complexity: 4 }),
    ];
    return r.pick(shapes)();
  }
  // Expert: fractions and decimals.
  const shapes = [
    () => { const b = r.pick([2, 3, 4, 5, 6]), dd = r.pick([2, 3, 4, 5, 6, 8].filter((x) => x !== b)); const a = r.int(1, b - 1), c = r.int(1, dd - 1); if (gcdN(a, b) !== 1 || gcdN(c, dd) !== 1) throw new Error("unsimplified"); const m = lcm(b, dd) * r.int(1, 3); return fromExpr(`((${a}/${b})+(${c}/${dd}))*${m}`, { ...s, topic: "Fractions", skill: "Adding fractions", explain: `${fr(a, b)} + ${fr(c, dd)} = ${new Frac(a, b).add(new Frac(c, dd)).key()}; × ${m} = ${new Frac(a, b).add(new Frac(c, dd)).mul(m).toString()}.`, complexity: 5 }); },
    () => { const a = r.int(1, 5), b = r.pick([2, 3, 4, 5]), c = r.int(1, 5), e = r.pick([2, 3, 4, 6]); if (gcdN(a, b) !== 1 || gcdN(c, e) !== 1) throw new Error("unsimplified"); const t = r.int(1, 5); return fromExpr(`(${a}/${b})/(${c}/${e})-${t}`, { ...s, topic: "Fractions", skill: "Dividing fractions", explain: `${fr(a, b)} ÷ ${fr(c, e)} = ${fr(a, b)} × ${fr(e, c)} = ${new Frac(a, b).div(new Frac(c, e)).key()}; − ${t} = ${new Frac(a, b).div(new Frac(c, e)).sub(t).key()}.`, complexity: 5 }); },
    () => { const a = r.int(1, 9) / 10 + r.int(0, 2), b = r.int(2, 9) * 2, c = r.int(1, 9) + r.int(1, 9) / 10; return fromExpr(`${a.toFixed(1)}*${b}+${c.toFixed(1)}`, { ...s, topic: "Decimals", skill: "Decimal multiplication", explain: `${a.toFixed(1)} × ${b} = ${Frac.of(Math.round(a * 10)).mul(b).div(10).toString()}; + ${c.toFixed(1)}.`, complexity: 4 }); },
    () => { const x = r.int(11, 49) / 10, y = r.int(1, 9), w = r.pick([2, 4, 5, 10]); return fromExpr(`(${x.toFixed(1)}-${y})*${w}`, { ...s, topic: "Decimals", skill: "Decimals and negatives", explain: `${x.toFixed(1)} − ${y} = ${new Frac(Math.round(x * 10), 10).sub(y).toString()}; × ${w}.`, complexity: 4 }); },
    () => { const b = r.pick([2, 3, 5]), a = r.pick([1, 2, 3, 4].filter((v) => gcdN(v, b) === 1)), c = r.pick([b * b * 2, b * b * 3, b * b * 4]), e = r.int(1, 9); return fromExpr(`(${a}/${b})^2*${c}+${e}`, { ...s, topic: "Fraction powers", skill: "(a/b)² = a²/b²", explain: `(${fr(a, b)})² = ${fr(a * a, b * b)}; × ${c} = ${new Frac(a * a, b * b).mul(c).toString()}; + ${e}.`, complexity: 5 }); },
  ];
  return r.pick(shapes)();
};

// ---------- 5. Number Ninja ----------
const ninja: Gen = (r, d) => {
  const kinds = [["missing", "ap", "remainder", "divisible"], ["missing", "ap", "gp", "remainder", "divisible", "prime", "pattern"], ["missing", "ap", "gp", "pattern", "remainder", "divisible", "prime"], ["missing", "ap", "gp", "pattern", "remainder", "prime", "divisible"]][d];
  const kind = r.pick(kinds);
  const sk = { skill: "Number sense" };
  if (kind === "missing") {
    if (d === 0) { const a = r.int(5, 40), c = a + r.int(5, 40); return { ...sk, topic: "Missing number", text: `${a} + ? = ${c}`, answer: new Frac(c - a), explain: `? = ${c} − ${a} = ${c - a}.`, complexity: 1, check: () => evalExpr(`${a}+${c - a}`).eq(c) }; }
    if (d === 1) { const b = r.int(3, 12), q = r.int(3, 15); return { ...sk, topic: "Missing number", text: `? × ${b} = ${b * q}`, answer: new Frac(q), explain: `? = ${b * q} ÷ ${b} = ${q}.`, complexity: 2, check: () => q * b === b * q }; }
    if (d === 2) { const x = r.int(3, 15), m = r.int(3, 9), k = r.int(5, 30); return { ...sk, topic: "Missing number", text: `${m} × ? − ${k} = ${m * x - k}`, answer: new Frac(x), explain: `${m} × ? = ${m * x - k} + ${k} = ${m * x}, so ? = ${x}.`, complexity: 3, check: () => evalExpr(`${m}*${x}-${k}`).eq(m * x - k) }; }
    const x = r.int(6, 20), k = r.int(10, 99);
    return { ...sk, topic: "Missing number", text: `?² + ${k} = ${x * x + k}  (positive ?)`, answer: new Frac(x), explain: `?² = ${x * x}, so ? = ${x}.`, complexity: 3, check: () => evalExpr(`${x}^2+${k}`).eq(x * x + k) };
  }
  if (kind === "ap") {
    const a = r.int(1, 30), diff = d === 0 ? r.int(2, 9) : r.pick([-9, -7, -6, -4, -3, 3, 4, 6, 7, 8, 11, 12]);
    const t = (n: number) => a + (n - 1) * diff;
    if (d <= 1) return { skill: "Arithmetic progressions", topic: "AP: next term", text: `${[1, 2, 3, 4].map((n) => N(t(n))).join(", ")}, ?`, answer: new Frac(t(5)), explain: `Common difference ${diff}: ${N(t(4))} ${diff < 0 ? "−" : "+"} ${Math.abs(diff)} = ${N(t(5))}.`, complexity: 2, check: () => t(5) - t(4) === t(2) - t(1) };
    if (d === 2) { const n = r.int(10, 25); return { skill: "Arithmetic progressions", topic: "AP: nth term", text: `Term ${n} of ${[1, 2, 3].map((k) => N(t(k))).join(", ")}, …`, answer: new Frac(t(n)), explain: `a + (n − 1)d = ${a} + ${n - 1} × ${neg(diff)} = ${N(t(n))}.`, complexity: 3, check: () => evalExpr(`${a}+${n - 1}*${neg(diff)}`).eq(t(n)) }; }
    const n = r.int(10, 20), dd = Math.abs(diff);
    const sum = (n * (2 * a + (n - 1) * dd)) / 2;
    return { skill: "Arithmetic progressions", topic: "AP: sum", text: `Sum of the first ${n} terms of ${a}, ${a + dd}, ${a + 2 * dd}, …`, answer: new Frac(sum), explain: `n/2 × (2a + (n − 1)d) = ${n}/2 × (${2 * a} + ${(n - 1) * dd}) = ${N(sum)}.`, complexity: 4, check: () => Array.from({ length: n }, (_, k) => a + k * dd).reduce((x, y) => x + y, 0) === sum };
  }
  if (kind === "gp") {
    if (d === 3 && r.chance(0.5)) {
      const a = r.int(1, 5), q = r.pick([2, 3]), n = r.int(5, 8);
      const sum = (a * (q ** n - 1)) / (q - 1);
      return { skill: "Geometric progressions", topic: "GP: sum", text: `${a} + ${a * q} + ${a * q * q} + … (${n} terms)`, answer: new Frac(sum), explain: `a(rⁿ − 1)/(r − 1) = ${a} × (${q}${sup(n)} − 1)/${q - 1} = ${N(sum)}.`, complexity: 4, check: () => Array.from({ length: n }, (_, k) => a * q ** k).reduce((x, y) => x + y, 0) === sum };
    }
    const halving = d >= 2 && r.chance(0.4);
    if (halving) {
      const q = r.pick([2, 3]), last = r.int(1, 9), first = last * q ** 4;
      return { skill: "Geometric progressions", topic: "GP: next term", text: `${[0, 1, 2, 3].map((k) => N(first / q ** k)).join(", ")}, ?`, answer: new Frac(last), explain: `Each term is ÷ ${q}: ${first / q ** 3} ÷ ${q} = ${last}.`, complexity: 3, check: () => first / q ** 4 === last };
    }
    const a = r.int(1, 6), q = d === 1 ? r.pick([2, 3]) : r.pick([2, 3, 4, 5]);
    return { skill: "Geometric progressions", topic: "GP: next term", text: `${[0, 1, 2, 3].map((k) => N(a * q ** k)).join(", ")}, ?`, answer: new Frac(a * q ** 4), explain: `Common ratio ${q}: ${N(a * q ** 3)} × ${q} = ${N(a * q ** 4)}.`, complexity: 2, check: () => (a * q ** 4) / (a * q ** 3) === q };
  }
  if (kind === "pattern") {
    const which = r.int(0, d === 3 ? 3 : 2);
    if (which === 0) { const c = r.int(-3, 5), f = (n: number) => n * n + c; const s0 = r.int(1, 4); return { skill: "Number patterns", topic: "Pattern: n² + c", text: `${[0, 1, 2, 3, 4].map((k) => N(f(s0 + k))).join(", ")}, ?`, answer: new Frac(f(s0 + 5)), explain: `These are n² ${c < 0 ? "−" : "+"} ${Math.abs(c)} for n = ${s0}, ${s0 + 1}, …; next n = ${s0 + 5}: ${f(s0 + 5)}.`, complexity: 3, check: () => f(s0 + 5) - f(s0 + 4) === 2 * (s0 + 4) + 1 }; }
    if (which === 1) { const x = r.int(1, 5), y = r.int(x, 8); const seq = [x, y]; while (seq.length < 7) seq.push(seq[seq.length - 1] + seq[seq.length - 2]); return { skill: "Number patterns", topic: "Pattern: add the last two", text: `${seq.slice(0, 6).join(", ")}, ?`, answer: new Frac(seq[6]), explain: `Each term is the sum of the two before it: ${seq[4]} + ${seq[5]} = ${seq[6]}.`, complexity: 3, check: () => seq[6] === seq[5] + seq[4] }; }
    if (which === 2) { const a = r.int(2, 20), p = r.int(2, 6), q = r.int(2, 6); const seq = [a]; for (let k = 1; k < 7; k++) seq.push(seq[k - 1] + (k % 2 ? p : -q)); if (p === q) return pattern2(r); return { skill: "Number patterns", topic: "Pattern: alternating steps", text: `${seq.slice(0, 6).join(", ")}, ?`, answer: new Frac(seq[6]), explain: `The steps alternate +${p}, −${q}; next is ${seq[5]} + ${p} = ${seq[6]}.`, complexity: 3, check: () => seq[6] - seq[5] === p }; }
    const s0 = r.int(1, 4), f = (n: number) => n * (n + 1);
    return { skill: "Number patterns", topic: "Pattern: n(n + 1)", text: `${[0, 1, 2, 3, 4].map((k) => f(s0 + k)).join(", ")}, ?`, answer: new Frac(f(s0 + 5)), explain: `n(n + 1) for n = ${s0}, …; next ${s0 + 5} × ${s0 + 6} = ${f(s0 + 5)}.`, complexity: 4, check: () => f(s0 + 5) - f(s0 + 4) === 2 * (s0 + 5) };
  }
  if (kind === "remainder") {
    if (d === 3 && r.chance(0.5)) {
      const b = r.pick([2, 3]), e = r.int(8, 20), m = r.pick([5, 7, 9, 11, 13]);
      let rem = 1;
      for (let k = 0; k < e; k++) rem = (rem * b) % m;
      return { skill: "Modular arithmetic", topic: "Remainder of a power", text: `Remainder when ${b}${sup(e)} is divided by ${m}?`, answer: new Frac(rem), explain: `Powers of ${b} repeat their remainders mod ${m}; ${b}${sup(e)} leaves ${rem}.`, complexity: 5, check: () => Number(BigInt(b) ** BigInt(e) % BigInt(m)) === rem };
    }
    const m = [r.int(3, 9), r.int(6, 12), r.int(7, 19), r.int(11, 29)][d];
    const n = [r.int(20, 99), r.int(100, 499), r.int(500, 2999), r.int(1000, 9999)][d];
    return { skill: "Division", topic: "Remainders", text: `Remainder when ${N(n)} is divided by ${m}?`, answer: new Frac(n % m), explain: `${m} × ${Math.floor(n / m)} = ${N(m * Math.floor(n / m))}; ${N(n)} − ${N(m * Math.floor(n / m))} = ${n % m}.`, complexity: d + 2, check: () => (n - (n % m)) % m === 0 && n % m < m };
  }
  if (kind === "divisible") {
    const m = r.pick([[3, 4, 5, 9], [3, 4, 6, 8, 9], [6, 7, 8, 11, 12], [7, 11, 12, 13]][d]);
    const span = [[20, 200], [100, 999], [100, 9999], [1000, 99999]][d];
    const good = m * r.int(Math.ceil(span[0] / m), Math.floor(span[1] / m));
    const bad = new Set<number>();
    while (bad.size < 3) { const x = good + r.int(-30, 30); if (x > 0 && x % m !== 0) bad.add(x); }
    const choices = r.shuffle([good, ...bad]).map((x) => N(x));
    return { skill: "Divisibility rules", topic: `Divisibility by ${m}`, text: `Which number is divisible by ${m}?`, answer: N(good), choices, explain: `${N(good)} = ${m} × ${good / m}. The others leave a remainder.`, complexity: 3, check: () => [good, ...bad].filter((x) => x % m === 0).length === 1 };
  }
  // prime
  const hi = [50, 100, 200, 400][d];
  let p = r.int(11, hi);
  while (!isPrime(p)) p++;
  const fakes = new Set<number>();
  while (fakes.size < 3) {
    const x = r.int(15, hi) | 1; // odd composites look the most like primes
    if (!isPrime(x) && x % 5 !== 0 && x !== p) fakes.add(x);
  }
  return { skill: "Primes", topic: "Spot the prime", text: "Which of these is prime?", answer: String(p), choices: r.shuffle([p, ...fakes]).map(String), explain: `${p} has no divisor up to √${p}. ${[...fakes].map((f) => `${f} = ${smallestFactor(f)} × ${f / smallestFactor(f)}`).join("; ")}.`, complexity: 3, check: () => [p, ...fakes].filter(isPrime).length === 1 };
};
const smallestFactor = (n: number) => { for (let k = 2; k * k <= n; k++) if (n % k === 0) return k; return n; };
const pattern2 = (r: Rng): Draft => { const s0 = r.int(1, 4), f = (n: number) => n * (n + 1); return { skill: "Number patterns", topic: "Pattern: n(n + 1)", text: `${[0, 1, 2, 3, 4].map((k) => f(s0 + k)).join(", ")}, ?`, answer: new Frac(f(s0 + 5)), explain: `n(n + 1) for n = ${s0}, …; next ${s0 + 5} × ${s0 + 6} = ${f(s0 + 5)}.`, complexity: 4, check: () => f(s0 + 5) - f(s0 + 4) === 2 * (s0 + 5) }; };

// ---------- 6. Fraction & Percentage Sprint ----------
const fraction: Gen = (r, d) => {
  const kinds = [["f2d", "d2p", "pct", "compare"], ["f2d", "d2p", "pct", "compare", "ratio", "proportion"], ["f2d", "d2p", "pct", "compare", "ratio", "proportion", "approx", "change"], ["f2d", "pct", "compare", "ratio", "proportion", "approx", "change", "reverse"]][d];
  const kind = r.pick(kinds);
  if (kind === "f2d") {
    const den = r.pick([[2, 4, 5, 10], [4, 8, 20, 25], [8, 16, 40, 125], [16, 32, 40, 80]][d]);
    let num = r.int(1, den - 1);
    while (gcdN(num, den) !== 1) num = r.int(1, den - 1);
    const whole = d === 3 ? r.int(1, 4) : 0;
    const v = new Frac(whole * den + num, den);
    return { skill: "Fractions to decimals", topic: "Fraction → decimal", text: `${whole ? `${whole} ` : ""}${fr(num, den)} as a decimal`, answer: v, decimalOnly: true, explain: `${fr(num, den)} = ${num} ÷ ${den} = ${new Frac(num, den).toString()}${whole ? `; plus ${whole} = ${v.toString()}` : ""}.`, complexity: d + 1, expr: `${whole}+(${num}/${den})`, check: () => v.terminates(6) };
  }
  if (kind === "d2p") {
    const v = r.pick([[new Frac(1, 4), new Frac(1, 2), new Frac(3, 4), new Frac(1, 5), new Frac(2, 5), new Frac(7, 10)], [new Frac(3, 8), new Frac(1, 8), new Frac(5, 8), new Frac(9, 20), new Frac(12, 25)], [new Frac(5, 4), new Frac(3, 2), new Frac(7, 16), new Frac(1, 16), new Frac(9, 8)]][Math.min(d, 2)]);
    return { skill: "Decimals to percentages", topic: "Decimal → %", text: `${v.toString()} = ?%`, answer: v.mul(100), explain: `× 100: ${v.toString()} × 100 = ${v.mul(100).toString()}%.`, complexity: d + 1, expr: `${v.toString()}*100` };
  }
  if (kind === "pct") {
    const p = r.pick([[10, 20, 25, 50], [5, 15, 20, 30, 75], [12.5, 35, 45, 120, 150], [2.5, 7.5, 17.5, 37.5, 62.5]][d]);
    const pf = new Frac(Math.round(p * 10), 1000); // p / 100 exactly
    const base = r.pick([[40, 60, 80, 120, 200, 300, 500], [60, 80, 120, 160, 240, 360], [80, 160, 240, 320, 480, 640], [80, 160, 240, 400, 640, 800]][d]);
    return { skill: "Percentages", topic: "Percentage of", text: `${p}% of ${N(base)}`, answer: pf.mul(base), explain: `${p}% = ${pf.key()}; × ${base} = ${pf.mul(base).toString()}.`, complexity: d + 1, expr: `(${Math.round(p * 10)}/1000)*${base}` };
  }
  if (kind === "compare") {
    const pickFrac = () => { const den = r.int(3, [9, 12, 15, 19][d]); return new Frac(r.int(1, den - 1), den); };
    const a = pickFrac();
    let b = pickFrac();
    for (let k = 0; k < 20 && (a.eq(b) || a.d === b.d); k++) b = pickFrac();
    if (a.eq(b)) b = a.add(new Frac(1, 50));
    const big = a.cmp(b) > 0 ? a : b;
    return { skill: "Comparing fractions", topic: "Which is larger?", text: `Which is larger: ${fr(a.n, a.d)} or ${fr(b.n, b.d)}?`, answer: fr(big.n, big.d), choices: [fr(a.n, a.d), fr(b.n, b.d)], explain: `Cross-multiply: ${a.n} × ${b.d} = ${a.n * b.d} vs ${b.n} × ${a.d} = ${b.n * a.d}; ${fr(big.n, big.d)} is larger.`, complexity: d + 2, check: () => (a.value > b.value ? a : b) === big };
  }
  if (kind === "ratio") {
    if (d >= 3 && r.chance(0.5)) {
      const a = r.int(2, 5), b = r.int(2, 7), b2 = r.int(2, 7), c = r.int(2, 9);
      const ac = new Frac(a * b2, b * c);
      return { skill: "Ratios", topic: "Combining ratios", text: `a : b = ${a} : ${b} and b : c = ${b2} : ${c}. a : c = ${ac.n} : ?`, answer: new Frac(ac.d), explain: `a/c = (a/b)(b/c) = ${fr(a, b)} × ${fr(b2, c)} = ${fr(ac.n, ac.d)}.`, complexity: 5, check: () => new Frac(a, b).mul(new Frac(b2, c)).eq(ac) };
    }
    const p = r.int(1, 7), q = r.int(p + 1, 9); if (gcdN(p, q) !== 1) throw new Error("ratio not in lowest terms"); const unit = r.int(5, [10, 20, 40, 60][d]);
    return { skill: "Ratios", topic: "Sharing in a ratio", text: `Split ${N((p + q) * unit)} in the ratio ${p} : ${q}. The larger share?`, answer: new Frac(q * unit), explain: `${p + q} parts = ${(p + q) * unit}, so 1 part = ${unit}; larger share = ${q} × ${unit} = ${q * unit}.`, complexity: d + 2, expr: `${(p + q) * unit}/${p + q}*${q}` };
  }
  if (kind === "proportion") {
    const a = r.int(2, 9), b = r.int(2, 12), k = r.int(2, d >= 2 ? 15 : 9);
    if (d === 3) return { skill: "Proportion", topic: "Solve the proportion", text: `x ⁄ ${b * k} = ${a} ⁄ ${b}. x = ?`, answer: new Frac(a * k), explain: `x = ${a} × ${b * k} ÷ ${b} = ${a * k}.`, complexity: 3, expr: `${a}*${b * k}/${b}` };
    return { skill: "Proportion", topic: "Missing term", text: `${a} : ${b} = ${a * k} : ?`, answer: new Frac(b * k), explain: `The first term is × ${k}, so ? = ${b} × ${k} = ${b * k}.`, complexity: 2, expr: `${b}*${k}` };
  }
  if (kind === "change") {
    if (d === 3) {
      const up = r.pick([10, 20, 25, 50]), down = r.pick([10, 20, 25, 50]);
      const net = new Frac(100 + up, 100).mul(new Frac(100 - down, 100)).sub(1).mul(100);
      return { skill: "Successive percentages", topic: "Net % change", text: `Up ${up}%, then down ${down}%. Net % change? (− for a fall)`, answer: net, explain: `1.${String(up).padStart(2, "0")} × ${new Frac(100 - down, 100).toString()} = ${new Frac(100 + up, 100).mul(new Frac(100 - down, 100)).toString()}, a change of ${net.toString()}%.`, complexity: 5, expr: `((100+${up})/100*(100-${down})/100-1)*100` };
    }
    const base = r.pick([40, 50, 80, 120, 160, 200, 250]), pct = r.pick([5, 10, 15, 20, 25, 30, 40]);
    const rise = r.chance(0.6);
    const after = rise ? base + (base * pct) / 100 : base - (base * pct) / 100;
    return { skill: "Percentage change", topic: "Percentage change", text: `${base} → ${N(after)}. Percentage ${rise ? "increase" : "decrease"}?`, answer: new Frac(pct), explain: `Change ${Math.abs(after - base)} out of ${base} = ${pct}%.`, complexity: 3, expr: `${Math.abs(after - base)}/${base}*100` };
  }
  if (kind === "reverse") {
    const pct = r.pick([20, 25, 40, 60, 75, 80, 120]), whole = r.int(2, 20) * 20;
    const part = (whole * pct) / 100;
    return { skill: "Percentages", topic: "Find the whole", text: `${N(part)} is ${pct}% of what number?`, answer: new Frac(whole), explain: `${part} ÷ ${pct / 100} = ${whole}.`, complexity: 4, expr: `${part}*100/${pct}` };
  }
  // approx: one option is clearly nearest; the others are at least ~40% away.
  const a = r.int(11, 99) + r.int(1, 9) / 10, b = r.int(11, 79) + r.int(1, 9) / 10;
  const exact = a * b;
  const mag = 10 ** Math.floor(Math.log10(exact));
  const nice = Math.round(exact / (mag / 10)) * (mag / 10);
  const opts = [nice, Math.round(nice * 1.6), Math.round(nice * 0.55), nice * 10];
  return { skill: "Estimation", topic: "Approximation", text: `≈ ${a.toFixed(1)} × ${b.toFixed(1)}`, answer: N(nice), choices: r.shuffle(opts).map((x) => N(x)), explain: `${Math.round(a)} × ${Math.round(b)} = ${N(Math.round(a) * Math.round(b))}, so about ${N(nice)} (exactly ${N(Math.round(exact * 100) / 100)}).`, complexity: 3, check: () => opts.every((o) => o === nice || Math.abs(o - exact) > Math.abs(nice - exact) * 2) };
};

// ---------- 7. Algebra Reflex ----------
const algebra: Gen = (r, d) => {
  const kinds = [["linear", "indices", "poly"], ["linear", "identity", "factor", "indices", "poly", "log"], ["linear", "identity", "factor", "simplify", "surd", "log", "poly"], ["linear", "identity", "factor", "surd", "log", "poly", "simplify"]][d];
  const kind = r.pick(kinds);
  if (kind === "linear") {
    const x = r.int(d >= 1 ? -9 : 1, 12) || 3;
    if (d === 0) { const a = r.int(2, 9), b = r.int(1, 20); return { skill: "Linear equations", topic: "Solve for x", text: `${a}x + ${b} = ${a * x + b}. x = ?`, answer: new Frac(x), explain: `${a}x = ${a * x + b} − ${b} = ${a * x}, so x = ${x}.`, complexity: 2, check: () => a * x + b === a * x + b && (a * x + b - b) / a === x }; }
    if (d === 1) { const a = r.int(4, 9), c = r.int(1, a - 1), b = r.int(1, 15) * (r.chance(0.5) ? 1 : -1), e = (a - c) * x + b; return { skill: "Linear equations", topic: "Variables on both sides", text: `${term(a)}${signed(b)} = ${term(c)}${signed(e)}. x = ?`, answer: new Frac(x), explain: `${a - c}x = ${e} − ${neg(b)} = ${e - b}, so x = ${x}.`, complexity: 3, check: () => a * x + b === c * x + e }; }
    if (d === 2) { const m = r.int(2, 6), k = r.int(1, 9); const xx = m * r.int(1, 9); return { skill: "Linear equations", topic: "Equations with fractions", text: `x⁄${m} + ${k} = ${xx / m + k}. x = ?`, answer: new Frac(xx), explain: `x⁄${m} = ${xx / m}, so x = ${xx}.`, complexity: 3, check: () => xx / m + k === xx / m + k && (xx / m) * m === xx }; }
    // (p x + q)/rr = (s x + t)/u, unique solution x.
    for (let k = 0; k < 30; k++) {
      const p = r.int(1, 5), q = r.int(-9, 9), s = r.int(1, 5), u = r.int(2, 6);
      const L = p * x + q;
      const rr = r.pick([2, 3, 4, 5, 6].filter((v) => L % v === 0));
      if (!rr || p * u === s * rr) continue;
      const t = u * (L / rr) - s * x;
      return { skill: "Linear equations", topic: "Cross-multiplying", text: `(${term(p)}${signed(q)}) ⁄ ${rr} = (${term(s)}${signed(t)}) ⁄ ${u}. x = ?`, answer: new Frac(x), explain: `Cross-multiply: ${u}(${term(p)}${signed(q)}) = ${rr}(${term(s)}${signed(t)}) → ${u * p - rr * s}x = ${rr * t - u * q} → x = ${x}.`, complexity: 5, check: () => new Frac(p * x + q, rr).eq(new Frac(s * x + t, u)) && (u * p - rr * s) * x === rr * t - u * q };
    }
    return algebra(r, 2);
  }
  if (kind === "identity") {
    const which = r.int(0, d === 3 ? 4 : 3);
    if (which === 0) { const a = r.int(1, 9), b = r.int(1, 9); return { skill: "Algebraic identities", topic: "a² + b² from a + b and ab", text: `a + b = ${a + b}, ab = ${a * b}. a² + b² = ?`, answer: new Frac(a * a + b * b), explain: `(a + b)² − 2ab = ${(a + b) ** 2} − ${2 * a * b} = ${a * a + b * b}.`, complexity: 3, check: () => (a + b) ** 2 - 2 * a * b === a * a + b * b }; }
    if (which === 1) { const a = r.int(2, 9); return { skill: "Algebraic identities", topic: "(x + a)² expansion", text: `(x + ${a})² = x² + ?x + ${a * a}`, answer: new Frac(2 * a), explain: `(x + a)² = x² + 2ax + a², so ? = 2 × ${a} = ${2 * a}.`, complexity: 2, check: () => (1 + a) ** 2 === 1 + 2 * a + a * a }; }
    if (which === 2) { const base = r.pick([50, 100, 200]), k = r.int(1, 9); return { skill: "Algebraic identities", topic: "(a + b)(a − b)", text: `${base + k} × ${base - k} = ?`, answer: new Frac((base + k) * (base - k)), explain: `(a + b)(a − b) = a² − b² = ${N(base * base)} − ${k * k} = ${N(base * base - k * k)}.`, complexity: 3, expr: `${base + k}*${base - k}` }; }
    if (which === 3) { const k = r.int(3, 9); return { skill: "Algebraic identities", topic: "x + 1/x", text: `x + 1⁄x = ${k}. x² + 1⁄x² = ?`, answer: new Frac(k * k - 2), explain: `Square both sides: x² + 2 + 1⁄x² = ${k * k}, so the answer is ${k * k - 2}.`, complexity: 3, check: () => k * k - 2 > 0 }; }
    const k = r.int(2, 6);
    return { skill: "Algebraic identities", topic: "x + 1/x, cubed", text: `x + 1⁄x = ${k}. x³ + 1⁄x³ = ?`, answer: new Frac(k ** 3 - 3 * k), explain: `(x + 1⁄x)³ = x³ + 1⁄x³ + 3(x + 1⁄x), so ${k ** 3} − ${3 * k} = ${k ** 3 - 3 * k}.`, complexity: 4, check: () => k ** 3 - 3 * k === (k ** 3) - 3 * k };
  }
  if (kind === "factor") {
    if (d === 3 && r.chance(0.5)) {
      const a = r.pick([2, 3]), b = r.int(1, 5), c = r.pick([2, 3, 5].filter((v) => v !== a)), e = r.int(1, 6);
      return { skill: "Factorisation", topic: "Factorise a quadratic", text: `${a * c}x² + ${a * e + b * c}x + ${b * e} = (${a}x + ${b})(${c}x + ?)`, answer: new Frac(e), explain: `The constant ${b * e} = ${b} × ?, so ? = ${e}. Check the middle: ${a} × ${e} + ${b} × ${c} = ${a * e + b * c}.`, complexity: 4, check: () => a * e + b * c === a * e + b * c && b * e === b * e };
    }
    const p = r.int(d >= 2 ? -9 : 1, 9) || 2, q = r.int(d >= 2 ? -9 : 1, 9) || 5;
    const sumPQ = p + q, prod = p * q;
    return { skill: "Factorisation", topic: "Factorise x² + bx + c", text: `x²${signedTerm(sumPQ)}${signed(prod)} = (x${signed(p)})(x + ?)`, answer: new Frac(q), explain: `Two numbers that add to ${sumPQ} and multiply to ${prod}: ${p} and ${q}.`, complexity: 3, check: () => p + q === sumPQ && p * q === prod };
  }
  if (kind === "simplify") {
    if (r.chance(0.5)) { const a = r.int(2, 9), b = r.int(2, 6), c = r.pick(divisorsOf(a * b).filter((v) => v <= 12)) ?? 2; const coef = new Frac(a * b, c); const p = r.int(2, 5), q = r.int(2, 5), e = r.int(1, 4); return { skill: "Simplification", topic: "Laws of indices", text: `(${a}x${sup(p)} × ${b}x${sup(q)}) ÷ ${c}x${sup(p + q - e)} = kx${e > 1 ? sup(e) : ""}. k = ?`, answer: coef, explain: `Numbers: ${a} × ${b} ÷ ${c} = ${coef.toString()}; powers: ${p} + ${q} − ${p + q - e} = ${e}.`, complexity: 3, check: () => coef.eq(new Frac(a * b, c)) }; }
    return { skill: "Algebraic identities", topic: "Simplify", text: "(a + b)² − (a − b)² = k·ab. k = ?", answer: new Frac(4), explain: "The a² and b² cancel, leaving 2ab − (−2ab) = 4ab.", complexity: 3, check: () => (3 + 2) ** 2 - (3 - 2) ** 2 === 4 * 3 * 2 };
  }
  if (kind === "indices") {
    const b = r.pick([2, 3, 5]), p = r.int(2, 6), q = r.int(2, 6), s = r.int(1, p + q - 1);
    return { skill: "Indices", topic: "Laws of indices", text: `${b}${sup(p)} × ${b}${sup(q)} ÷ ${b}${sup(s)} = ${b}^?`, answer: new Frac(p + q - s), explain: `Add powers when multiplying, subtract when dividing: ${p} + ${q} − ${s} = ${p + q - s}.`, complexity: 2, check: () => b ** p * b ** q / b ** s === b ** (p + q - s) };
  }
  if (kind === "surd") {
    const which = r.int(0, 3);
    if (which === 0) { const k = r.int(2, 9), m = r.pick([2, 3, 5]); return { skill: "Surds", topic: "Simplify a surd", text: `√${k * k * m} = k√${m}. k = ?`, answer: new Frac(k), explain: `${k * k * m} = ${k * k} × ${m}, so √ = ${k}√${m}.`, complexity: 3, check: () => Math.sqrt(k * k * m) === k * Math.sqrt(m) || Math.abs(Math.sqrt(k * k * m) - k * Math.sqrt(m)) < 1e-9 }; }
    if (which === 1) { const a = r.pick([5, 6, 7, 10, 11]), b = r.pick([2, 3].filter((v) => v < a)); return { skill: "Surds", topic: "Rationalising", text: `(√${a} + √${b})(√${a} − √${b}) = ?`, answer: new Frac(a - b), explain: `(x + y)(x − y) = x² − y² = ${a} − ${b} = ${a - b}.`, complexity: 3, check: () => Math.abs((Math.sqrt(a) + Math.sqrt(b)) * (Math.sqrt(a) - Math.sqrt(b)) - (a - b)) < 1e-9 }; }
    if (which === 2) {
      const base = r.pick([[8, 3], [27, 3], [16, 4], [32, 5], [64, 3], [125, 3], [81, 4]]);
      const [n, root] = base; const unit = Math.round(n ** (1 / root)); const pw = r.int(1, root === 3 ? 2 : 3); const negative = d === 3 && r.chance(0.5);
      const val = negative ? new Frac(1, unit ** pw) : new Frac(unit ** pw);
      return { skill: "Indices", topic: "Fractional powers", text: `${n}^(${negative ? "−" : ""}${pw}/${root}) = ?`, answer: val, explain: `${root}th root of ${n} is ${unit}; to the power ${pw} gives ${unit ** pw}${negative ? `; negative power → 1⁄${unit ** pw}` : ""}.`, complexity: 4, check: () => Math.abs(n ** ((negative ? -pw : pw) / root) - val.value) < 1e-9 };
    }
    const a = r.int(2, 6), b = r.pick([2, 3, 5]); // (a + √b)² = a² + b + 2a√b
    return { skill: "Surds", topic: "Square root of a surd", text: `√(${a * a + b} + ${2 * a}√${b}) = p + √${b}. p = ?`, answer: new Frac(a), explain: `(${a} + √${b})² = ${a * a} + ${b} + ${2 * a}√${b}, so p = ${a}.`, complexity: 5, check: () => Math.abs(Math.sqrt(a * a + b + 2 * a * Math.sqrt(b)) - (a + Math.sqrt(b))) < 1e-9 };
  }
  if (kind === "log") {
    const which = r.int(0, d === 3 ? 4 : 2);
    if (which === 0) { const b = r.pick([2, 3, 5, 10]), e = r.int(2, b === 2 ? 7 : 4); return { skill: "Logarithms", topic: "Evaluate a log", text: `log${sub(b)} ${N(b ** e)} = ?`, answer: new Frac(e), explain: `${b}${sup(e)} = ${N(b ** e)}.`, complexity: 2, check: () => Math.abs(Math.log(b ** e) / Math.log(b) - e) < 1e-9 }; }
    if (which === 1) { const p = r.int(1, 4), q = r.int(1, 4); return { skill: "Logarithms", topic: "log a + log b", text: `log₂ ${2 ** p} + log₂ ${2 ** q} = ?`, answer: new Frac(p + q), explain: `log₂(${2 ** p} × ${2 ** q}) = log₂ ${2 ** (p + q)} = ${p + q}.`, complexity: 3, check: () => Math.log2(2 ** p) + Math.log2(2 ** q) === p + q }; }
    if (which === 2) { const p = r.int(3, 5), q = r.int(1, p - 1); return { skill: "Logarithms", topic: "log a − log b", text: `log₃ ${3 ** p} − log₃ ${3 ** q} = ?`, answer: new Frac(p - q), explain: `log₃(${3 ** p} ÷ ${3 ** q}) = log₃ ${3 ** (p - q)} = ${p - q}.`, complexity: 3, check: () => p - q > 0 }; }
    if (which === 3) { const pairs = [[4, 8, 3, 2], [8, 4, 2, 3], [9, 27, 3, 2], [27, 9, 2, 3], [4, 32, 5, 2]] as const; const [b, n, num, den] = r.pick(pairs); return { skill: "Logarithms", topic: "Change of base", text: `log${sub(b)} ${n} = ?`, answer: new Frac(num, den), explain: `Write both as powers of the same base: the answer is ${fr(num, den)} (= ${new Frac(num, den).toString()}).`, complexity: 4, check: () => Math.abs(Math.log(n) / Math.log(b) - num / den) < 1e-9 }; }
    const k = r.int(2, 9);
    return { skill: "Logarithms", topic: "a^(log_a x)", text: `2^(log₂ ${k}) = ?`, answer: new Frac(k), explain: `a raised to log base a of x is x itself: ${k}.`, complexity: 3, check: () => Math.abs(2 ** Math.log2(k) - k) < 1e-9 };
  }
  // poly: p(x) or the remainder theorem
  const a = r.int(1, 4), b = r.int(-6, 6), c = r.int(-9, 9), x = r.int(-3, 4);
  const val = a * x * x + b * x + c;
  if (d === 3) { const cube = x * x * x + b * x + c; return { skill: "Remainder theorem", topic: "Remainder theorem", text: `Remainder when x³${signedTerm(b)}${signed(c)} is divided by ${x === 0 ? "x" : `(x${signed(-x)})`}?`, answer: new Frac(cube), explain: `Put x = ${x}: ${x}³ + ${neg(b)} × ${neg(x)} + ${neg(c)} = ${cube}.`, complexity: 4, expr: `${neg(x)}^3+${neg(b)}*${neg(x)}+${neg(c)}` }; }
  return { skill: "Polynomials", topic: "Evaluate p(x)", text: `p(x) = ${a === 1 ? "" : a}x²${signedTerm(b)}${signed(c)}. p(${N(x)}) = ?`, answer: new Frac(val), explain: `${a} × ${neg(x)}² + ${neg(b)} × ${neg(x)} + ${neg(c)} = ${val}.`, complexity: d + 2, expr: `${a}*${neg(x)}^2+${neg(b)}*${neg(x)}+${neg(c)}` };
};

export const GENERATORS: Record<Exclude<BuiltInGame, "mixed">, Gen> = { speed, multiply, powers, bodmas, ninja, fraction, algebra };
