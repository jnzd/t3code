import type { PullRequestListEntry } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  nestPullRequestBranches,
  pullRequestBranchKey,
  pullRequestBranchPlaces,
} from "./pullRequestBranchStack.logic";

type Entry = Parameters<typeof pullRequestBranchPlaces>[0][number];

const pr = (
  number: number,
  headBranch: string,
  baseBranch: string,
  extra: Partial<PullRequestListEntry> = {},
): Entry => ({
  host: "bitbucket.org",
  repository: "team/app",
  number,
  title: `PR ${number}`,
  headBranch,
  baseBranch,
  state: "open",
  isDraft: false,
  ...extra,
});

const read = (entries: ReadonlyArray<Entry>) => {
  const places = pullRequestBranchPlaces(entries);
  return {
    place: (entry: Entry) => places.get(pullRequestBranchKey(entry)),
    order: nestPullRequestBranches(entries, places).map(
      ({ entry, depth }) => `${">".repeat(depth)}${entry.number}`,
    ),
  };
};

describe("pull requests that build on each other", () => {
  it("orders a line bottom first, where its first member was listed", () => {
    const top = pr(3, "c", "b");
    const middle = pr(2, "b", "a");
    const bottom = pr(1, "a", "develop");
    const { place, order } = read([
      pr(4, "x", "develop"),
      top,
      pr(5, "y", "develop"),
      bottom,
      middle,
    ]);
    expect(order).toEqual(["4", "1", ">2", ">>3", "5"]);
    expect(place(middle)).toMatchObject({ parent: { number: 1 }, children: [3], position: 2 });
    expect(place(top)?.layers.map((layer) => layer.number)).toEqual([1, 2, 3]);
    expect(place(top)?.base).toBe("develop");
  });

  it("keeps every pull request when several build on one", () => {
    const { place, order } = read([
      pr(3, "c", "a"),
      pr(4, "d", "c"),
      pr(2, "b", "a"),
      pr(1, "a", "main"),
    ]);
    expect(order).toEqual(["1", ">3", ">>4", ">2"]);
    expect(place(pr(1, "a", "main"))?.layers.map((layer) => layer.number)).toEqual([1, 3, 4]);
  });

  it("does not stack work on a release pull request", () => {
    const { place, order } = read([pr(1, "develop", "main"), pr(2, "a", "develop")]);
    expect(order).toEqual(["1", "2"]);
    expect(place(pr(2, "a", "develop"))).toBeUndefined();
  });

  it("stops waiting once the parent is no longer open, and ignores other repositories", () => {
    const child = pr(2, "b", "main");
    expect(
      read([child, pr(1, "main-work", "main", { state: "merged" })]).place(child),
    ).toBeUndefined();
    const other = pr(3, "c", "a");
    expect(
      read([other, pr(1, "a", "main", { repository: "team/else" })]).place(other)?.parent,
    ).toBeUndefined();
  });

  it("names a work branch no loaded pull request owns, but not a shared one", () => {
    const orphan = pr(5, "b", "feature/a");
    expect(read([orphan]).place(orphan)).toMatchObject({ unknownBase: "feature/a" });
    const shared = [pr(1, "a", "v4"), pr(2, "b", "v4"), pr(3, "c", "v4")];
    expect(read(shared).place(shared[0]!)).toBeUndefined();
  });

  it("lists branches that target each other once each", () => {
    expect(read([pr(1, "a", "b"), pr(2, "b", "a"), pr(3, "c", "a")]).order).toEqual([
      "1",
      ">3",
      "2",
    ]);
  });

  it("leaves the host's own stacks alone", () => {
    const stack = { number: 1, position: 2, size: 2, base: "main" };
    const child = pr(2, "b", "a", { stack });
    expect(read([child, pr(1, "a", "main")]).place(child)).toBeUndefined();
  });
});
