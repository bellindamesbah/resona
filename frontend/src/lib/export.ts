import type {
  ChatMessage,
  GraphData,
  Insight,
  Paper,
  ResearchProject,
} from "@/types";

export function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function slug(s: string, max = 40): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, max) || "resona"
  );
}

function bibtexKey(paper: Paper, index: number): string {
  const author = (paper.authors[0] || "anon").split(/\s+/).pop() || "anon";
  const year = (paper.created_at || "").slice(0, 4) || "nd";
  const titleWord = (paper.title || "untitled").split(/\s+/)[0] || "untitled";
  return `${author}${year}${titleWord}_${index + 1}`
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "");
}

function escapeBib(value: string): string {
  return value.replace(/[{}]/g, "");
}

export function papersToBibtex(papers: Paper[]): string {
  return papers
    .map((p, i) => {
      const lines = [
        `@article{${bibtexKey(p, i)},`,
        `  title = {${escapeBib(p.title)}},`,
        `  author = {${p.authors.map(escapeBib).join(" and ")}},`,
        p.abstract ? `  abstract = {${escapeBib(p.abstract)}},` : "",
        p.url ? `  url = {${p.url}},` : "",
        p.category ? `  keywords = {${escapeBib(p.category)}},` : "",
        `  note = {Source: ${p.source}},`,
        `  year = {${(p.created_at || "").slice(0, 4)}}`,
        `}`,
      ];
      return lines.filter(Boolean).join("\n");
    })
    .join("\n\n");
}

export function chatToMarkdown(project: ResearchProject | null, messages: ChatMessage[]): string {
  const head = project
    ? [`# ${project.query}`, "", `_Project #${project.id} · ${project.created_at}_`, ""]
    : ["# Resona chat export", ""];
  if (project && project.keywords.length > 0) {
    head.push(`**Keywords:** ${project.keywords.join(", ")}`, "");
  }
  const body = messages.map((m) => {
    const role = m.role === "user" ? "You" : m.role === "assistant" ? "Resona" : "System";
    return `### ${role}  \n_${m.timestamp}_\n\n${m.content}`;
  });
  return [...head, ...body].join("\n\n") + "\n";
}

export function insightsToMarkdown(papers: Paper[], insightsByPaper: Map<number, Insight>): string {
  const blocks: string[] = ["# Insights", ""];
  for (const p of papers) {
    const insight = insightsByPaper.get(p.id);
    if (!insight) continue;
    blocks.push(`## ${p.title}`);
    if (p.authors.length) blocks.push(`_${p.authors.join(", ")}_`);
    if (p.url) blocks.push(`[Source](${p.url})`);
    blocks.push("");
    if (insight.summary) blocks.push(`**Summary**\n\n${insight.summary}`);
    pushList(blocks, "Key contributions", insight.key_contributions);
    pushList(blocks, "Mathematical insights", insight.math_insights);
    pushList(blocks, "Benchmarks", insight.benchmarks);
    pushList(blocks, "Open challenges", insight.challenges);
    blocks.push("");
  }
  return blocks.join("\n") + "\n";
}

function pushList(blocks: string[], heading: string, items: string[]) {
  if (!items || items.length === 0) return;
  blocks.push(`**${heading}**`);
  for (const item of items) blocks.push(`- ${item}`);
  blocks.push("");
}

export function graphToJson(graph: GraphData): string {
  return JSON.stringify(graph, null, 2);
}

export const exportFilenames = {
  chat: (project: ResearchProject | null) =>
    `resona-chat-${slug(project?.query ?? "")}.md`,
  papers: (project: ResearchProject | null) =>
    `resona-papers-${slug(project?.query ?? "")}.bib`,
  insights: (project: ResearchProject | null) =>
    `resona-insights-${slug(project?.query ?? "")}.md`,
  graph: (project: ResearchProject | null) =>
    `resona-graph-${slug(project?.query ?? "")}.json`,
};
