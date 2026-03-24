"use client";

import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Send,
  Copy,
  ThumbsUp,
  ThumbsDown,
  BookOpen,
  Cpu,
  FlaskConical,
  ChevronRight,
} from "lucide-react";
import type { ChatMessage, ResearchProject } from "@/types";

const EXAMPLE_CATEGORIES = [
  {
    title: "AI & Machine Learning",
    icon: Cpu,
    prompts: [
      "Write a SOTA on reinforcement learning techniques in LLM powered applications",
      "Summarize the top-cited papers on self-supervised learning for robotics from 2023-2025",
      "Identify emerging research gaps in multi-agent reinforcement learning",
    ],
  },
  {
    title: "Quantum Computing & Cryptography",
    icon: FlaskConical,
    prompts: [
      "Summarize the latest advancements in topological quantum computing",
      "Analyze cryptographic vulnerabilities in post-quantum encryption schemes",
      "Investigate the computational complexity of quantum algorithms compared to classical methods",
    ],
  },
  {
    title: "Biotech & Computational Biology",
    icon: BookOpen,
    prompts: [
      "Examine the role of nonlinear dynamics in biological systems",
      "Derive and explain the mathematical models behind protein folding",
      "Analyze the presence of quantum effects in enzyme catalysis and photosynthesis",
    ],
  },
];

interface ChatViewProps {
  project: ResearchProject | null;
  messages: ChatMessage[];
  onSendMessage: (message: string) => void;
  onClarify: (answers: Record<string, string>) => void;
  isLoading: boolean;
}

export function ChatView({ project, messages, onSendMessage, onClarify, isLoading }: ChatViewProps) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSubmit = () => {
    if (!input.trim() || isLoading) return;
    onSendMessage(input.trim());
    setInput("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  if (!project && messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center px-6 max-w-4xl mx-auto w-full">
          <div className="text-center mb-10">
            <div className="flex items-center justify-center gap-2 mb-3">
              <FlaskConical className="h-8 w-8" />
              <h1 className="text-3xl font-semibold">Resona AI Search</h1>
            </div>
            <p className="text-muted-foreground max-w-lg mx-auto">
              An open-source AI research assistant. Define your research area and Resona will fetch,
              organize, and analyze academic papers for you.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full mb-10">
            {EXAMPLE_CATEGORIES.map((cat) => (
              <Card key={cat.title} className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <cat.icon className="h-5 w-5 text-muted-foreground" />
                  <h3 className="font-medium text-sm">{cat.title}</h3>
                </div>
                <div className="space-y-2">
                  {cat.prompts.map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => onSendMessage(prompt)}
                      className="w-full text-left text-xs text-muted-foreground hover:text-foreground p-2 rounded-md hover:bg-accent transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="line-clamp-2">{prompt}</span>
                      <ChevronRight className="h-3 w-3 shrink-0" />
                    </button>
                  ))}
                </div>
              </Card>
            ))}
          </div>
        </div>

        <div className="border-t p-4 max-w-3xl mx-auto w-full">
          <div className="flex gap-2">
            <Textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Describe your research area..."
              className="resize-none min-h-[44px] max-h-32"
              rows={1}
            />
            <Button onClick={handleSubmit} size="icon" disabled={!input.trim() || isLoading}>
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col">
      {project && (
        <div className="border-b px-4 py-2 text-sm text-muted-foreground">
          Model: {project.status === "completed" ? "Analysis Complete" : "Processing..."}
          {project.keywords.length > 0 && (
            <span className="ml-4">
              Keywords:{" "}
              {project.keywords.map((k) => (
                <Badge key={k} variant="secondary" className="ml-1 text-xs">{k}</Badge>
              ))}
            </span>
          )}
        </div>
      )}

      <ScrollArea className="flex-1 p-4">
        <div className="max-w-3xl mx-auto space-y-6">
          {messages.map((msg) => (
            <div key={msg.id} className={`flex gap-3 ${msg.role === "user" ? "justify-end" : ""}`}>
              {msg.role === "assistant" && (
                <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center shrink-0">
                  <FlaskConical className="h-3.5 w-3.5 text-primary-foreground" />
                </div>
              )}
              <div
                className={`rounded-lg px-4 py-3 max-w-[80%] ${
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted"
                }`}
              >
                <div className="text-sm whitespace-pre-wrap">{msg.content}</div>
                {msg.role === "assistant" && (
                  <div className="flex gap-2 mt-2 pt-2 border-t border-border/40">
                    <Button variant="ghost" size="icon" className="h-6 w-6">
                      <Copy className="h-3 w-3" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-6 w-6">
                      <ThumbsUp className="h-3 w-3" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-6 w-6">
                      <ThumbsDown className="h-3 w-3" />
                    </Button>
                  </div>
                )}
              </div>
            </div>
          ))}

          {project?.status === "clarification_needed" && project.clarification_questions && (
            <ClarificationCard questions={project.clarification_questions} onSubmit={onClarify} />
          )}

          {isLoading && (
            <div className="flex gap-3">
              <div className="w-7 h-7 rounded-full bg-primary flex items-center justify-center shrink-0">
                <FlaskConical className="h-3.5 w-3.5 text-primary-foreground" />
              </div>
              <div className="bg-muted rounded-lg px-4 py-3">
                <div className="flex gap-1">
                  <span className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce" />
                  <span className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce [animation-delay:0.15s]" />
                  <span className="w-2 h-2 bg-muted-foreground/40 rounded-full animate-bounce [animation-delay:0.3s]" />
                </div>
              </div>
            </div>
          )}
          <div ref={scrollRef} />
        </div>
      </ScrollArea>

      <div className="border-t p-4 max-w-3xl mx-auto w-full">
        <div className="flex gap-2">
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Write your message here..."
            className="resize-none min-h-[44px] max-h-32"
            rows={1}
          />
          <Button onClick={handleSubmit} size="icon" disabled={!input.trim() || isLoading}>
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function ClarificationCard({
  questions,
  onSubmit,
}: {
  questions: string[];
  onSubmit: (answers: Record<string, string>) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});

  return (
    <Card className="p-4 max-w-[80%]">
      <p className="text-sm font-medium mb-3">I need a bit more context to refine your search:</p>
      <div className="space-y-3">
        {questions.map((q, i) => (
          <div key={i}>
            <p className="text-sm text-muted-foreground mb-1">{q}</p>
            <Textarea
              value={answers[`q${i}`] || ""}
              onChange={(e) => setAnswers((prev) => ({ ...prev, [`q${i}`]: e.target.value }))}
              className="resize-none min-h-[36px]"
              rows={1}
            />
          </div>
        ))}
      </div>
      <Button
        size="sm"
        className="mt-3"
        onClick={() => onSubmit(answers)}
        disabled={Object.values(answers).every((a) => !a.trim())}
      >
        Submit Answers
      </Button>
    </Card>
  );
}
