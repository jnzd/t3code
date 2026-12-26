import type { PullRequestRef } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Menu, MenuGroup, MenuGroupLabel, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { PullRequestBranchPlace } from "./pullRequestBranchStack.logic";
import { PullRequestGlyph } from "./pullRequestIcons";
import { PullRequestStackLayers } from "./PullRequestStackLayers";

/** The set of pull requests whose branches build on each other, for hosts without stacks. */
export function PullRequestBranchStackMenu({
  place,
  reference,
  onSelect,
}: {
  readonly place: PullRequestBranchPlace;
  readonly reference: PullRequestRef;
  readonly onSelect?: ((reference: PullRequestRef) => void) | undefined;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const { position, layers, base } = place;
  const size = layers.length;
  if (size < 2) return null;
  const label = gt`${{ position }} of ${{ size }} in merge order`;
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            nativeButton={false}
            render={
              <span
                role="button"
                tabIndex={0}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 text-xs font-normal text-muted-foreground"
              />
            }
            aria-label={label}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <PullRequestGlyph.stack aria-hidden className="size-3" />
            {position}/{size}
          </MenuTrigger>
        }
        label={label}
      />
      <MenuPopup
        align="start"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <MenuGroup>
          <MenuGroupLabel>
            <T>Merge from the bottom up</T>
          </MenuGroupLabel>
          <PullRequestStackLayers
            stack={{ id: "branches", number: layers[0]!.number, url: "branches", base, layers }}
            reference={reference}
            onSelect={
              onSelect === undefined
                ? undefined
                : (target) => {
                    setOpen(false);
                    onSelect(target);
                  }
            }
          />
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

/** The line at the top of an open pull request. */
export function PullRequestBranchStackLine({
  place,
  reference,
  onSelect,
}: {
  readonly place: PullRequestBranchPlace;
  readonly reference: PullRequestRef;
  readonly onSelect?: ((reference: PullRequestRef) => void) | undefined;
}) {
  const { parent, unknownBase, children } = place;
  const link = (number: number) => (
    <Button
      key={number}
      size="xs"
      variant="link"
      disabled={onSelect === undefined}
      onClick={() => onSelect?.({ ...reference, number })}
    >
      #{number}
    </Button>
  );
  return (
    <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-x-2 px-4 text-xs text-muted-foreground">
      <PullRequestBranchStackMenu place={place} reference={reference} onSelect={onSelect} />
      {parent ? (
        <span className="inline-flex items-center">
          <T>
            Waiting for <Var>{link(parent.number)}</Var>
          </T>
        </span>
      ) : unknownBase ? (
        <span className="truncate">
          <T>
            Builds on <Var>{unknownBase}</Var>
          </T>
        </span>
      ) : null}
      {children.length > 0 ? (
        <span className="inline-flex items-center">
          <T>
            Merge before <Var>{children.map(link)}</Var>
          </T>
        </span>
      ) : null}
    </div>
  );
}
