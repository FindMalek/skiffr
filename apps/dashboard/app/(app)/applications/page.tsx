import { dehydrate, HydrationBoundary } from "@tanstack/react-query"
import type { Metadata } from "next"
import { FilledForms } from "@/components/applications/filled-forms"
import { PageHeader } from "@/components/page-header"
import { getQueryClient, serverOrpc } from "@/lib/api"
import { FORMS_PAGE } from "@/lib/filled-forms"

export const metadata: Metadata = { title: "Applications" }

export default async function ApplicationsPage() {
  const queryClient = getQueryClient()
  await queryClient.prefetchInfiniteQuery(
    serverOrpc.applications.filledForms.infiniteOptions({
      input: (offset: number) => ({ limit: FORMS_PAGE, offset }),
      initialPageParam: 0,
      getNextPageParam: () => undefined,
    }),
  )
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <PageHeader title="Applications" description="The forms skiffr filled for you, and the answers it saved." />
      <div className="p-4 md:p-6">
        <FilledForms />
      </div>
    </HydrationBoundary>
  )
}
