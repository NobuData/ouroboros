import type { Metadata } from "next";

import { requireWorkspace } from "@/app/api/access";
import { ControlsStory } from "@/app/workshop/controls-story";

/**
 * The component workshop's flat controls story
 * ([#2035](https://github.com/NobuData/ouroboros/issues/2035)): the button tones, the Soon
 * state, the segmented control and the status chips.
 *
 * Thin, in the shape every workshop route takes — the gate, then a story that reads nothing.
 * The fixture is compiled into
 * [`app/workshop/controls-story.tsx`](../../../workshop/controls-story.tsx).
 *
 * @returns The story, inside the shell's content pane.
 */
export default async function Page() {
  await requireWorkspace();

  return <ControlsStory />;
}

export const metadata: Metadata = {
  title: "Workshop · Flat controls · Ouroboros",
};
