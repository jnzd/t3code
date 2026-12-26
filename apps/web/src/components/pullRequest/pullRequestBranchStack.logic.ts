import type { PullRequestListEntry, PullRequestStack } from "@t3tools/contracts";

type StackEntry = Pick<
  PullRequestListEntry,
  | "host"
  | "repository"
  | "number"
  | "title"
  | "headBranch"
  | "baseBranch"
  | "state"
  | "isDraft"
  | "stack"
>;

/** Where an open pull request sits among those whose branches build on each other. */
export interface PullRequestBranchPlace {
  /** The open pull request that has to merge first. */
  readonly parent?: { readonly key: string; readonly number: number };
  /** Targets a work branch, but no loaded pull request has that branch as its head. */
  readonly unknownBase?: string;
  readonly children: ReadonlyArray<number>;
  readonly position: number;
  /** Bottom first, like the stacks a host reports. */
  readonly layers: PullRequestStack["layers"];
  readonly base: string;
}

// A release pull request from `develop` must not become the parent of everything into `develop`.
const LONG_LIVED_BRANCH =
  /^(?:main|master|trunk|dev|develop|development|next|staging|stage|production|prod|(?:release|releases|hotfix|support)[/-].+|release)$/iu;
/** A branch this many pull requests target is an integration branch, whatever its name. */
const INTEGRATION_BRANCH_TARGETS = 3;

const repositoryKey = (entry: Pick<StackEntry, "host" | "repository">) =>
  `${entry.host.toLowerCase()}:${entry.repository.toLowerCase()}`;

/** Leaves the environment out: two servers can list the same pull request. */
export const pullRequestBranchKey = (entry: Pick<StackEntry, "host" | "repository" | "number">) =>
  `${repositoryKey(entry)}#${entry.number}`;

export function pullRequestBranchPlaces(
  entries: ReadonlyArray<StackEntry>,
): ReadonlyMap<string, PullRequestBranchPlace> {
  const open = new Map<string, StackEntry>();
  for (const entry of entries) {
    const key = pullRequestBranchKey(entry);
    // The host's own stacks come with their own menu and merge rules.
    if (entry.state === "open" && entry.stack === undefined && !open.has(key)) open.set(key, entry);
  }

  const byHead = new Map<string, StackEntry>();
  const targets = new Map<string, number>();
  for (const entry of open.values()) {
    const repository = repositoryKey(entry);
    const base = `${repository} ${entry.baseBranch}`;
    targets.set(base, (targets.get(base) ?? 0) + 1);
    if (LONG_LIVED_BRANCH.test(entry.headBranch)) continue;
    const head = `${repository} ${entry.headBranch}`;
    const held = byHead.get(head);
    if (held === undefined || entry.number < held.number) byHead.set(head, entry);
  }

  const directParent = (entry: StackEntry) => {
    const parent = byHead.get(`${repositoryKey(entry)} ${entry.baseBranch}`);
    return parent === entry ? undefined : parent;
  };
  const inLoop = (entry: StackEntry) => {
    const seen = new Set([entry]);
    let current = directParent(entry);
    while (current !== undefined && !seen.has(current)) {
      seen.add(current);
      current = directParent(current);
    }
    return current === entry;
  };
  const parents = new Map<StackEntry, StackEntry>();
  const children = new Map<StackEntry, StackEntry[]>();
  for (const entry of open.values()) {
    const parent = directParent(entry);
    if (parent === undefined || inLoop(entry)) continue;
    parents.set(entry, parent);
    children.set(parent, [...(children.get(parent) ?? []), entry]);
  }

  /** Where several build on one, the longest line is the one shown. */
  const longestLineAbove = (entry: StackEntry): ReadonlyArray<StackEntry> =>
    (children.get(entry) ?? [])
      .toSorted((left, right) => left.number - right.number)
      .map((child) => [child, ...longestLineAbove(child)])
      .reduce<ReadonlyArray<StackEntry>>(
        (longest, line) => (line.length > longest.length ? line : longest),
        [],
      );

  const places = new Map<string, PullRequestBranchPlace>();
  for (const [key, entry] of open) {
    const below: StackEntry[] = [];
    for (let at = parents.get(entry); at !== undefined; at = parents.get(at)) below.unshift(at);
    const line = [...below, entry, ...longestLineAbove(entry)];
    const parent = parents.get(entry);
    const unknownBase =
      parent === undefined &&
      directParent(entry) === undefined &&
      !LONG_LIVED_BRANCH.test(entry.baseBranch) &&
      (targets.get(`${repositoryKey(entry)} ${entry.baseBranch}`) ?? 0) <
        INTEGRATION_BRANCH_TARGETS;
    if (line.length === 1 && !unknownBase) continue;
    places.set(key, {
      ...(parent === undefined
        ? {}
        : { parent: { key: pullRequestBranchKey(parent), number: parent.number } }),
      ...(unknownBase ? { unknownBase: entry.baseBranch } : {}),
      children: (children.get(entry) ?? []).map((child) => child.number).toSorted((a, b) => a - b),
      position: below.length + 1,
      layers: line.map((layer) => ({
        number: layer.number,
        title: layer.title,
        isDraft: layer.isDraft,
        headBranch: layer.headBranch,
        state: layer.state,
      })),
      base: line[0]!.baseBranch,
    });
  }
  return places;
}

/**
 * Puts each pull request right below the one it builds on. The set stays where the reader's sort
 * placed its first member.
 */
export function nestPullRequestBranches<Entry extends StackEntry>(
  entries: ReadonlyArray<Entry>,
  places: ReadonlyMap<string, PullRequestBranchPlace>,
): ReadonlyArray<{ readonly entry: Entry; readonly depth: number }> {
  const listed = new Map(entries.map((entry) => [pullRequestBranchKey(entry), entry]));
  const listedParent = (entry: Entry) =>
    listed.get(places.get(pullRequestBranchKey(entry))?.parent?.key ?? "");
  const children = new Map<Entry, Entry[]>();
  for (const entry of entries) {
    const parent = listedParent(entry);
    if (parent !== undefined) children.set(parent, [...(children.get(parent) ?? []), entry]);
  }
  const placed = new Set<Entry>();
  const nested: { entry: Entry; depth: number }[] = [];
  const place = (entry: Entry, depth: number) => {
    if (placed.has(entry)) return;
    placed.add(entry);
    nested.push({ entry, depth });
    for (const child of children.get(entry) ?? []) place(child, depth + 1);
  };
  for (const entry of entries) {
    let bottom = entry;
    for (let at = listedParent(entry); at !== undefined; at = listedParent(at)) bottom = at;
    place(bottom, 0);
  }
  return nested;
}
