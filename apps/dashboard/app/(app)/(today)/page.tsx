import { firstName } from "@skiffr/common/utils"
import type { Metadata } from "next"
import { cache, Suspense } from "react"
import { PageHeader } from "@/components/page-header"
import { RetryButton } from "@/components/settings/retry-button"
import {
  ActivitySection,
  AttentionSection,
  ReviewSection,
  SetupSection,
  settle,
  UpNextSection,
  WeekSection,
} from "@/components/today/today-sections"
import {
  ActivitySkeleton,
  AttentionSkeleton,
  ErrorBox,
  ReviewSkeleton,
  SetupSkeleton,
  TodayLayout,
  UpNextSkeleton,
  WeekSkeleton,
} from "@/components/today/today-view"
import { call } from "@/lib/api"

export const metadata: Metadata = { title: "Today" }

const GREETING_FALLBACK = "What to do next."

const loadAccount = cache(() => settle(() => call((api) => api.me.get())))

async function Greeting() {
  const me = await loadAccount()
  return me.ok ? `Hello ${firstName(me.value.name)}.` : GREETING_FALLBACK
}

async function AccountError() {
  const me = await loadAccount()
  return me.ok ? null : <ErrorBox what="your account" retry={<RetryButton />} />
}

export default function TodayPage() {
  return (
    <>
      <PageHeader
        title="Today"
        description={
          <Suspense fallback={GREETING_FALLBACK}>
            <Greeting />
          </Suspense>
        }
      />
      <TodayLayout>
        <Suspense fallback={null}>
          <AccountError />
        </Suspense>
        <Suspense fallback={<SetupSkeleton />}>
          <SetupSection />
        </Suspense>
        <Suspense fallback={<UpNextSkeleton />}>
          <UpNextSection />
        </Suspense>
        <Suspense fallback={<WeekSkeleton />}>
          <WeekSection />
        </Suspense>
        <Suspense fallback={<AttentionSkeleton />}>
          <AttentionSection />
        </Suspense>
        <Suspense fallback={<ReviewSkeleton />}>
          <ReviewSection />
        </Suspense>
        <Suspense fallback={<ActivitySkeleton />}>
          <ActivitySection />
        </Suspense>
      </TodayLayout>
    </>
  )
}
