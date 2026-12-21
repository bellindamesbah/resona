"use client";

import { Suspense } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Workspace } from "@/components/workspace";

export default function PaperPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const idNum = Number(params?.id);
  const id = Number.isFinite(idNum) ? idNum : null;
  const page = Number(searchParams.get("page") || "1");
  const needle = searchParams.get("q") || "";

  if (id == null) {
    return <p>Invalid paper id.</p>;
  }

  return (
    <Suspense>
      <Workspace
        paperId={id}
        paperPage={Number.isFinite(page) && page > 0 ? page : 1}
        paperQuery={needle}
        onPaperPage={(next, query) => {
          const params = new URLSearchParams();
          params.set("page", String(next));
          if (query) params.set("q", query);
          router.replace(`/papers/${id}?${params.toString()}`);
        }}
      />
    </Suspense>
  );
}
