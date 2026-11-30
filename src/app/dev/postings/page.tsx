import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { verifySession } from "@/lib/auth/session";

import { PostingsDemo } from "./postings-demo";

export const metadata: Metadata = { title: "Postings demo", robots: { index: false } };

/** Find jobs' results with made-up postings: Markdown, long fits, every source. Development only. */
export default async function DevPostingsPage() {
  if (process.env.NODE_ENV === "production") notFound();
  await verifySession();
  return <PostingsDemo today={new Date().toISOString()} />;
}
