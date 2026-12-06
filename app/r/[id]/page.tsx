import { Suspense } from "react";
import { ReportView } from "@/components/ReportView";

// Server part of the page. In Next.js 16, `params` (the [id] in the URL) is a
// Promise. We read it inside <Suspense> so a "Loading…" placeholder shows
// instantly while the real page streams in.
type Props = { params: Promise<{ id: string }> };

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-12 text-sm text-neutral-500">Loading…</p>}>
      <ReportViewFromParams params={params} />
    </Suspense>
  );
}

async function ReportViewFromParams({ params }: Props) {
  const { id } = await params;
  return <ReportView id={id} />;
}
