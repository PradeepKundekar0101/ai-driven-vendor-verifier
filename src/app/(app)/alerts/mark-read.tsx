"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { call } from "@/components/call";

export function MarkRead() {
  const router = useRouter();
  const [error, setError] = useState("");
  return <div><button className="btn" onClick={() => call("/api/notifications", "POST").then(() => router.refresh(), (e: Error) => setError(e.message))}>Mark all as read</button><p role="alert" className="font-semibold text-critical">{error}</p></div>;
}
