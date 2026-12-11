import { isElectron } from "../../env";
import type { AetherOverview, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import {
  BrainIcon,
  HistoryIcon,
  LayersIcon,
  NetworkIcon,
  FolderCheckIcon,
  GitBranchIcon,
  RouteIcon,
  ShieldCheckIcon,
  BookOpenIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { useProjects } from "../../state/entities";
import { aether } from "../../state/aether";
import { cn } from "../../lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { AetherBrainPanel } from "./AetherBrainPanel";
import { AetherFallbackPanel } from "./AetherFallbackPanel";
import { AetherGraphPanel } from "./AetherGraphPanel";
import { AetherHistoryPanel } from "./AetherHistoryPanel";
import { AetherSecurityPanel } from "./AetherSecurityPanel";
import { AetherWorkspaceIntegrityPanel } from "./AetherWorkspaceIntegrityPanel";
import { AetherWorktreesPanel } from "./AetherWorktreesPanel";
import { AetherSkillsPanel } from "./AetherSkillsPanel";
import { useAetherAction, useAetherQuery } from "./useAether";

export const AETHER_SECTIONS = [
  "overview",
  "brain",
  "history",
  "graph",
  "skills",
  "security",
  "fallback",
  "workspace",
  "worktrees",
] as const;
export type AetherSection = (typeof AETHER_SECTIONS)[number];

export interface AetherPanelProps {
  readonly target: { readonly environmentId: EnvironmentId };
  readonly projectId: ProjectId;
  readonly overview: AetherOverview | null;
  readonly onChanged: () => void;
}

export function AetherWorkspacePage(props: {
  readonly project?: string | undefined;
  readonly section?: AetherSection | undefined;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const projects = useProjects();
  const selected =
    projects.find((project) => `${project.environmentId}:${project.id}` === props.project) ??
    projects[0] ??
    null;
  const section = props.section ?? "overview";
  const target = selected ? { environmentId: selected.environmentId } : null;
  const overview = useAetherQuery(
    aether.overview,
    target,
    selected ? { projectId: selected.id } : null,
    selected ? `overview:${selected.id}` : "",
  );
  const go = (next: { project?: string; section?: AetherSection }) =>
    void navigate({
      to: "/aether",
      search: {
        project:
          next.project ?? (selected ? `${selected.environmentId}:${selected.id}` : undefined),
        section: next.section ?? section,
      },
    });

  const sections: ReadonlyArray<{
    id: AetherSection;
    label: string;
    icon: ReactNode;
    count?: number | undefined;
  }> = [
    {
      id: "overview",
      label: gt("Overview", { $context: "Aether workspace section" }),
      icon: <LayersIcon />,
    },
    {
      id: "brain",
      label: gt("Project Brain"),
      icon: <BrainIcon />,
      count: overview.data?.memoryCount,
    },
    {
      id: "history",
      label: gt("History", { $context: "past AI sessions" }),
      icon: <HistoryIcon />,
      count: overview.data?.historySessionCount,
    },
    {
      id: "graph",
      label: gt("Knowledge graph"),
      icon: <NetworkIcon />,
      count: overview.data?.graph.nodes,
    },
    {
      id: "skills",
      label: gt("Skills", { $context: "agent skill library" }),
      icon: <BookOpenIcon />,
      count: overview.data?.skillCount,
    },
    {
      id: "security",
      label: gt("Security Center"),
      icon: <ShieldCheckIcon />,
      count: overview.data?.openFindingCount,
    },
    { id: "fallback", label: gt("Provider fallback"), icon: <RouteIcon /> },
    { id: "workspace", label: gt("Workspace directory"), icon: <FolderCheckIcon /> },
    { id: "worktrees", label: gt("Worktrees"), icon: <GitBranchIcon /> },
  ];

  if (!selected || !target) {
    return (
      <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
        <Empty className="h-full">
          <EmptyHeader>
            <EmptyTitle>
              <T>No projects yet</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>
                Add a project folder to build its Project Brain, index its history and run security
                checks.
              </T>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </SidebarInset>
    );
  }

  const panelProps: AetherPanelProps = {
    target,
    projectId: selected.id,
    overview: overview.data,
    onChanged: overview.reload,
  };

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <div className="flex h-full min-h-0 w-full flex-col">
        <header
          className={cn(
            "flex items-center gap-3 border-b border-border px-5 py-3",
            isElectron && "drag-region wco:pr-(--workspace-native-controls-inset)",
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              <T>Aether workspace</T>
            </div>
            <select
              aria-label={gt("Project")}
              className="mt-0.5 max-w-full truncate bg-transparent text-lg font-semibold outline-none"
              value={`${selected.environmentId}:${selected.id}`}
              onChange={(event) => go({ project: event.target.value })}
            >
              {projects.map((project) => (
                <option
                  key={`${project.environmentId}:${project.id}`}
                  value={`${project.environmentId}:${project.id}`}
                >
                  {project.title}
                </option>
              ))}
            </select>
            <div className="truncate font-mono text-xs text-muted-foreground">
              {selected.workspaceRoot}
            </div>
          </div>
          {overview.loading ? <Spinner className="size-4" /> : null}
        </header>
        <div className="flex min-h-0 flex-1">
          <nav
            aria-label={gt("Aether sections")}
            className="flex w-52 shrink-0 flex-col gap-0.5 border-r border-border p-2"
          >
            {sections.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => go({ section: entry.id })}
                aria-current={entry.id === section ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-4",
                  entry.id === section && "bg-accent font-medium text-foreground",
                )}
              >
                {entry.icon}
                <span className="flex-1 truncate">{entry.label}</span>
                {entry.count ? (
                  <span className="text-xs tabular-nums text-muted-foreground">{entry.count}</span>
                ) : null}
              </button>
            ))}
          </nav>
          <main className="min-w-0 flex-1 overflow-y-auto">
            {overview.error ? (
              <div className="m-5 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive-foreground">
                {overview.error}
              </div>
            ) : null}
            {section === "overview" ? (
              <AetherOverviewPanel {...panelProps} onNavigate={(next) => go({ section: next })} />
            ) : null}
            {section === "brain" ? <AetherBrainPanel {...panelProps} /> : null}
            {section === "history" ? <AetherHistoryPanel {...panelProps} /> : null}
            {section === "graph" ? <AetherGraphPanel {...panelProps} /> : null}
            {section === "skills" ? <AetherSkillsPanel {...panelProps} /> : null}
            {section === "security" ? <AetherSecurityPanel {...panelProps} /> : null}
            {section === "fallback" ? <AetherFallbackPanel {...panelProps} /> : null}
            {section === "workspace" ? <AetherWorkspaceIntegrityPanel {...panelProps} /> : null}
            {section === "worktrees" ? <AetherWorktreesPanel {...panelProps} /> : null}
          </main>
        </div>
      </div>
    </SidebarInset>
  );
}

function Stat(props: { label: string; value: ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="rounded-lg border border-border bg-card px-4 py-3 text-left hover:border-foreground/20"
    >
      <div className="text-2xl font-semibold tabular-nums">{props.value}</div>
      <div className="text-xs text-muted-foreground">{props.label}</div>
    </button>
  );
}

function AetherOverviewPanel(
  props: AetherPanelProps & { onNavigate: (section: AetherSection) => void },
) {
  const gt = useGT();
  const onboard = useAetherAction(aether.brainOnboard, props.target);
  const indexHistory = useAetherAction(aether.historyIndex, props.target);
  const profile = props.overview?.profile ?? null;
  const initialize = async () => {
    const result = await onboard.invoke({ projectId: props.projectId });
    if (result) {
      await indexHistory.invoke({ projectId: props.projectId });
      props.onChanged();
    }
  };
  return (
    <div className="flex max-w-5xl flex-col gap-6 p-5">
      <section className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">
            {profile ? (
              <T>Project Brain is initialized</T>
            ) : (
              <T>Initialize this project&apos;s Brain</T>
            )}
          </h2>
          <p className="text-sm text-muted-foreground">
            {profile ? (
              <T>
                Last analyzed <Var>{new Date(profile.onboardedAt).toLocaleString()}</Var>. Refresh
                after significant changes; your corrections are kept.
              </T>
            ) : (
              <T>
                Aether reads the repository structure, docs, manifests and git history without
                running any project scripts or spending credits, then indexes past Codex, Claude,
                OpenCode and Antigravity sessions for this folder.
              </T>
            )}
          </p>
          {onboard.error || indexHistory.error ? (
            <p className="mt-1 text-sm text-destructive-foreground">
              {onboard.error ?? indexHistory.error}
            </p>
          ) : null}
        </div>
        <Button
          onClick={() => void initialize()}
          disabled={onboard.pending || indexHistory.pending}
        >
          {onboard.pending || indexHistory.pending ? <Spinner className="size-4" /> : <BrainIcon />}
          {profile ? gt("Refresh Brain") : gt("Initialize Brain")}
        </Button>
      </section>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat
          label={gt("Memories")}
          value={props.overview?.memoryCount ?? "–"}
          onClick={() => props.onNavigate("brain")}
        />
        <Stat
          label={gt("Past sessions")}
          value={props.overview?.historySessionCount ?? "–"}
          onClick={() => props.onNavigate("history")}
        />
        <Stat
          label={gt("Graph nodes")}
          value={props.overview?.graph.nodes ?? "–"}
          onClick={() => props.onNavigate("graph")}
        />
        <Stat
          label={gt("Skills", { $context: "agent skill library" })}
          value={props.overview?.skillCount ?? "–"}
          onClick={() => props.onNavigate("skills")}
        />
        <Stat
          label={gt("Open findings")}
          value={props.overview?.openFindingCount ?? "–"}
          onClick={() => props.onNavigate("security")}
        />
      </div>
      {profile ? (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-border p-4">
            <h3 className="mb-2 text-sm font-semibold">
              <T>Technology</T>
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {profile.languages.slice(0, 8).map((entry) => (
                <Badge key={entry.language} variant="outline">
                  {entry.language} · {entry.files}
                </Badge>
              ))}
              {profile.frameworks.map((framework) => (
                <Badge key={framework} variant="info">
                  {framework}
                </Badge>
              ))}
            </div>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-muted-foreground">
                <T>Files</T>
              </dt>
              <dd className="tabular-nums">{profile.fileCount}</dd>
              <dt className="text-muted-foreground">
                <T>Package managers</T>
              </dt>
              <dd>{profile.packageManagers.join(", ") || "–"}</dd>
              <dt className="text-muted-foreground">
                <T>Security profiles</T>
              </dt>
              <dd>{profile.securityProfiles.join(", ") || "–"}</dd>
              <dt className="text-muted-foreground">
                <T>Git</T>
              </dt>
              <dd className="truncate font-mono text-xs">
                {profile.git
                  ? `${profile.git.branch ?? "?"} @ ${profile.git.head?.slice(0, 10) ?? "?"}`
                  : "–"}
              </dd>
            </dl>
          </div>
          <div className="rounded-lg border border-border p-4">
            <h3 className="mb-2 text-sm font-semibold">
              <T>Context delivered to providers</T>
            </h3>
            {props.overview && props.overview.deliveries.length > 0 ? (
              <ul className="flex flex-col gap-2 text-sm">
                {props.overview.deliveries.slice(0, 6).map((delivery) => (
                  <li key={delivery.at} className="border-b border-border/60 pb-2 last:border-0">
                    <div className="truncate">{delivery.task || gt("(no task text)")}</div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(delivery.at).toLocaleString()} ·{" "}
                      {gt("{count, plural, one {{count} memory} other {{count} memories}}", {
                        count: delivery.memories.length,
                      })}
                      {delivery.skills.length > 0
                        ? ` · ${delivery.skills.map((skill) => skill.split(":").pop()).join(", ")}`
                        : ""}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                <T>
                  New provider sessions and provider switches receive relevant memories and skills
                  automatically. Deliveries appear here.
                </T>
              </p>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
