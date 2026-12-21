"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Sparkles, Loader2, AlertTriangle, Lightbulb, Calculator, BarChart3 } from "lucide-react";
import { api } from "@/lib/api";
import type { Insight, Paper } from "@/types";

interface InsightsViewProps {
  projectId: number | null;
}

export function InsightsView({ projectId }: InsightsViewProps) {
  const [papers, setPapers] = useState<Paper[]>([]);
  const [insights, setInsights] = useState<Map<number, Insight>>(new Map());
  const [loading, setLoading] = useState<Set<number>>(new Set());
  const [batchLoading, setBatchLoading] = useState(false);

  const loadPapers = useCallback(async () => {
    if (!projectId) return;
    try {
      const data = await api.papers.list(projectId);
      setPapers(data);
      for (const paper of data) {
        try {
          const insight = await api.insights.get(paper.id);
          if (insight) setInsights((prev) => new Map(prev).set(paper.id, insight));
        } catch {
          /* empty */
        }
      }
    } catch {
      /* empty */
    }
  }, [projectId]);

  useEffect(() => {
    loadPapers();
  }, [loadPapers]);

  const generateInsight = async (paperId: number) => {
    setLoading((prev) => new Set(prev).add(paperId));
    try {
      const insight = await api.insights.generate(paperId);
      setInsights((prev) => new Map(prev).set(paperId, insight));
    } catch {
      /* empty */
    } finally {
      setLoading((prev) => {
        const next = new Set(prev);
        next.delete(paperId);
        return next;
      });
    }
  };

  const generateAll = async () => {
    if (!projectId) return;
    setBatchLoading(true);
    try {
      const results = await api.insights.batchGenerate(projectId);
      const map = new Map(insights);
      for (const insight of results) {
        map.set(insight.paper_id, insight);
      }
      setInsights(map);
    } catch {
      /* empty */
    } finally {
      setBatchLoading(false);
    }
  };

  if (!projectId) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground">
        Start a research query to generate insights.
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold">AI-Generated Insights</h2>
        <Button onClick={generateAll} disabled={batchLoading || papers.length === 0}>
          {batchLoading ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Sparkles className="h-4 w-4 mr-2" />}
          Generate All Insights
        </Button>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 max-w-3xl">
          {papers.map((paper) => {
            const insight = insights.get(paper.id);
            const isLoading = loading.has(paper.id);

            return (
              <Card key={paper.id} className="p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1 mr-4">
                    <h3 className="font-medium text-sm">{paper.title}</h3>
                    <p className="text-xs text-muted-foreground mt-1">{paper.authors.join(", ")}</p>
                  </div>
                  {!insight && (
                    <Button variant="outline" size="sm" onClick={() => generateInsight(paper.id)} disabled={isLoading}>
                      {isLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    </Button>
                  )}
                </div>

                {insight && (
                  <>
                    <Separator className="mb-3" />
                    <p className="text-sm mb-4">{insight.summary}</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {insight.key_contributions.length > 0 && (
                        <InsightSection icon={Lightbulb} title="Key Contributions" items={insight.key_contributions} />
                      )}
                      {insight.math_insights.length > 0 && (
                        <InsightSection icon={Calculator} title="Mathematical Insights" items={insight.math_insights} />
                      )}
                      {insight.benchmarks.length > 0 && (
                        <InsightSection icon={BarChart3} title="Benchmarks" items={insight.benchmarks} />
                      )}
                      {insight.challenges.length > 0 && (
                        <InsightSection icon={AlertTriangle} title="Open Challenges" items={insight.challenges} />
                      )}
                    </div>
                  </>
                )}
              </Card>
            );
          })}

          {papers.length === 0 && (
            <p className="text-center text-muted-foreground py-8">
              No papers available. Run a research query first.
            </p>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}

function InsightSection({
  icon: Icon,
  title,
  items,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  items: string[];
}) {
  return (
    <div className="bg-muted/50 rounded-lg p-3">
      <div className="flex items-center gap-1.5 mb-2">
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="text-xs font-medium">{title}</span>
      </div>
      <ul className="space-y-1">
        {items.map((item, i) => (
          <li key={i} className="text-xs text-muted-foreground">• {item}</li>
        ))}
      </ul>
    </div>
  );
}
