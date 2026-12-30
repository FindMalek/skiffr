import { Skeleton } from "@skiffr/ui/components/skeleton"
import { FormsSkeleton } from "@/components/applications/filled-forms"
import { PageHeader } from "@/components/page-header"

export default function Loading() {
  return (
    <>
      <PageHeader title="Applications" description="What you applied to, and the forms skiffr filled for you." />
      <div className="flex flex-col gap-8 p-4 md:p-6">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-6 w-20" />
          <FormsSkeleton label="Loading your applications" />
        </div>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <Skeleton className="h-6 w-36" />
            <Skeleton className="h-10 w-full max-w-prose" />
          </div>
          <FormsSkeleton />
        </div>
      </div>
    </>
  )
}
