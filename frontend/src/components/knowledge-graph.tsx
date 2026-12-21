"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import dagre from "dagre";
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  type Edge,
  type EdgeMarkerType,
  type Node,
  type NodeProps,
} from "@xyflow/react";

import "@xyflow/react/dist/style.css";

import { ApiError, api } from "@/lib/api";
import type { GraphData, GraphNode as GNode, Paper } from "@/types";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  ChevronsUpDown,
  Filter,
  GitBranch,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Telescope,
  Trash2,
  X,
} from "lucide-react";

// ---------------------------------------------------------------------------
// Constants & helpers
// ---------------------------------------------------------------------------

interface KnowledgeGraphProps {
  projectId: number | null;
}

interface ConceptNodeData extends Record<string, unknown> {
  label: string;
  nodeType: string;
  paperCount: number;
  badgeColor: string;
  ringColor: string;
  dim: boolean;
  hit: boolean;
}

const NODE_TYPE_COLORS: Record<string, string> = {
  concept: "#f59e0b",
  method: "#10b981",
  benchmark: "#eab308",
  theory: "#6366f1",
  dataset: "#a855f7",
  paper: "#ef4444",
  author: "#84cc16",
};

const ONTOLOGY_COLORS = [
  "#06b6d4",
  "#f97316",
  "#ec4899",
  "#22c55e",
  "#a855f7",
  "#0ea5e9",
];

const NODE_WIDTH = 200;
const NODE_HEIGHT = 60;
const ONTOLOGY_STORAGE_PREFIX = "resona.kg.ontology.v1.";

interface OntologyGroup {
  id: string;
  label: string;
  terms: string[];
  color: string;
}

function loadOntology(projectId: number): OntologyGroup[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(ONTOLOGY_STORAGE_PREFIX + projectId);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as OntologyGroup[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveOntology(projectId: number, groups: OntologyGroup[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      ONTOLOGY_STORAGE_PREFIX + projectId,
      JSON.stringify(groups),
    );
  } catch {
    /* quota exceeded etc. */
  }
}

function nextOntologyColor(existing: OntologyGroup[]): string {
  const used = new Set(existing.map((g) => g.color));
  return ONTOLOGY_COLORS.find((c) => !used.has(c)) ?? ONTOLOGY_COLORS[0];
}

function ontologyColorFor(label: string, groups: OntologyGroup[]): string | null {
  const lower = label.toLowerCase();
  for (const g of groups) {
    if (g.terms.some((t) => t && lower.includes(t.toLowerCase()))) return g.color;
  }
  return null;
}

function dagreLayout(rawNodes: Node[], rawEdges: Edge[]): Node[] {
  const g = new dagre.graphlib.Graph({ multigraph: true });
  g.setGraph({ rankdir: "LR", nodesep: 50, ranksep: 80, marginx: 20, marginy: 20 });
  g.setDefaultEdgeLabel(() => ({}));

  for (const n of rawNodes) g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  for (const e of rawEdges) g.setEdge(e.source, e.target, {}, e.id);

  dagre.layout(g);

  return rawNodes.map((n) => {
    const pos = g.node(n.id);
    return {
      ...n,
      position: pos
        ? { x: pos.x - NODE_WIDTH / 2, y: pos.y - NODE_HEIGHT / 2 }
        : n.position,
    };
  });
}

function neighborhood(
  startId: string,
  edges: Edge[],
  hops: number,
): { nodes: Set<string>; edges: Set<string> } {
  const nodeSet = new Set<string>([startId]);
  const edgeSet = new Set<string>();
  let frontier = new Set<string>([startId]);
  for (let h = 0; h < hops; h++) {
    const next = new Set<string>();
    for (const e of edges) {
      if (frontier.has(e.source) && !nodeSet.has(e.target)) {
        next.add(e.target);
        nodeSet.add(e.target);
      }
      if (frontier.has(e.target) && !nodeSet.has(e.source)) {
        next.add(e.source);
        nodeSet.add(e.source);
      }
      if (frontier.has(e.source) || frontier.has(e.target)) {
        edgeSet.add(e.id);
      }
    }
    frontier = next;
    if (frontier.size === 0) break;
  }
  return { nodes: nodeSet, edges: edgeSet };
}

// ---------------------------------------------------------------------------
// Custom node
// ---------------------------------------------------------------------------

function ConceptNode({ data, selected }: NodeProps) {
  const d = data as ConceptNodeData;
  return (
    <div
      className={cn(
        "rounded-md border bg-background px-3 py-2 text-xs shadow-sm transition-all",
        d.dim ? "opacity-25" : "opacity-100",
        d.hit && "ring-2 ring-primary ring-offset-1",
        selected && "shadow-md",
      )}
      style={{
        width: NODE_WIDTH,
        minHeight: NODE_HEIGHT,
        borderColor: d.ringColor,
        borderWidth: 2,
      }}
    >
      <Handle type="target" position={Position.Left} className="!bg-foreground/40" />
      <div className="flex items-center gap-1.5 mb-0.5">
        <span
          className="h-2 w-2 rounded-full shrink-0"
          style={{ backgroundColor: d.badgeColor }}
        />
        <span className="capitalize text-[10px] text-muted-foreground">{d.nodeType}</span>
        {d.paperCount > 0 ? (
          <Badge variant="secondary" className="ml-auto text-[10px] gap-1 px-1.5">
            <Layers className="h-2.5 w-2.5" />
            {d.paperCount}
          </Badge>
        ) : null}
      </div>
      <div className="font-medium leading-tight line-clamp-2">{d.label}</div>
      <Handle type="source" position={Position.Right} className="!bg-foreground/40" />
    </div>
  );
}

const NODE_TYPES = { concept: ConceptNode } as const;

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function KnowledgeGraph({ projectId }: KnowledgeGraphProps) {
  return (
    <ReactFlowProvider>
      <KnowledgeGraphInner projectId={projectId} />
    </ReactFlowProvider>
  );
}

function KnowledgeGraphInner({ projectId }: KnowledgeGraphProps) {
  const [graph, setGraph] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(new Set());
  const [focusHops, setFocusHops] = useState<number>(0); // 0 = no focus
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [comparing, setComparing] = useState<number[]>([]);

  const [papers, setPapers] = useState<Paper[]>([]);
  const [ontology, setOntology] = useState<OntologyGroup[]>([]);

  // Load graph + papers in parallel.
  const loadGraph = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    setError(null);
    try {
      const [g, ps] = await Promise.all([
        api.graph.get(projectId),
        api.papers.list(projectId).catch(() => [] as Paper[]),
      ]);
      setGraph(g);
      setPapers(ps);
    } catch (e) {
      const msg =
        e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Failed to load";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (!projectId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOntology(loadOntology(projectId));
  }, [projectId]);

  const handleGenerate = async () => {
    if (!projectId) return;
    setGenerating(true);
    setError(null);
    try {
      const data = await api.graph.generate(projectId);
      setGraph(data);
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message : e instanceof Error ? e.message : "Generation failed",
      );
    } finally {
      setGenerating(false);
    }
  };

  // Available node types in this graph.
  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const n of graph?.nodes ?? []) set.add(n.node_type);
    return Array.from(set);
  }, [graph]);

  // Build React Flow nodes/edges from API data + applied filters.
  const focused = useMemo(() => {
    if (!graph || !selectedNodeId || focusHops <= 0) return null;
    const rfEdges = graph.edges.map((e) => ({
      id: `e-${e.id}`,
      source: `n-${e.source_node_id}`,
      target: `n-${e.target_node_id}`,
    }));
    return neighborhood(selectedNodeId, rfEdges as Edge[], focusHops);
  }, [graph, selectedNodeId, focusHops]);

  const compareIntersection = useMemo(() => {
    if (comparing.length < 2 || !graph) return null;
    const nodeIds = new Set<string>();
    for (const n of graph.nodes) {
      const ids = new Set((n.metadata?.paper_ids ?? []) as number[]);
      if (comparing.every((pid) => ids.has(pid))) {
        nodeIds.add(`n-${n.id}`);
      }
    }
    return nodeIds;
  }, [comparing, graph]);

  const computed = useMemo(() => {
    if (!graph) return { nodes: [] as Node[], edges: [] as Edge[] };
    const lowerSearch = search.trim().toLowerCase();

    const visibleNodeIds = new Set<string>();
    const baseNodes = graph.nodes
      .filter((n) => !hiddenTypes.has(n.node_type))
      .filter((n) => {
        if (focused) return focused.nodes.has(`n-${n.id}`);
        if (compareIntersection) return compareIntersection.has(`n-${n.id}`);
        return true;
      });
    for (const n of baseNodes) visibleNodeIds.add(`n-${n.id}`);

    const ringColor = (n: GNode) =>
      ontologyColorFor(n.label, ontology) ??
      NODE_TYPE_COLORS[n.node_type] ??
      NODE_TYPE_COLORS.concept;

    const rawNodes: Node[] = baseNodes.map((n) => {
      const hit = lowerSearch.length > 0 && n.label.toLowerCase().includes(lowerSearch);
      const dim = lowerSearch.length > 0 && !hit;
      const paperCount = (n.metadata?.paper_ids ?? []).length;
      return {
        id: `n-${n.id}`,
        type: "concept",
        position: { x: 0, y: 0 }, // dagre will overwrite
        data: {
          label: n.label,
          nodeType: n.node_type,
          paperCount,
          badgeColor: NODE_TYPE_COLORS[n.node_type] ?? NODE_TYPE_COLORS.concept,
          ringColor: ringColor(n),
          dim,
          hit,
        } satisfies ConceptNodeData,
      };
    });

    const rawEdges: Edge[] = graph.edges
      .filter((e) => visibleNodeIds.has(`n-${e.source_node_id}`) && visibleNodeIds.has(`n-${e.target_node_id}`))
      .filter((e) => (focused ? focused.edges.has(`e-${e.id}`) : true))
      .map((e) => ({
        id: `e-${e.id}`,
        source: `n-${e.source_node_id}`,
        target: `n-${e.target_node_id}`,
        label: e.relation_type,
        labelStyle: { fontSize: 10, fill: "currentColor" },
        labelBgStyle: { fill: "var(--background)" },
        labelBgPadding: [4, 2],
        animated: false,
        type: "smoothstep",
        markerEnd: { type: "arrowclosed" } as EdgeMarkerType,
        style: { stroke: "rgba(120,120,120,0.6)", strokeWidth: 1.4 },
      }));

    const laidOut = dagreLayout(rawNodes, rawEdges);
    return { nodes: laidOut, edges: rawEdges };
  }, [graph, search, hiddenTypes, focused, compareIntersection, ontology]);

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node>(computed.nodes);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState<Edge>(computed.edges);

  // Re-sync React Flow's internal state whenever the computed view changes.
  useEffect(() => {
    setRfNodes(computed.nodes);
    setRfEdges(computed.edges);
  }, [computed.nodes, computed.edges, setRfNodes, setRfEdges]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId || !graph) return null;
    const numeric = Number(selectedNodeId.replace("n-", ""));
    return graph.nodes.find((n) => n.id === numeric) ?? null;
  }, [selectedNodeId, graph]);

  const selectedPapers = useMemo(() => {
    if (!selectedNode) return [] as Paper[];
    const ids = new Set((selectedNode.metadata?.paper_ids ?? []) as number[]);
    return papers.filter((p) => ids.has(p.id));
  }, [selectedNode, papers]);

  const updateOntology = useCallback(
    (next: OntologyGroup[]) => {
      setOntology(next);
      if (projectId) saveOntology(projectId, next);
    },
    [projectId],
  );

  if (!projectId) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground">
        Start a research query to build a knowledge graph.
      </div>
    );
  }

  const empty = !loading && (!graph || graph.nodes.length === 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <Toolbar
        search={search}
        onSearch={setSearch}
        availableTypes={availableTypes}
        hiddenTypes={hiddenTypes}
        onToggleType={(t) => {
          setHiddenTypes((prev) => {
            const next = new Set(prev);
            if (next.has(t)) next.delete(t);
            else next.add(t);
            return next;
          });
        }}
        focusHops={focusHops}
        onFocusHops={setFocusHops}
        selectedActive={!!selectedNodeId}
        comparing={comparing}
        papers={papers}
        onComparingChange={setComparing}
        onGenerate={handleGenerate}
        generating={generating}
        hasGraph={!!graph && graph.nodes.length > 0}
      />

      <div className="grid min-h-0 flex-1 grid-cols-12">
        <div className="relative col-span-12 lg:col-span-8 xl:col-span-9 min-h-[500px] border-t">
          {error ? (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-1.5 text-xs text-destructive flex items-center gap-2">
              <AlertCircle className="h-3 w-3" />
              {error}
            </div>
          ) : null}
          {loading ? (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              Loading graph…
            </div>
          ) : empty ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-muted-foreground">
              <GitBranch className="h-12 w-12 mb-3 opacity-30" />
              <p className="text-sm">No graph yet — generate one from your papers above.</p>
            </div>
          ) : (
            <ReactFlow
              nodes={rfNodes}
              edges={rfEdges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              nodeTypes={NODE_TYPES}
              onNodeClick={(_, node) => setSelectedNodeId(node.id)}
              onPaneClick={() => setSelectedNodeId(null)}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              minZoom={0.2}
              maxZoom={2.5}
              proOptions={{ hideAttribution: true }}
            >
              <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
              <Controls position="bottom-left" />
              <MiniMap
                pannable
                zoomable
                nodeStrokeWidth={2}
                nodeColor={(n) => (n.data as ConceptNodeData).ringColor}
              />
            </ReactFlow>
          )}
        </div>

        <SidePanel
          selectedNode={selectedNode}
          selectedPapers={selectedPapers}
          ontology={ontology}
          onOntologyChange={updateOntology}
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toolbar (queries on the KG)
// ---------------------------------------------------------------------------

interface ToolbarProps {
  search: string;
  onSearch: (v: string) => void;
  availableTypes: string[];
  hiddenTypes: Set<string>;
  onToggleType: (t: string) => void;
  focusHops: number;
  onFocusHops: (n: number) => void;
  selectedActive: boolean;
  comparing: number[];
  papers: Paper[];
  onComparingChange: (next: number[]) => void;
  onGenerate: () => void;
  generating: boolean;
  hasGraph: boolean;
}

function Toolbar(props: ToolbarProps) {
  const {
    search,
    onSearch,
    availableTypes,
    hiddenTypes,
    onToggleType,
    focusHops,
    onFocusHops,
    selectedActive,
    comparing,
    papers,
    onComparingChange,
    onGenerate,
    generating,
    hasGraph,
  } = props;

  const [comparePickerOpen, setComparePickerOpen] = useState(false);

  const togglePaper = (id: number) => {
    const next = comparing.includes(id)
      ? comparing.filter((x) => x !== id)
      : [...comparing, id];
    onComparingChange(next);
  };

  return (
    <div className="border-b px-4 py-2.5 space-y-2 shrink-0">
      <div className="flex items-center gap-2 flex-wrap">
        <h2 className="text-sm font-semibold mr-2">Knowledge graph</h2>

        <div className="relative w-64 max-w-full">
          <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder="Search concepts…"
            className="pl-8 h-8"
          />
        </div>

        {availableTypes.length > 0 ? (
          <div className="flex items-center gap-1 flex-wrap">
            <Filter className="h-3 w-3 text-muted-foreground mr-0.5" />
            {availableTypes.map((t) => {
              const active = !hiddenTypes.has(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => onToggleType(t)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] capitalize transition-colors",
                    active
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground hover:bg-accent",
                  )}
                >
                  <span
                    className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle"
                    style={{ backgroundColor: NODE_TYPE_COLORS[t] ?? NODE_TYPE_COLORS.concept }}
                  />
                  {t}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
          <span>Focus</span>
          <div className="flex rounded-md border overflow-hidden">
            {[0, 1, 2, 3].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => onFocusHops(h)}
                disabled={!selectedActive && h > 0}
                className={cn(
                  "px-2 py-0.5 text-[10px] disabled:opacity-40",
                  focusHops === h ? "bg-foreground text-background" : "hover:bg-accent",
                )}
                title={
                  h === 0
                    ? "Show full graph"
                    : `Show ${h}-hop neighbourhood of selected node`
                }
              >
                {h === 0 ? "all" : `${h} hop`}
              </button>
            ))}
          </div>
        </div>

        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => setComparePickerOpen((v) => !v)}
            className={cn(
              buttonVariants({ size: "sm", variant: "outline" }),
              "gap-1 text-xs",
              comparing.length > 0 && "border-primary text-primary",
            )}
          >
            <ChevronsUpDown className="h-3 w-3" />
            Compare papers ({comparing.length})
          </button>
          <Button onClick={onGenerate} size="sm" disabled={generating}>
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <GitBranch className="h-3.5 w-3.5 mr-1" />
            )}
            {hasGraph ? "Regenerate" : "Generate graph"}
          </Button>
        </div>
      </div>

      {comparePickerOpen ? (
        <div className="rounded-md border bg-card p-2">
          <div className="text-[11px] text-muted-foreground mb-1.5">
            Pick 2+ papers to highlight only the concepts they all share.
          </div>
          <div className="max-h-40 overflow-auto space-y-1">
            {papers.length === 0 ? (
              <div className="text-xs italic text-muted-foreground">No papers in this project yet.</div>
            ) : (
              papers.map((p) => {
                const checked = comparing.includes(p.id);
                return (
                  <label
                    key={p.id}
                    className="flex items-start gap-2 text-xs cursor-pointer hover:bg-accent rounded px-1.5 py-1"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePaper(p.id)}
                      className="mt-0.5 accent-primary"
                    />
                    <span className="line-clamp-2">{p.title}</span>
                  </label>
                );
              })
            )}
          </div>
          {comparing.length > 0 ? (
            <div className="mt-2 flex justify-end">
              <Button size="sm" variant="ghost" onClick={() => onComparingChange([])}>
                Clear selection
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Right side panel (selection details + ontology editor)
// ---------------------------------------------------------------------------

interface SidePanelProps {
  selectedNode: GNode | null;
  selectedPapers: Paper[];
  ontology: OntologyGroup[];
  onOntologyChange: (next: OntologyGroup[]) => void;
}

function SidePanel({ selectedNode, selectedPapers, ontology, onOntologyChange }: SidePanelProps) {
  return (
    <aside className="col-span-12 lg:col-span-4 xl:col-span-3 border-t border-l-0 lg:border-l min-h-0 flex flex-col">
      <ScrollArea className="min-h-0 flex-1">
        <div className="p-4 space-y-5">
          {selectedNode ? (
            <NodeDetails node={selectedNode} papers={selectedPapers} ontology={ontology} />
          ) : (
            <Card className="p-4">
              <div className="flex items-center gap-2 text-sm font-medium mb-2">
                <Sparkles className="h-4 w-4" />
                Click a node
              </div>
              <p className="text-xs text-muted-foreground">
                Pick a concept on the left to see which papers it shows up in. Use the search,
                filter, focus and compare-papers tools above to query the graph.
              </p>
            </Card>
          )}

          <OntologyEditor ontology={ontology} onChange={onOntologyChange} />
        </div>
      </ScrollArea>
    </aside>
  );
}

function NodeDetails({
  node,
  papers,
  ontology,
}: {
  node: GNode;
  papers: Paper[];
  ontology: OntologyGroup[];
}) {
  const ontoColor = ontologyColorFor(node.label, ontology);
  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-start gap-2">
        <span
          className="mt-0.5 h-3 w-3 rounded-full shrink-0"
          style={{ backgroundColor: NODE_TYPE_COLORS[node.node_type] ?? NODE_TYPE_COLORS.concept }}
        />
        <div className="min-w-0">
          <div className="text-[10px] text-muted-foreground capitalize">{node.node_type}</div>
          <h3 className="text-sm font-semibold leading-snug">{node.label}</h3>
          {ontoColor ? (
            <div className="mt-1 inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: ontoColor }} />
              In your ontology
            </div>
          ) : null}
        </div>
      </div>

      <div>
        <div className="text-[11px] font-medium text-muted-foreground mb-1">
          Papers that mention it ({papers.length})
        </div>
        {papers.length === 0 ? (
          <p className="text-xs italic text-muted-foreground">
            The LLM didn&apos;t attribute any papers — try regenerating after running deep analysis.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {papers.map((p) => (
              <li key={p.id} className="flex items-start justify-between gap-2 text-xs">
                <span className="line-clamp-2">{p.title}</span>
                <Link
                  href={`/papers/${p.id}`}
                  className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "h-6 w-6 shrink-0")}
                  title="Open in Deep Read"
                >
                  <Telescope className="h-3 w-3" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function OntologyEditor({
  ontology,
  onChange,
}: {
  ontology: OntologyGroup[];
  onChange: (next: OntologyGroup[]) => void;
}) {
  const [draftLabel, setDraftLabel] = useState("");
  const [draftTerms, setDraftTerms] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const submit = () => {
    const label = draftLabel.trim();
    const terms = draftTerms
      .split(/[\n,]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!label || terms.length === 0) return;

    if (editingId) {
      onChange(
        ontology.map((g) => (g.id === editingId ? { ...g, label, terms } : g)),
      );
    } else {
      const id = `g-${Date.now().toString(36)}`;
      onChange([...ontology, { id, label, terms, color: nextOntologyColor(ontology) }]);
    }
    setDraftLabel("");
    setDraftTerms("");
    setEditingId(null);
  };

  const startEdit = (g: OntologyGroup) => {
    setEditingId(g.id);
    setDraftLabel(g.label);
    setDraftTerms(g.terms.join(", "));
  };

  const remove = (id: string) => {
    onChange(ontology.filter((g) => g.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setDraftLabel("");
      setDraftTerms("");
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="space-y-1">
        <div className="text-sm font-medium">Your ontology</div>
        <p className="text-[11px] text-muted-foreground">
          Group concepts you care about. Matching nodes get coloured by your group so you can see
          how papers cluster around your own taxonomy. Stored locally per project.
        </p>
      </div>

      {ontology.length > 0 ? (
        <ul className="space-y-1.5">
          {ontology.map((g) => (
            <li key={g.id} className="flex items-start gap-2 rounded-md border px-2 py-1.5 text-xs">
              <span
                className="mt-0.5 h-3 w-3 rounded-full shrink-0"
                style={{ backgroundColor: g.color }}
              />
              <div className="min-w-0 flex-1">
                <div className="font-medium">{g.label}</div>
                <div className="text-[10px] text-muted-foreground line-clamp-2">
                  {g.terms.join(", ")}
                </div>
              </div>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => startEdit(g)}>
                <Pencil className="h-3 w-3" />
              </Button>
              <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => remove(g.id)}>
                <Trash2 className="h-3 w-3" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-2">
        <Input
          value={draftLabel}
          onChange={(e) => setDraftLabel(e.target.value)}
          placeholder='Group label, e.g. "Optimization"'
          className="h-8 text-xs"
        />
        <Textarea
          value={draftTerms}
          onChange={(e) => setDraftTerms(e.target.value)}
          placeholder="Terms — comma- or newline-separated. Substring match, case-insensitive."
          className="min-h-[60px] text-xs"
        />
        <div className="flex items-center justify-between gap-2">
          {editingId ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditingId(null);
                setDraftLabel("");
                setDraftTerms("");
              }}
            >
              <X className="h-3 w-3 mr-1" />
              Cancel
            </Button>
          ) : (
            <span className="text-[10px] text-muted-foreground">
              {ontology.length}/{ONTOLOGY_COLORS.length} groups
            </span>
          )}
          <Button size="sm" onClick={submit} disabled={!draftLabel.trim() || !draftTerms.trim()}>
            <Plus className="h-3 w-3 mr-1" />
            {editingId ? "Save group" : "Add group"}
          </Button>
        </div>
      </div>
    </Card>
  );
}
