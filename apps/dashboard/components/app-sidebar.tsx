"use client"

import { orpc } from "@skiffr/orpc/react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarStateScope,
  useSidebar,
} from "@skiffr/ui/components/sidebar"
import { notifyManager, useQuery, useQueryClient } from "@tanstack/react-query"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useCallback, useSyncExternalStore } from "react"
import { ADMIN_NAV, isNavActive, type NavItem, PRIMARY_NAV, SETTINGS_NAV } from "@/components/shell/nav"
import { useSidebarPin } from "@/components/shell/shell-provider"
import { useMounted } from "@/lib/use-mounted"

// Mounted in the browser only: on the server this query would exist before the page's prefetched copy, which is then ignored.
function QueuedCount() {
  const { data } = useQuery({ ...orpc.jobs.counts.queryOptions(), staleTime: 30_000, refetchOnWindowFocus: true })
  return <CountBadge count={data?.status.queued} />
}

/** The queue page streams in with its own counts. A query made here first would hide them from its hydration, so there the badge only reads the cache. */
function CachedQueuedCount() {
  const client = useQueryClient()
  const count = useSyncExternalStore(
    useCallback((notify) => client.getQueryCache().subscribe(notifyManager.batchCalls(notify)), [client]),
    () => client.getQueryData(orpc.jobs.counts.queryKey())?.status.queued,
    () => undefined,
  )
  return <CountBadge count={count} />
}

function CountBadge({ count }: { count: number | undefined }) {
  if (!count) return null
  return (
    <SidebarMenuBadge>
      {count}
      <span className="sr-only"> queued</span>
    </SidebarMenuBadge>
  )
}

function NavMenu({ items, pathname }: { items: NavItem[]; pathname: string }) {
  const mounted = useMounted()
  return (
    <SidebarMenu>
      {items.map((item) => {
        const active = isNavActive(item, pathname)
        return (
          <SidebarMenuItem key={item.href}>
            <SidebarMenuButton
              tooltip={item.label}
              isActive={active}
              render={<Link href={item.href} aria-current={active ? "page" : undefined} />}
            >
              <item.icon />
              <span>{item.label}</span>
            </SidebarMenuButton>
            {mounted && item.href === "/queue" && (pathname === "/queue" ? <CachedQueuedCount /> : <QueuedCount />)}
          </SidebarMenuItem>
        )
      })}
    </SidebarMenu>
  )
}

/**
 * Both sidebars are in the DOM and CSS shows one: the rail from `md`, the full one from `xl` (or whichever the user
 * pinned with the trigger). The hidden one is `display: none`, so it has no tab stops and no landmark.
 */
export function AppSidebar({ isAdmin, footer }: { isAdmin: boolean; footer?: React.ReactNode }) {
  const { isMobile } = useSidebar()
  const pin = useSidebarPin()
  if (isMobile) return null
  const full = pin === "rail" ? "hidden" : pin === "full" ? "hidden md:contents" : "hidden xl:contents"
  const rail = pin === "full" ? "hidden" : pin === "rail" ? "hidden md:contents" : "hidden md:contents xl:hidden"
  return (
    <>
      <div className={full}>
        <SidebarStateScope state="expanded">
          <SidebarNav isAdmin={isAdmin} footer={footer} />
        </SidebarStateScope>
      </div>
      <div className={rail}>
        <SidebarStateScope state="collapsed">
          <SidebarNav isAdmin={isAdmin} footer={footer} />
        </SidebarStateScope>
      </div>
    </>
  )
}

function SidebarNav({ isAdmin, footer }: { isAdmin: boolean; footer?: React.ReactNode }) {
  const pathname = usePathname()
  return (
    <Sidebar collapsible="icon" className="border-r-0!">
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
        <SidebarHeader className="h-14 justify-center p-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="skiffr" render={<Link href="/" />}>
                <span
                  aria-hidden="true"
                  className="grid size-5 shrink-0 place-items-center bg-primary font-heading font-semibold text-primary-foreground text-xs"
                >
                  s
                </span>
                <span className="font-heading font-semibold text-base">skiffr</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Job search</SidebarGroupLabel>
            <SidebarGroupContent>
              <NavMenu items={PRIMARY_NAV} pathname={pathname} />
            </SidebarGroupContent>
          </SidebarGroup>
          {isAdmin && (
            <SidebarGroup>
              <SidebarGroupLabel>Admin</SidebarGroupLabel>
              <SidebarGroupContent>
                <NavMenu items={ADMIN_NAV} pathname={pathname} />
              </SidebarGroupContent>
            </SidebarGroup>
          )}
          <SidebarGroup className="mt-auto">
            <SidebarGroupContent>
              <NavMenu items={[SETTINGS_NAV]} pathname={pathname} />
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </nav>
      {footer && <SidebarFooter>{footer}</SidebarFooter>}
    </Sidebar>
  )
}
