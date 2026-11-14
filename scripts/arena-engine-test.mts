// Brain Arena engine check: run with `npx tsx scripts/arena-engine-test.mts`.
// Generates thousands of questions per game and difficulty and checks each one.
import { createDeck, questionsFor, optionsFor, grade } from "../src/lib/arena/engine";
import { GAME_IDS, DIFFICULTIES } from "../src/lib/arena/catalog";
import { parseAnswer } from "../src/lib/arena/core";
import { evalExpr } from "../src/lib/arena/verify";

let failures = 0;
const fail = (msg: string) => { failures++; if (failures < 40) console.log("FAIL", msg); };
const N = Number(process.argv[2] ?? 3000);
const samples: Record<string, string[]> = {};

for (const game of GAME_IDS) for (const difficulty of DIFFICULTIES) {
  for (const seed of [1, 99991]) {
    const deck = createDeck({ game, difficulty, seed });
    const keys = new Set<string>();
    let repeats = 0;
    const topics = new Set<string>();
    for (let i = 0; i < N / 2; i++) {
      const q = deck.next();
      topics.add(q.topic);
      if (keys.has(q.key)) repeats++;
      keys.add(q.key);
      const tag = `${game}/${difficulty}#${i} "${q.text}" = ${q.answer}`;
      if (!q.text || /undefined|NaN|Infinity|null/.test(q.text + q.explain + q.answer)) fail(`bad text ${tag} | ${q.explain}`);
      if (/\+ −|− −(?!\d)|\+ \+|−−|\+ -/.test(q.text)) fail(`awkward signs ${tag}`);
      const num = parseAnswer(q.answer);
      if (q.choices) {
        if (!q.choices.includes(q.display)) fail(`answer not in choices ${tag}`);
        if (q.choices.filter((c) => grade(q, c)).length !== 1) fail(`not exactly one right choice ${tag} [${q.choices}]`);
      } else {
        if (!num) fail(`answer not a number ${tag}`);
        else if (!Number.isFinite(num.value) || Math.abs(num.value) > 1e7) fail(`answer out of range ${tag}`);
        const opts = optionsFor(q, seed);
        if (opts.length !== 4) fail(`${opts.length} options ${tag} [${opts}]`);
        if (opts.filter((o) => grade(q, o)).length !== 1) fail(`options not exactly one right ${tag} [${opts}]`);
        if (!grade(q, q.display)) fail(`display not accepted ${tag} (${q.display})`);
        if (!grade(q, q.answer) && !q.decimalOnly) fail(`answer not accepted ${tag}`);
      }
      if (grade(q, null)) fail(`skip counted as right ${tag}`);
      if (i < 3 && seed === 1) (samples[`${game}/${difficulty}`] ??= []).push(`${q.text}  →  ${q.display}`);
    }
    // A real game is at most ~80 questions (120 s); none may repeat within it.
    for (let s2 = 0; s2 < 40; s2++) {
      // Beginner squares & cubes has ~75 possible questions; a 120 s game rarely reaches 50 of those in 120 s.
      const first = questionsFor({ game, difficulty, seed: seed * 1000 + s2 }, game === "powers" && difficulty === "BEGINNER" ? 50 : 80).map((q) => q.key);
      if (new Set(first).size !== first.length) fail(`${game}/${difficulty} seed ${seed * 1000 + s2}: a repeat within 80 questions`);
    }
    if (seed === 1) console.log(`${game.padEnd(9)} ${difficulty.padEnd(12)} ${keys.size} distinct, ${repeats} repeats, topics: ${[...topics].join(", ")}`);
  }
}

// Browser and server must see identical questions for the same seed.
for (const game of GAME_IDS) {
  const a = questionsFor({ game, difficulty: "ADVANCED", seed: 4242 }, 50).map((q) => q.text + q.answer).join("|");
  const b = questionsFor({ game, difficulty: "ADVANCED", seed: 4242 }, 50).map((q) => q.text + q.answer).join("|");
  if (a !== b) fail(`not deterministic: ${game}`);
}
// The independent calculator itself.
for (const [e, v] of [["2+3*4", "14"], ["(2+3)*4", "20"], ["-3^2", "-9"], ["(-3)^2", "9"], ["(1/2)+(3/4)", "5/4"], ["0.1+0.2", "3/10"], ["2^3^2", "512"], ["((4+5)*3-6)/7", "3"]] as const) {
  if (evalExpr(e).key() !== v) fail(`evalExpr ${e} = ${evalExpr(e).key()}, expected ${v}`);
}
console.log("\nSamples:");
for (const [k, v] of Object.entries(samples)) console.log(`  ${k.padEnd(22)} ${v.join("   |   ")}`);
console.log(failures ? `\n${failures} FAILURES` : "\nAll checks passed.");
process.exit(failures ? 1 : 0);
