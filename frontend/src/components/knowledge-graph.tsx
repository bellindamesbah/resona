"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, GitBranch, X } from "lucide-react";
import { api } from "@/lib/api";
import type { GraphData, GraphNode as GNode } from "@/types";

const NODE_COLORS: Record<string, string> = {
  concept: "#f4a261",
  method: "#2a9d8f",
  benchmark: "#e9c46a",
  theory: "#264653",
  paper: "#e76f51",
  author: "#606c38",
};

interface KnowledgeGraphProps {
  projectId: number | null;
}

export function KnowledgeGraph({ projectId }: KnowledgeGraphProps) {
  const [graphData, setGraphData] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [selectedNode, setSelectedNode] = useState<GNode | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<cytoscape.Core | null>(null);

  const loadGraph = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await api.graph.get(projectId);
      setGraphData(data);
    } catch {
      /* empty */
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadGraph();
  }, [loadGraph]);

  useEffect(() => {
    if (!graphData || !containerRef.current || graphData.nodes.length === 0) return;

    let mounted = true;

    (async () => {
      const cytoscape = (await import("cytoscape")).default;

      if (!mounted || !containerRef.current) return;

      if (cyRef.current) {
        cyRef.current.destroy();
      }

      const elements = [
        ...graphData.nodes.map((n) => ({
          data: {
            id: `n${n.id}`,
            label: n.label,
            nodeType: n.node_type,
            color: NODE_COLORS[n.node_type] || NODE_COLORS.concept,
          },
        })),
        ...graphData.edges.map((e) => ({
          data: {
            id: `e${e.id}`,
            source: `n${e.source_node_id}`,
            target: `n${e.target_node_id}`,
            label: e.relation_type,
          },
        })),
      ];

      const cy = cytoscape({
        container: containerRef.current,
        elements,
        style: [
          {
            selector: "node",
            style: {
              label: "data(label)",
              "background-color": "data(color)",
              color: "#333",
              "text-valign": "center",
              "text-halign": "center",
              "font-size": "11px",
              "text-wrap": "wrap",
              "text-max-width": "80px",
              width: 50,
              height: 50,
              "border-width": 2,
              "border-color": "#fff",
            },
          },
          {
            selector: "edge",
            style: {
              width: 2,
              "line-color": "#ccc",
              "target-arrow-color": "#ccc",
              "target-arrow-shape": "triangle",
              "curve-style": "bezier",
              label: "data(label)",
              "font-size": "9px",
              color: "#888",
              "text-rotation": "autorotate",
            },
          },
          {
            selector: ":selected",
            style: {
              "border-color": "#000",
              "border-width": 3,
            },
          },
        ],
        layout: {
          name: "cose",
          animate: true,
          animationDuration: 500,
          nodeRepulsion: () => 8000,
          idealEdgeLength: () => 120,
          gravity: 0.25,
        } as cytoscape.LayoutOptions,
      });

      cy.on("tap", "node", (e) => {
        const nodeId = parseInt(e.target.id().replace("n", ""));
        const node = graphData.nodes.find((n) => n.id === nodeId);
        if (node) setSelectedNode(node);
      });

      cy.on("tap", (e) => {
        if (e.target === cy) setSelectedNode(null);
      });

      cyRef.current = cy;
    })();

    return () => {
      mounted = false;
    };
  }, [graphData]);

  const handleGenerate = async () => {
    if (!projectId) return;
    setGenerating(true);
    try {
      const data = await api.graph.generate(projectId);
      setGraphData(data);
    } catch {
      /* empty */
    } finally {
      setGenerating(false);
    }
  };

  if (!projectId) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        Start a research query to build a knowledge graph.
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col p-6 relative">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold">Knowledge Graph</h2>
        <Button onClick={handleGenerate} disabled={generating}>
          {generating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <GitBranch className="h-4 w-4 mr-2" />}
          {graphData && graphData.nodes.length > 0 ? "Regenerate Graph" : "Generate Graph"}
        </Button>
      </div>

      {loading && (
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}

      {!loading && (!graphData || graphData.nodes.length === 0) && (
        <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground">
          <GitBranch className="h-12 w-12 mb-3 opacity-30" />
          <p>No graph data yet. Generate a knowledge graph from your papers.</p>
        </div>
      )}

      {!loading && graphData && graphData.nodes.length > 0 && (
        <>
          <div className="flex gap-2 mb-3 flex-wrap">
            {Object.entries(NODE_COLORS).map(([type, color]) => (
              <div key={type} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: color }} />
                <span className="capitalize">{type}</span>
              </div>
            ))}
          </div>

          <div ref={containerRef} className="flex-1 border rounded-lg bg-white min-h-[400px]" />

          {selectedNode && (
            <Card className="absolute bottom-10 right-10 w-72 p-4 shadow-lg">
              <div className="flex items-center justify-between mb-2">
                <Badge className="capitalize">{selectedNode.node_type}</Badge>
                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setSelectedNode(null)}>
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
              <h4 className="font-medium text-sm">{selectedNode.label}</h4>
              {Object.keys(selectedNode.metadata).length > 0 && (
                <pre className="text-xs text-muted-foreground mt-2 bg-muted p-2 rounded overflow-auto max-h-32">
                  {JSON.stringify(selectedNode.metadata, null, 2)}
                </pre>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}
