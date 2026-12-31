// Brain Arena: the shared, pure building blocks of the question engine. Runs the same in the
// browser (to show questions instantly) and on the server (to re-create and grade them), so
// nothing here may read the clock, Math.random or anything else that differs between the two.

// ---------- Seeded random numbers ----------
// mulberry32: tiny, fast, and identical on every JS engine.
export type Rng = {
  next(): number; // [0, 1)
  int(lo: number, hi: number): number; // inclusive
  pick<T>(items: readonly T[]): T;
  chance(p: number): boolean;
  shuffle<T>(items: readonly T[]): T[];
};

export function rng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  return {
    next,
    int,
    pick: (items) => items[Math.floor(next() * items.length)],
    chance: (p) => next() < p,
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}

// A 32-bit seed from any text (FNV-1a), e.g. the daily challenge's date.
export function hashSeed(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

// The seed of question number `index` (and of each retry when a question repeats).
export const subSeed = (seed: number, index: number, attempt = 0) => hashSeed(`${seed}:${index}:${attempt}`);

// ---------- Exact fractions ----------
// Every answer is an exact rational, so 0.1 + 0.2 is 3/10 and never 0.30000000000000004.
const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

export class Frac {
  readonly n: number;
  readonly d: number;
  constructor(n: number, d = 1) {
    if (!Number.isInteger(n) || !Number.isInteger(d) || d === 0) throw new Error(`bad fraction ${n}/${d}`);
    const s = d < 0 ? -1 : 1;
    const g = gcd(n, d) || 1;
    this.n = (s * n) / g + 0; // + 0 turns -0 into 0
    this.d = (s * d) / g;
  }
  static of(x: number | Frac) {
    return x instanceof Frac ? x : new Frac(x);
  }
  add(o: number | Frac) { const b = Frac.of(o); return new Frac(this.n * b.d + b.n * this.d, this.d * b.d); }
  sub(o: number | Frac) { const b = Frac.of(o); return new Frac(this.n * b.d - b.n * this.d, this.d * b.d); }
  mul(o: number | Frac) { const b = Frac.of(o); return new Frac(this.n * b.n, this.d * b.d); }
  div(o: number | Frac) {
    const b = Frac.of(o);
    if (b.n === 0) throw new Error("division by zero");
    return new Frac(this.n * b.d, this.d * b.n);
  }
  pow(e: number) {
    if (!Number.isInteger(e) || e < 0) throw new Error("bad exponent");
    let out = new Frac(1);
    for (let i = 0; i < e; i++) out = out.mul(this);
    return out;
  }
  eq(o: number | Frac) { const b = Frac.of(o); return this.n === b.n && this.d === b.d; }
  cmp(o: number | Frac) { const b = Frac.of(o); return Math.sign(this.n * b.d - b.n * this.d); }
  get isInt() { return this.d === 1; }
  get value() { return this.n / this.d; }
  // Safe to compute with: both parts are well inside JS's exact integer range.
  get safe() { return Math.abs(this.n) < 1e12 && this.d < 1e12; }
  // Ends after at most `maxDp` decimal places (denominator only has 2s and 5s).
  terminates(maxDp = 4) {
    let d = this.d, twos = 0, fives = 0;
    while (d % 2 === 0) { d /= 2; twos++; }
    while (d % 5 === 0) { d /= 5; fives++; }
    return d === 1 && Math.max(twos, fives) <= maxDp;
  }
  // "12", "-0.375" (terminating) or "7/12".
  toString() {
    if (this.d === 1) return String(this.n);
    if (this.terminates(6)) return decimalString(this);
    return `${this.n}/${this.d}`;
  }
  // Canonical form stored with a question: "p" or "p/q".
  key() { return this.d === 1 ? String(this.n) : `${this.n}/${this.d}`; }
}

function decimalString(f: Frac) {
  const neg = f.n < 0;
  let n = Math.abs(f.n);
  const whole = Math.floor(n / f.d);
  n -= whole * f.d;
  let digits = "";
  for (let i = 0; i < 6 && n !== 0; i++) {
    n *= 10;
    digits += Math.floor(n / f.d);
    n %= f.d;
  }
  return `${neg ? "-" : ""}${whole}${digits ? `.${digits}` : ""}`;
}

// ---------- Reading what the student typed ----------
// Accepts "42", "-7", "−7", "0.375", ".5", "3/8", "-3/8", "1,250". Returns null for anything else.
export function parseAnswer(raw: string): Frac | null {
  const s = raw.replace(/[\s,]/g, "").replace(/[−–]/g, "-");
  if (!s) return null;
  const frac = /^(-?\d+)\/(-?\d+)$/.exec(s);
  if (frac) {
    const d = Number(frac[2]);
    return d === 0 ? null : new Frac(Number(frac[1]), d);
  }
  const dec = /^(-?)(\d*)(?:\.(\d+))?$/.exec(s);
  if (!dec || (!dec[2] && !dec[3])) return null;
  const places = dec[3]?.length ?? 0;
  if (places > 9 || (dec[2]?.length ?? 0) > 12) return null;
  const n = Number(`${dec[2] || "0"}${dec[3] ?? ""}`);
  return new Frac(dec[1] ? -n : n, 10 ** places);
}

// Is `given` the right answer? Numbers compare exactly (so "0.5" = "1/2"); text choices compare as text.
export function isCorrect(answer: string, given: string | null) {
  if (given === null) return false;
  const a = parseAnswer(answer);
  const g = parseAnswer(given);
  if (a && g) return a.eq(g);
  return answer.trim() === given.trim();
}

// Plain-language number for the screen: minus signs as "−", thousands as "1,250".
export function show(x: number | Frac | string) {
  const s = typeof x === "string" ? x : Frac.of(x).toString();
  return s.replace(/^-/, "−").replace(/(?<![\d.])(\d{4,})/g, (m) => Number(m).toLocaleString("en-IN"));
}
