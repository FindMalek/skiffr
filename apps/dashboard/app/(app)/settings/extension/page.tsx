import { nextEnv } from "@skiffr/env/next"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"
import type { Metadata } from "next"
import { ExtensionTokens } from "@/components/extension-tokens"
import { getQueryClient, serverOrpc } from "@/lib/api"

export const metadata: Metadata = { title: "Extension" }

const DOCS_FALLBACK = "https://github.com/FindMalek/skiffr/blob/main/apps/docs/content/docs/install.mdx"

export default async function ExtensionPage() {
  const { API_PUBLIC_URL, DOCS_URL } = nextEnv()
  const queryClient = getQueryClient()
  await queryClient.prefetchQuery(serverOrpc.tokens.list.queryOptions())
  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <ExtensionTokens
        apiUrl={API_PUBLIC_URL}
        docsUrl={`${DOCS_URL ? `${DOCS_URL}/docs/install` : DOCS_FALLBACK}#load-the-extension`}
      />
    </HydrationBoundary>
  )
}
