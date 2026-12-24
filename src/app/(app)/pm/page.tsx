import { Suspense } from "react";
import type { Metadata } from "next";
import TrackView from "@/components/TrackView";

export const metadata: Metadata = {
  title: "Product Management",
};

export default function ProductManagementPage({ searchParams }: PageProps<"/pm">) {
  return (
    <Suspense fallback={<section className="progress"><p>Loading Product Management track…</p></section>}>
      <TrackView track="pm" searchParams={searchParams} />
    </Suspense>
  );
}
