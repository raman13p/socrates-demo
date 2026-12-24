import { Suspense } from "react";
import type { Metadata } from "next";
import TrackView from "@/components/TrackView";

export const metadata: Metadata = {
  title: "Consulting",
};

export default function ConsultingPage({ searchParams }: PageProps<"/consulting">) {
  return (
    <Suspense fallback={<section className="progress"><p>Loading Consulting track…</p></section>}>
      <TrackView track="consulting" searchParams={searchParams} />
    </Suspense>
  );
}
