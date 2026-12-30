import { FormsSkeleton } from "@/components/applications/filled-forms"
import { PageHeader } from "@/components/page-header"

export default function Loading() {
  return (
    <>
      <PageHeader title="Applications" description="The forms skiffr filled for you, and the answers it saved." />
      <div className="p-4 md:p-6">
        <FormsSkeleton />
      </div>
    </>
  )
}
