import { EnvironmentSupervisor } from "@t3tools/client-runtime/connection";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { createEnvironmentQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { ThreadSnapshotLoader } from "@t3tools/client-runtime/state/threads";
import type { RunId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { AsyncResult } from "effect/reactivity";

import { findReplyQuestion, mayEndInQuestion } from "../components/sidebar/threadQuestion.logic";
import { connectionAtomRuntime } from "../connection/runtime";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useEnvironmentQueryData } from "./query";

interface LastReplyInput {
  readonly threadId: ThreadId;
  /** Part of the cache key only: a thread is read again once it has run again. */
  readonly runId: RunId;
}

class LastReplyUnavailableError extends Schema.TaggedError<LastReplyUnavailableError>()(
  "LastReplyUnavailableError",
  { threadId: Schema.String },
) {}

// Thread lists carry no message text, so each reply costs one thread snapshot.
const replyReads = Semaphore.makeUnsafe(4);

const readQuestion = Effect.fn("web.threadQuestion.read")(function* (threadId: ThreadId) {
  const supervisor = yield* EnvironmentSupervisor.EnvironmentSupervisor;
  const loader = yield* ThreadSnapshotLoader;
  const prepared = yield* SubscriptionRef.get(supervisor.prepared);
  if (Option.isNone(prepared)) return yield* new LastReplyUnavailableError({ threadId });
  const loaded = yield* loader.load(prepared.value, threadId);
  if (loaded._tag === "unavailable") return yield* new LastReplyUnavailableError({ threadId });
  if (loaded._tag === "missing") return null;
  const last = loaded.snapshot.projection.messages
    .filter((message) => message.role !== "system")
    .reduce<(typeof loaded.snapshot.projection.messages)[number] | null>(
      (latest, message) =>
        latest === null ||
        DateTime.toEpochMillis(message.createdAt) >= DateTime.toEpochMillis(latest.createdAt)
          ? message
          : latest,
      null,
    );
  return last?.role === "assistant" ? findReplyQuestion(last.text) : null;
});

const questionAtom = createEnvironmentQueryAtomFamily(connectionAtomRuntime, {
  label: "web:thread-question",
  staleTimeMs: Number.POSITIVE_INFINITY,
  // A row scrolled out of view must not read its thread again on the way back.
  idleTtlMs: 24 * 60 * 60_000,
  execute: (input: LastReplyInput) => replyReads.withPermits(1)(readQuestion(input.threadId)),
});

const questionAtomOf = (thread: EnvironmentThreadShell) =>
  thread.latestRun === null || !mayEndInQuestion(thread)
    ? null
    : questionAtom({
        environmentId: thread.environmentId,
        input: { threadId: thread.id, runId: thread.latestRun.runId },
      });

const DISMISSED_KEY = "t3code:thread-question:dismissed";
const MAX_DISMISSED = 300;
const DismissedRuns = Schema.Array(Schema.String);
const NOTHING_DISMISSED: ReadonlyArray<string> = [];

const dismissedKey = (thread: EnvironmentThreadShell) =>
  `${thread.environmentId}:${thread.id}:${thread.latestRun?.runId ?? ""}`;

/** What the thread's last reply asks, until the thread runs again or the reader dismisses it. */
export function useThreadQuestion(thread: EnvironmentThreadShell, enabled: boolean): string | null {
  const question = useEnvironmentQueryData(enabled ? questionAtomOf(thread) : null);
  const [dismissed] = useLocalStorage(DISMISSED_KEY, NOTHING_DISMISSED, DismissedRuns);
  return dismissed.includes(dismissedKey(thread)) ? null : question;
}

export function useDismissThreadQuestion() {
  const [dismissed, setDismissed] = useLocalStorage(
    DISMISSED_KEY,
    NOTHING_DISMISSED,
    DismissedRuns,
  );
  return {
    /** For a menu about to open; the row has read the answer by then. */
    asksNow: (thread: EnvironmentThreadShell) => {
      const atom = questionAtomOf(thread);
      if (atom === null || dismissed.includes(dismissedKey(thread))) return false;
      return AsyncResult.getOrElse(appAtomRegistry.get(atom), () => null) !== null;
    },
    dismiss: (thread: EnvironmentThreadShell) =>
      setDismissed((current) => [...current, dismissedKey(thread)].slice(-MAX_DISMISSED)),
  };
}
