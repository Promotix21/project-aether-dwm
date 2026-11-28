import { createFileRoute } from "@tanstack/react-router";

import {
  AETHER_SECTIONS,
  type AetherSection,
  AetherWorkspacePage,
} from "../components/aether/AetherWorkspacePage";

interface AetherSearch {
  readonly project?: string | undefined;
  readonly section?: AetherSection | undefined;
}

export const Route = createFileRoute("/_chat/aether")({
  validateSearch: (search: Record<string, unknown>): AetherSearch => ({
    project: typeof search.project === "string" ? search.project : undefined,
    section: AETHER_SECTIONS.find((section) => section === search.section),
  }),
  component: function AetherRoute() {
    const search = Route.useSearch();
    return <AetherWorkspacePage project={search.project} section={search.section} />;
  },
});
