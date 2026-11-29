"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { toastResult } from "@/components/toast";
import type { FoundPosting } from "@/lib/job-search/search";

import { startApplicationFrom } from "./actions";

/**
 * "Start application" (E14-8): keeps the posting with its whole text, then
 * opens New application (or Track application) with it filled in. `starting` is the posting being
 * handed over, by its key.
 */
export function useStartApplication() {
  const router = useRouter();
  const [starting, setStarting] = useState<string | null>(null);

  const start = async (posting: FoundPosting, key: string, to: "new" | "track" = "new") => {
    if (starting) return;
    setStarting(key);
    const result = toastResult(await startApplicationFrom({ posting }));
    if (!result.ok) {
      setStarting(null);
      return;
    }
    router.push(`/${to}?posting=${encodeURIComponent(result.data.postingId)}`);
  };

  return { starting, start };
}
