import { mkdirSync, writeFileSync } from "node:fs";
import { loadAnswers, loadQuestions } from "./data";

// Run with `npm run eval -- --baseline` to use the original grader.
const isBaseline = process.argv.includes("--baseline");
const grader = isBaseline ? await import("./grader-baseline") : await import("./grader");
const questions = loadQuestions();
const answers = loadAnswers();

type EvaluationResult = {
  id: string;
  questionId: string;
  professorScore: number;
  aiScore: number | null;
  elapsedMs: number;
  raw: string;
};

const results: EvaluationResult[] = [];
let totalInputTokens = 0;
let totalOutputTokens = 0;
let gradesWithUsage = 0;
const runStartedAt = performance.now();
for (const a of answers) {
  const question = questions.find((q) => q.id === a.questionId)!;
  const gradeStartedAt = performance.now();
  const result = await grader.gradeAnswer(question, a.answer);
  const elapsedMs = performance.now() - gradeStartedAt;
  const usage = grader.consumeLastGradeUsage();
  if (usage) {
    totalInputTokens += usage.inputTokens;
    totalOutputTokens += usage.outputTokens;
    gradesWithUsage += 1;
  }
  results.push({ id: a.id, questionId: a.questionId, professorScore: a.professorScore, aiScore: result.score, elapsedMs, raw: result.raw });
  process.stdout.write(".");
}

const totalElapsedMs = performance.now() - runStartedAt;
const scored = results.filter((r) => r.aiScore !== null);
const exactMatches = scored.filter((r) => r.aiScore === r.professorScore).length;
const withinOne = scored.filter((r) => Math.abs(r.aiScore! - r.professorScore) <= 1).length;
const meanAbsoluteError = scored.length
  ? scored.reduce((sum, r) => sum + Math.abs(r.aiScore! - r.professorScore), 0) / scored.length
  : null;
const byQuestion = Object.fromEntries(questions.map((q) => {
  const group = results.filter((r) => r.questionId === q.id);
  const valid = group.filter((r) => r.aiScore !== null);
  return [q.id, {
    count: group.length,
    exactAgreement: valid.length ? valid.filter((r) => r.aiScore === r.professorScore).length / valid.length : null,
    withinOneAgreement: valid.length ? valid.filter((r) => Math.abs(r.aiScore! - r.professorScore) <= 1).length / valid.length : null,
    meanAbsoluteError: valid.length ? valid.reduce((sum, r) => sum + Math.abs(r.aiScore! - r.professorScore), 0) / valid.length : null,
    unparseable: group.length - valid.length,
  }];
}));
const inputRate = Number.parseFloat(process.env.INPUT_COST_PER_MILLION_USD ?? "");
const outputRate = Number.parseFloat(process.env.OUTPUT_COST_PER_MILLION_USD ?? "");
const expectedModelCalls = answers.filter((a) => a.answer.trim().length > 0).length;
const usageComplete = gradesWithUsage === expectedModelCalls;
const estimatedCostUsd = Number.isFinite(inputRate) && Number.isFinite(outputRate) && usageComplete
  ? totalInputTokens * inputRate / 1_000_000 + totalOutputTokens * outputRate / 1_000_000
  : null;
const summary = {
  model: process.env.MODEL ?? "google:gemini-2.5-flash-lite",
  count: results.length,
  scored: scored.length,
  unparseable: results.length - scored.length,
  exactAgreement: scored.length ? exactMatches / scored.length : null,
  withinOneAgreement: scored.length ? withinOne / scored.length : null,
  meanAbsoluteError,
  totalElapsedMs,
  meanLatencyMs: results.length ? results.reduce((sum, r) => sum + r.elapsedMs, 0) / results.length : null,
  totalInputTokens: usageComplete ? totalInputTokens : null,
  totalOutputTokens: usageComplete ? totalOutputTokens : null,
  gradesWithUsage,
  estimatedCostUsd,
  costNote: estimatedCostUsd === null ? "Set INPUT_COST_PER_MILLION_USD and OUTPUT_COST_PER_MILLION_USD in .env to estimate paid-tier cost; token usage must be available for every grade." : "Estimated from reported token usage and configured paid-tier rates; excludes free-tier credits and other charges.",
  byQuestion,
};

mkdirSync("results", { recursive: true });
const resultsPath = isBaseline ? "results/baseline.json" : "results/latest.json";
const summaryPath = isBaseline ? "results/baseline-summary.json" : "results/summary.json";
writeFileSync(resultsPath, JSON.stringify(results, null, 2));
writeFileSync(summaryPath, JSON.stringify(summary, null, 2));
console.log(`\nGraded ${results.length} answers. Saved ${resultsPath} and ${summaryPath}`);
console.log(JSON.stringify(summary, null, 2));
