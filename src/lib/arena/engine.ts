import { Frac, parseAnswer, rng, show, subSeed, isCorrect } from "./core";
import { evalExpr } from "./verify";
import { GENERATORS, type Draft } from "./generators";
import { diffIndex, GAMES, isBuiltIn, type BuiltInGame, type CustomSet, type Difficulty } from "./catalog";

// A question as the game uses it. Built the same way in the browser and on the server from
// (game, difficulty, seed, position), so the server can re-create every question to grade it.
export type Question = {
  i: number; // position in the game
  key: string; // for spotting repeats
  game: BuiltInGame | "custom";
  topic: string;
  skill: string;
  text: string;
  answer: string; // canonical: "12", "3/8", or the exact text of the right choice
  display: string; // the answer as shown on screen
  choices: string[] | null; // set when the question only works as a choice
  decimalOnly: boolean;
  explain: string;
  complexity: number;
};

export type DeckSpec = { game: string; difficulty: Difficulty; seed: number; custom?: CustomSet | null };
const PLAYABLE = Object.keys(GENERATORS) as Exclude<BuiltInGame, "mixed">[];

// Turns a generator's draft into a question, after checking its answer independently.
function finalise(draft: Draft, game: Question["game"], i: number): Question {
  const answer = draft.answer instanceof Frac ? draft.answer : null;
  if (answer) {
    if (!answer.safe) throw new Error("answer too large");
    if (draft.expr && !evalExpr(draft.expr).eq(answer)) throw new Error(`check failed: ${draft.expr}`);
  } else if (draft.choices && !draft.choices.includes(draft.answer as string)) {
    throw new Error("right answer missing from the choices");
  }
  if (draft.check && !draft.check()) throw new Error(`check failed: ${draft.text}`);
  if (draft.choices && new Set(draft.choices).size !== draft.choices.length) throw new Error("repeated choice");
  return {
    i,
    key: `${game}|${draft.text}`,
    game,
    topic: draft.topic,
    skill: draft.skill,
    text: draft.text,
    answer: answer ? answer.key() : (draft.answer as string),
    display: answer ? show(answer) : (draft.answer as string),
    choices: draft.choices ?? null,
    decimalOnly: !!draft.decimalOnly,
    explain: draft.explain,
    complexity: Math.max(1, Math.min(5, draft.complexity)),
  };
}

function customQuestion(set: CustomSet, seed: number, i: number): Question {
  // Every question once in a shuffled order, then a fresh shuffle, so repeats are as far apart as possible.
  const round = Math.floor(i / set.questions.length);
  const order = rng(subSeed(seed, round, 7)).shuffle(set.questions.map((_, k) => k));
  const q = set.questions[order[i % set.questions.length]];
  const num = parseAnswer(q.a);
  const choices = q.choices.length >= 2 ? rng(subSeed(seed, i, 8)).shuffle(q.choices) : null;
  return {
    i, key: `custom|${i}`, game: "custom", topic: set.title, skill: set.title, text: q.q,
    answer: num ? num.key() : q.a.trim(), display: num ? show(num) : q.a.trim(), choices,
    decimalOnly: false, explain: q.explain || `Answer: ${q.a}.`, complexity: 2,
  };
}

// The game's questions in order. `next()` is called once per question; the browser and the server
// call it the same number of times, so both see exactly the same questions.
export function createDeck(spec: DeckSpec) {
  const seen = new Set<string>();
  let i = 0;
  const d = diffIndex(spec.difficulty);
  return {
    next(): Question {
      const index = i++;
      if (spec.custom) return customQuestion(spec.custom, spec.seed, index);
      let last: Question | null = null;
      for (let attempt = 0; attempt < 40; attempt++) {
        const r = rng(subSeed(spec.seed, index, attempt));
        const game = spec.game === "mixed" ? r.pick(PLAYABLE) : spec.game;
        if (!isBuiltIn(game) || game === "mixed") throw new Error(`unknown game ${spec.game}`);
        try {
          const q = finalise(GENERATORS[game](r, d), game, index);
          last = q;
          if (!seen.has(q.key)) {
            seen.add(q.key);
            return q;
          }
        } catch {
          // A question that fails its check is never shown; try another.
        }
      }
      if (last) return last; // tiny pools can run out of new questions; a repeat beats nothing
      throw new Error(`could not make a question for ${spec.game}`);
    },
  };
}

export function questionsFor(spec: DeckSpec, n: number) {
  const deck = createDeck(spec);
  return Array.from({ length: n }, () => deck.next());
}

// Four options for multiple choice: the answer and three believable near-misses.
export function optionsFor(q: Question, seed: number): string[] {
  if (q.choices) return q.choices;
  const r = rng(subSeed(seed, q.i, 99));
  const a = parseAnswer(q.answer);
  if (!a) return [q.display];
  const v = a.value;
  const cands: Frac[] = [];
  const add = (x: Frac) => { if (x.safe && !x.eq(a) && !cands.some((c) => c.eq(x))) cands.push(x); };
  if (a.isInt) {
    const mag = Math.max(1, 10 ** Math.floor(Math.log10(Math.abs(v) || 1)));
    for (const off of r.shuffle([1, -1, 2, -2, 10, -10, mag, -mag, 9, -9, 11, -11])) add(a.add(off));
    if (Math.abs(v) >= 10) {
      const digits = String(Math.abs(v)).split("");
      if (digits.length >= 2 && digits[digits.length - 1] !== digits[digits.length - 2]) {
        [digits[digits.length - 1], digits[digits.length - 2]] = [digits[digits.length - 2], digits[digits.length - 1]];
        add(new Frac(Math.sign(v) * Number(digits.join(""))));
      }
    }
    if (v !== 0) add(new Frac(-a.n));
  } else {
    for (const x of [a.add(new Frac(1, a.d)), a.sub(new Frac(1, a.d)), a.mul(10), a.div(10), a.add(1), a.sub(1), new Frac(a.d, a.n === 0 ? 1 : a.n)]) add(x);
  }
  // Prefer near-misses that look like the answer (same sign, same size).
  const pool = r.shuffle(cands).sort((x, y) => Number(Math.sign(y.value) === Math.sign(v)) - Number(Math.sign(x.value) === Math.sign(v)));
  const picked = pool.slice(0, 3).map((x) => show(x));
  return r.shuffle([q.display, ...picked]);
}

// Grading one answer: the same rules in the browser (instant feedback) and on the server (the score).
export function grade(q: Question, given: string | null): boolean {
  if (given === null) return false;
  if (q.decimalOnly && /[/⁄]/.test(given)) return false;
  return isCorrect(q.answer, given);
}

export const gameTitle = (game: string) => (isBuiltIn(game) ? GAMES[game].title : "Custom set");
