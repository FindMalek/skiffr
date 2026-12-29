import { PageHeader } from "@/components/page-header"
import { QueueSkeleton } from "@/components/queue/queue-board"

export default function Loading() {
  return (
    <>
      <PageHeader title="Queue" description="Work through these in order. You always press submit yourself." />
      <div className="grid grid-cols-1 gap-4 p-4 md:p-6">
        <div className="h-10 max-w-md animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
        <QueueSkeleton />
      </div>
    </>
  )
}
