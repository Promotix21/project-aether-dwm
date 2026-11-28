import type { AetherGraph, AetherGraphNode } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { MinusIcon, PlusIcon, ScanIcon } from "lucide-react";
import { useRef, useState } from "react";

import { aether } from "../../state/aether";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import type { AetherPanelProps } from "./AetherWorkspacePage";
import { useAetherQuery } from "./useAether";

const KIND_COLOR: Record<string, string> = {
  package: "#6366f1",
  dependency: "#94a3b8",
  file: "#0ea5e9",
  document: "#14b8a6",
  requirement: "#f59e0b",
  decision: "#a855f7",
  task: "#84cc16",
  memory: "#64748b",
  session: "#ec4899",
  finding: "#ef4444",
  control: "#f97316",
  skill: "#22c55e",
};
const KINDS = Object.keys(KIND_COLOR);
const MAX_RENDERED = 320;

const seed = (text: string) => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
};

/** A bounded force layout, computed once per graph so nothing repaints continuously. */
const layout = (graph: AetherGraph) => {
  const nodes = graph.nodes.slice(0, MAX_RENDERED);
  const index = new Map(nodes.map((node, i) => [node.id, i]));
  const edges = graph.edges.filter((edge) => index.has(edge.from) && index.has(edge.to));
  const x = nodes.map((node) => (seed(node.id) - 0.5) * 800);
  const y = nodes.map((node) => (seed(`${node.id}y`) - 0.5) * 800);
  const n = nodes.length;
  const iterations = n > 200 ? 90 : 160;
  for (let step = 0; step < iterations; step++) {
    const cooling = 1 - step / iterations;
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const ddx = x[i]! - x[j]!;
        const ddy = y[i]! - y[j]!;
        const d2 = Math.max(ddx * ddx + ddy * ddy, 25);
        const force = 2200 / d2;
        dx[i]! += ddx * force;
        dy[i]! += ddy * force;
        dx[j]! -= ddx * force;
        dy[j]! -= ddy * force;
      }
    }
    for (const edge of edges) {
      const a = index.get(edge.from)!;
      const b = index.get(edge.to)!;
      const ddx = x[b]! - x[a]!;
      const ddy = y[b]! - y[a]!;
      const pull = 0.02;
      dx[a]! += ddx * pull;
      dy[a]! += ddy * pull;
      dx[b]! -= ddx * pull;
      dy[b]! -= ddy * pull;
    }
    for (let i = 0; i < n; i++) {
      dx[i]! -= x[i]! * 0.01;
      dy[i]! -= y[i]! * 0.01;
      const len = Math.hypot(dx[i]!, dy[i]!) || 1;
      const limit = 30 * cooling + 1;
      x[i]! += (dx[i]! / len) * Math.min(len, limit);
      y[i]! += (dy[i]! / len) * Math.min(len, limit);
    }
  }
  // Frame the result: center it and scale it into the viewBox so any graph size starts in view.
  const minX = Math.min(...x, 0);
  const maxX = Math.max(...x, 0);
  const minY = Math.min(...y, 0);
  const maxY = Math.max(...y, 0);
  const fit = Math.min(3, 760 / Math.max(maxX - minX, maxY - minY, 1));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    nodes: nodes.map((node, i) => ({ ...node, x: (x[i]! - cx) * fit, y: (y[i]! - cy) * fit })),
    edges,
    index,
  };
};

export function AetherGraphPanel(props: AetherPanelProps) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState<ReadonlyArray<string>>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const graph = useAetherQuery(
    aether.graphGet,
    props.target,
    {
      projectId: props.projectId,
      ...(query.trim() ? { query } : {}),
      ...(kinds.length > 0 ? { kinds } : {}),
      limit: MAX_RENDERED,
    },
    `graph:${props.projectId}:${query}:${kinds.join(",")}:${props.overview?.graph.edges ?? 0}`,
  );
  const laid = graph.data ? layout(graph.data) : null;
  const selectedNode: AetherGraphNode | undefined = laid?.nodes.find(
    (node) => node.id === selected,
  );
  const related =
    laid && selected
      ? laid.edges.filter((edge) => edge.from === selected || edge.to === selected)
      : [];
  const neighbourIds = new Set(related.flatMap((edge) => [edge.from, edge.to]));
  const labelOf = (id: string) => laid?.nodes.find((node) => node.id === id)?.label ?? id;

  return (
    <div className="flex h-full min-h-0">
      <div className="relative min-w-0 flex-1">
        <div className="absolute top-3 left-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col gap-2">
          <div className="relative w-72">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={gt("Find files, decisions, packages")}
              aria-label={gt("Search graph")}
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() =>
                  setKinds((current) =>
                    current.includes(kind) ? current.filter((k) => k !== kind) : [...current, kind],
                  )
                }
                className={cn(
                  "flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs",
                  kinds.includes(kind)
                    ? "border-foreground/40 text-foreground"
                    : "text-muted-foreground",
                )}
              >
                <span className="size-2 rounded-full" style={{ background: KIND_COLOR[kind] }} />
                {kind}
              </button>
            ))}
          </div>
        </div>
        <div className="absolute right-3 bottom-3 z-10 flex gap-1">
          <Button
            size="icon"
            variant="outline"
            aria-label={gt("Zoom in")}
            onClick={() => setView((v) => ({ ...v, scale: Math.min(4, v.scale * 1.25) }))}
          >
            <PlusIcon />
          </Button>
          <Button
            size="icon"
            variant="outline"
            aria-label={gt("Zoom out")}
            onClick={() => setView((v) => ({ ...v, scale: Math.max(0.15, v.scale / 1.25) }))}
          >
            <MinusIcon />
          </Button>
          <Button
            size="icon"
            variant="outline"
            aria-label={gt("Reset view")}
            onClick={() => setView({ x: 0, y: 0, scale: 1 })}
          >
            <ScanIcon />
          </Button>
        </div>
        {graph.data ? (
          <div className="absolute bottom-3 left-3 z-10 text-xs text-muted-foreground">
            {gt("{shown} of {total} nodes · {edges} evidence-backed relationships", {
              shown: laid?.nodes.length ?? 0,
              total: graph.data.totalNodes,
              edges: graph.data.totalEdges,
            })}
          </div>
        ) : null}
        {graph.loading && !laid ? <Spinner className="absolute top-1/2 left-1/2 size-6" /> : null}
        {laid && laid.nodes.length === 0 ? (
          <p className="absolute top-1/2 left-1/2 w-80 -translate-x-1/2 -translate-y-1/2 text-center text-sm text-muted-foreground">
            <T>
              The graph is built from repository evidence. Initialize the Project Brain to populate
              it.
            </T>
          </p>
        ) : null}
        <svg
          role="img"
          aria-label={gt("Knowledge graph")}
          className="h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
          viewBox="-500 -500 1000 1000"
          onWheel={(event) => {
            const factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
            setView((v) => ({ ...v, scale: Math.min(4, Math.max(0.15, v.scale * factor)) }));
          }}
          onPointerDown={(event) => {
            (event.target as Element).setPointerCapture?.(event.pointerId);
            drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
          }}
          onPointerMove={(event) => {
            if (!drag.current) return;
            const rect = event.currentTarget.getBoundingClientRect();
            const unit = 1000 / Math.min(rect.width, rect.height);
            setView((v) => ({
              ...v,
              x: drag.current!.vx + (event.clientX - drag.current!.x) * unit,
              y: drag.current!.vy + (event.clientY - drag.current!.y) * unit,
            }));
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
        >
          {laid ? (
            <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
              {laid.edges.map((edge) => {
                const a = laid.nodes[laid.index.get(edge.from)!]!;
                const b = laid.nodes[laid.index.get(edge.to)!]!;
                const active =
                  selected !== null && (edge.from === selected || edge.to === selected);
                return (
                  <line
                    key={`${edge.from}|${edge.to}|${edge.kind}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="currentColor"
                    className={active ? "text-foreground" : "text-border"}
                    strokeWidth={(active ? 1.6 : 0.8) / view.scale}
                    opacity={selected && !active ? 0.25 : 0.9}
                  />
                );
              })}
              {laid.nodes.map((node) => {
                const dim = selected !== null && node.id !== selected && !neighbourIds.has(node.id);
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x} ${node.y})`}
                    className="cursor-pointer"
                    opacity={dim ? 0.3 : 1}
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => setSelected(node.id === selected ? null : node.id)}
                  >
                    <circle
                      r={(node.id === selected ? 7 : 5) / Math.sqrt(view.scale)}
                      fill={KIND_COLOR[node.kind] ?? "#94a3b8"}
                      stroke="var(--background)"
                      strokeWidth={1.5 / view.scale}
                    />
                    {view.scale > 0.7 || node.id === selected || neighbourIds.has(node.id) ? (
                      <text
                        x={8 / view.scale}
                        y={3 / view.scale}
                        fontSize={10 / view.scale}
                        className="fill-foreground"
                      >
                        {node.label.length > 40 ? `${node.label.slice(0, 39)}…` : node.label}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          ) : null}
        </svg>
      </div>
      <aside className="w-80 shrink-0 overflow-y-auto border-l border-border p-4">
        {selectedNode ? (
          <div className="flex flex-col gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground uppercase">
                <span
                  className="size-2 rounded-full"
                  style={{ background: KIND_COLOR[selectedNode.kind] }}
                />
                {selectedNode.kind}
              </div>
              <h3 className="text-sm font-semibold break-words">{selectedNode.label}</h3>
              {selectedNode.detail ? (
                <p className="text-xs text-muted-foreground">{selectedNode.detail}</p>
              ) : null}
              <code className="text-2xs break-all text-muted-foreground">{selectedNode.id}</code>
            </div>
            <div>
              <h4 className="mb-1 text-xs font-medium text-muted-foreground">
                <T>Relationships and evidence</T>
              </h4>
              <ul className="flex flex-col gap-1.5">
                {related.map((edge) => (
                  <li
                    key={`${edge.from}|${edge.to}|${edge.kind}`}
                    className="rounded-md border border-border p-2 text-xs"
                  >
                    <button
                      type="button"
                      className="text-left font-medium hover:underline"
                      onClick={() => setSelected(edge.from === selected ? edge.to : edge.from)}
                    >
                      {edge.from === selected
                        ? `${edge.kind} → ${labelOf(edge.to)}`
                        : `${labelOf(edge.from)} → ${edge.kind}`}
                    </button>
                    <div className="mt-0.5 break-all text-muted-foreground">{edge.evidence}</div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            <T>
              Select a node to see its relationships. Every relationship lists the evidence it came
              from: a manifest, an import, a document mention, a citation, a finding or a session
              tool call.
            </T>
          </p>
        )}
      </aside>
    </div>
  );
}
