import { generateText } from "ai";
import { getModel } from "./model";
import type { Question } from "./data";
import type { GradeUsage } from "./grader";

// The original grader, retained so baseline and improved runs use the same
// model, data, and evaluation harness.
export type GradeResult = {
  score: number | null;
  raw: string;
};

let lastUsage: GradeUsage = null;

export function consumeLastGradeUsage(): GradeUsage {
  const usage = lastUsage;
  lastUsage = null;
  return usage;
}

export async function gradeAnswer(question: Question, answer: string): Promise<GradeResult> {
  lastUsage = null;
  const { text, usage } = await generateText({
    model: getModel(),
    prompt: `You are a teaching assistant grading a short answer from an intro data structures course.

Question: ${question.text}
What a good answer covers: ${question.rubricSummary}

Student answer:
${answer}

Give a score from 0 to 4. Start your reply with the score, then explain briefly.`,
  });

  const match = text.match(/\d/);
  const score = match ? Number(match[0]) : null;
  lastUsage = typeof usage?.inputTokens === "number" && typeof usage?.outputTokens === "number"
    ? { inputTokens: usage.inputTokens, outputTokens: usage.outputTokens }
    : null;
  return { score: score !== null && score <= 4 ? score : null, raw: text };
}
