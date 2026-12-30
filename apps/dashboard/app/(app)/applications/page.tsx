import { LIST_LIMIT_DEFAULT } from "@skiffr/common/constants"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"
import type { Metadata } from "next"
import { FilledForms } from "@/components/applications/filled-forms"
import { SavedApplications } from "@/components/applications/saved-applications"
import { PageHeader } from "@/components/page-header"
import { getQueryClient, serverOrpc } from "@/lib/api"
import { FORMS_PAGE } from "@/lib/filled-forms"

export const metadata: Metadata = { title: "Applications" }

export default async function ApplicationsPage() {
  const queryClient = getQueryClient()
  await Promise.all([
    queryClient.prefetchInfiniteQuery(
      serverOrpc.applications.list.infiniteOptions({
        input: (offset: number) => ({ limit: LIST_LIMIT_DEFAULT, offset }),
        initialPageParam: 0,
        getNextPageParam: () => undefined,
      }),
    ),
    queryClient.prefetchInfiniteQuery(
      serverOrpc.applications.filledForms.infiniteOptions({
        input: (offset: number) => ({ limit: FORMS_PAGE, offset }),
        initialPageParam: 0,
        getNextPageParam: () => undefined,
      }),
    ),
  ])
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <PageHeader title="Applications" description="What you applied to, and the forms skiffr filled for you." />
      <div className="flex flex-col gap-8 p-4 md:p-6">
        <SavedApplications />
        <FilledForms />
      </div>
    </HydrationBoundary>
  )
}
