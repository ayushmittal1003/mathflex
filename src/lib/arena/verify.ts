import { Frac } from "./core";

// An independent calculator for the machine form of each expression question ("(3+4)*2-6/3",
// "(-3)^2", "(3/4)+0.5"). Generators build a question and its answer one way; this parses the
// expression text from scratch and evaluates it exactly, and the two must agree.
// Grammar: expr = term (("+"|"-") term)* ; term = unary (("*"|"/") unary)* ;
//          unary = "-" unary | power ; power = atom ("^" unary)? ; atom = number | "(" expr ")"
export function evalExpr(src: string): Frac {
  const s = src.replace(/\s+/g, "");
  let i = 0;
  const peek = () => s[i];
  const eat = (c: string) => {
    if (s[i] !== c) throw new Error(`expected ${c} at ${i} in ${src}`);
    i++;
  };

  function number(): Frac {
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error(`number expected at ${i} in ${src}`);
    i += m[0].length;
    const [whole, dec = ""] = m[0].split(".");
    return new Frac(Number(whole + dec), 10 ** dec.length);
  }
  function atom(): Frac {
    if (peek() === "(") {
      eat("(");
      const v = expr();
      eat(")");
      return v;
    }
    return number();
  }
  function power(): Frac {
    const base = atom();
    if (peek() !== "^") return base;
    eat("^");
    const e = unary();
    if (!e.isInt) throw new Error("fractional exponent");
    return e.n >= 0 ? base.pow(e.n) : new Frac(1).div(base.pow(-e.n));
  }
  function unary(): Frac {
    if (peek() === "-") {
      eat("-");
      return new Frac(0).sub(unary());
    }
    return power();
  }
  function term(): Frac {
    let v = unary();
    while (peek() === "*" || peek() === "/") {
      const op = s[i++];
      const r = unary();
      v = op === "*" ? v.mul(r) : v.div(r);
    }
    return v;
  }
  function expr(): Frac {
    let v = term();
    while (peek() === "+" || peek() === "-") {
      const op = s[i++];
      const r = term();
      v = op === "+" ? v.add(r) : v.sub(r);
    }
    return v;
  }

  const v = expr();
  if (i !== s.length) throw new Error(`unexpected ${s[i]} at ${i} in ${src}`);
  return v;
}

export function isPrime(n: number) {
  if (n < 2 || !Number.isInteger(n)) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}
