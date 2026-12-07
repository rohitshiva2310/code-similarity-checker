import { Suspense } from "react";
import { WorkspaceView } from "@/components/WorkspaceView";

// `params` is awaited inside Suspense so the fallback can stream immediately.
type Props = { params: Promise<{ id: string }> };

export default function Page({ params }: Props) {
  return (
    <Suspense fallback={<p className="mx-auto w-full max-w-6xl px-4 py-12 text-sm text-neutral-500">Loading…</p>}>
      <WorkspaceViewFromParams params={params} />
    </Suspense>
  );
}

async function WorkspaceViewFromParams({ params }: Props) {
  const { id } = await params;
  return <WorkspaceView id={id} />;
}
