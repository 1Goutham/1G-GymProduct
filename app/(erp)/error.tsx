"use client";

import { RotateCw, ServerCrash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

export default function ErpError({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = typeof error === "object" && error && "digest" in error ? String((error as { digest?: unknown }).digest ?? "") : "";
  return (
    <Empty className="mx-auto mt-10 max-w-lg border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ServerCrash />
        </EmptyMedia>
        <EmptyTitle>Couldn&apos;t load this screen</EmptyTitle>
        <EmptyDescription>
          The AATHLYTX API didn&apos;t answer. Check that the backend is running (<code>uv run uvicorn app.main:app</code> in <code>backend/</code>) and that MySQL is up.
          {digest && <span className="mt-2 block font-mono text-xs">ref {digest}</span>}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button onClick={() => retry()}>
          <RotateCw data-icon="inline-start" />
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}
