import { FormsSkeleton } from "@/components/applications/filled-forms"
import { PageHeader } from "@/components/page-header"

export default function Loading() {
  return (
    <>
      <PageHeader title="Applications" description="What you applied to, and the forms skiffr filled for you." />
      <div className="p-4 md:p-6">
        <FormsSkeleton />
      </div>
    </>
  )
}
