import { isListedThreadLineage } from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  resolveThreadRequest,
} from "@t3tools/client-runtime/state/thread-status";

const TAIL_BLOCKS = 4;

const ASKS_WITHOUT_QUESTION_MARK =
  /\b(?:let me know|tell me) (?:which|whether|what|how|when|where)\b|\bwaiting (?:for|on) your\b/i;
const COURTESY = /\banything else\b|\bmake sense\?$|\bany (?:other |more )?questions\?$/i;

const withoutCode = (markdown: string) =>
  markdown.replace(/^( *)(```|~~~)[\s\S]*?(?:^\1\2.*$|(?![\s\S]))/gm, "");

const plainText = (markdown: string) =>
  markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^ {0,3}(?:#{1,6}|>)\s+/gm, "")
    .replace(/(\*\*|__|`)/g, "")
    .trim();

const sentencesOf = (text: string) =>
  text
    .split(/(?<=[.!?？]["')\]*_]*)\s+|\n+/)
    .map((sentence) => sentence.replace(/^(?:[-*+]|\d+[.)])\s+/, "").trim())
    .filter((sentence) => sentence !== "");

const asks = (sentence: string) =>
  (/[?？]["')\]*_]*$/.test(sentence) || ASKS_WITHOUT_QUESTION_MARK.test(sentence)) &&
  !COURTESY.test(sentence);

/**
 * The question a reply ends on, or null. Agents mostly ask in prose, which the server does not
 * mark, so this is a guess from the last few paragraphs: it misses some and flags some that
 * need no answer.
 */
export function findReplyQuestion(markdown: string): string | null {
  return (
    withoutCode(markdown)
      .split(/\n\s*\n/)
      .map(plainText)
      .filter((block) => block !== "" && !/^[-*_\s]+$/.test(block))
      .slice(-TAIL_BLOCKS)
      .flatMap(sentencesOf)
      .findLast(asks) ?? null
  );
}

/** A finished reply can hold a question; a thread with a status of its own already says so. */
export const mayEndInQuestion = (thread: EnvironmentThreadShell): boolean =>
  thread.archivedAt === null &&
  thread.settledOverride !== "settled" &&
  isListedThreadLineage(thread.lineage) &&
  resolveThreadRequest(thread) === null &&
  resolveThreadListStatus(thread) === "ready" &&
  !thread.hasActionableProposedPlan &&
  thread.latestRun?.status === "completed" &&
  thread.source.latestRunQuiet !== true;
