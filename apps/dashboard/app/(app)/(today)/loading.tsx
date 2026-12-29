import { PageHeader } from "@/components/page-header"
import {
  ActivitySkeleton,
  AttentionSkeleton,
  ReviewSkeleton,
  SetupSkeleton,
  TodayLayout,
  UpNextSkeleton,
  WeekSkeleton,
} from "@/components/today/today-view"

export default function Loading() {
  return (
    <>
      <PageHeader title="Today" description="What to do next." />
      <TodayLayout>
        <SetupSkeleton />
        <UpNextSkeleton />
        <WeekSkeleton />
        <AttentionSkeleton />
        <ReviewSkeleton />
        <ActivitySkeleton />
      </TodayLayout>
      <p role="status" className="sr-only">
        Loading
      </p>
    </>
  )
}
