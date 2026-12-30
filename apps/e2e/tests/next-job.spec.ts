import { connect, FIELDS, FILLED, openApplication } from "../fixtures/application.ts"
import { expect, test } from "../fixtures/extension.ts"
import {
  APPLICATIONS_PATH,
  filled,
  filledAndSubmitted,
  JOBS_PATH,
  keepPageOnSubmit,
  offered,
  plain,
  queueFor,
} from "../fixtures/next-job.ts"

const SUBMITTED = /^Applied to Senior Engineer at Acme\?/
const NEXT = "Next in your queue: Platform Engineer at Globex."

test.beforeEach(({ mockApi, fixtureServer }) => {
  mockApi.reset()
  fixtureServer.submissions.length = 0
})

test.afterEach(({ fixtureServer }) => {
  fixtureServer.submissions.length = 0
})

test("a submit offers the next queued job and nothing happens until the person chooses", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next, later } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next, later])
  await connect(serviceWorker, mockApi)
  const { toast } = await filledAndSubmitted(context, fixtureServer.origin)
  const tabs = context.pages().length
  const shown = await toast.waitFor(offered)

  expect(plain(shown.title)).toMatch(SUBMITTED)
  expect(plain(shown.title)).toContain(NEXT)
  expect(shown.buttons.map((b) => b.action)).toEqual(["save-application", "open-next", "not-now", "stop-next"])
  expect(mockApi.requests.filter((r) => r.path === JOBS_PATH)).toHaveLength(1)
  expect(mockApi.applications).toEqual([])
  expect(context.pages()).toHaveLength(tabs)
  expect(fixtureServer.submissions).toEqual([])
})

test("open next opens the job in a new tab and leaves the queue and the submitted job alone", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next, later } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next, later])
  await connect(serviceWorker, mockApi)
  const { page, toast } = await filledAndSubmitted(context, fixtureServer.origin)
  await toast.waitFor(offered)

  const [created] = await Promise.all([context.waitForEvent("page"), toast.click("open-next")])
  expect(created.url()).toBe(next.url)
  expect(page.url()).toBe(`${fixtureServer.origin}/ats/greenhouse.html`)
  expect(mockApi.applications).toEqual([])

  const after = await toast.waitFor((s) => s.buttons.some((b) => b.action === "save-application") && !offered(s))
  expect(plain(after.title)).toMatch(/^Opened in a new tab\. Applied to Senior Engineer at Acme\?/)
})

test("save application is still there when the person comes back from the opened tab", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  test.setTimeout(120_000)
  const { current, next } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  await connect(serviceWorker, mockApi)
  const { page, toast } = await filledAndSubmitted(context, fixtureServer.origin)
  await toast.waitFor(offered)

  await toast.click("open-next")
  await toast.waitFor((s) => s.buttons.some((b) => b.action === "save-application") && !offered(s))
  // longer than the first toast waits: the person is busy in the opened tab, this one is not brought to the front
  await page.waitForTimeout(35_000)
  expect(mockApi.applications).toEqual([])

  await page.bringToFront()
  const back = await toast.waitFor((s) => s.buttons.some((b) => b.action === "save-application"))
  expect(plain(back.title)).toMatch(/^Opened in a new tab\. Applied to Senior Engineer at Acme\?/)
  await toast.click("save-application")
  await expect
    .poll(() => mockApi.applications)
    .toMatchObject([{ title: current.title, company: current.company, url: current.url }])
})

test("a toast nobody answered goes away and its offer is gone", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  test.setTimeout(180_000)
  const { current, next } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  await connect(serviceWorker, mockApi)
  const { toast } = await filledAndSubmitted(context, fixtureServer.origin)
  await toast.waitFor(offered)
  await toast.waitFor((s) => s.buttons.length === 0, 90_000)

  const stored = await serviceWorker.evaluate(() => chrome.storage.session.get("nextJobOffers"))
  expect((stored.nextJobOffers as { offers: unknown[] }).offers).toEqual([])
  expect(mockApi.applications).toEqual([])
})

test("save application records the application only after the person confirms", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  await connect(serviceWorker, mockApi)
  const { toast } = await filledAndSubmitted(context, fixtureServer.origin)
  await toast.waitFor(offered)
  expect(mockApi.requests.some((r) => r.path === APPLICATIONS_PATH)).toBe(false)

  await toast.click("save-application")
  await expect
    .poll(() => mockApi.applications)
    .toMatchObject([{ title: current.title, company: current.company, url: current.url }])
  const after = await toast.waitFor((s) => s.title?.startsWith("Application saved with") === true)
  expect(after.buttons.map((b) => b.action)).toEqual(["open-next", "not-now", "stop-next"])
})

test("not now saves nothing, and the next submit asks again", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  await connect(serviceWorker, mockApi)
  const { page, toast } = await filledAndSubmitted(context, fixtureServer.origin)
  await toast.waitFor(offered)
  const tabs = context.pages().length

  await toast.click("not-now")
  await toast.waitFor((s) => s.buttons.length === 0)
  await page.locator(FIELDS.submit).click()
  await toast.waitFor(offered)
  expect(mockApi.applications).toEqual([])
  expect(context.pages()).toHaveLength(tabs)
})

test("don't ask on this site stops the offers for later submits", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  await connect(serviceWorker, mockApi)
  const first = await filledAndSubmitted(context, fixtureServer.origin)
  await first.toast.waitFor(offered)
  await first.toast.click("stop-next")
  await first.toast.waitFor((s) => s.buttons.length === 0)
  await first.page.close()

  const { page, toast } = await filledAndSubmitted(context, fixtureServer.origin)
  await page.waitForTimeout(800)
  expect(offered(await toast.snapshot())).toBe(false)
  expect(mockApi.requests.filter((r) => r.path === JOBS_PATH)).toHaveLength(1)
  expect(mockApi.applications).toEqual([])
})

test("a job that was never queued is saved with its title, link and answers in one click", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  await connect(serviceWorker, mockApi)
  const { page, toast } = await filledAndSubmitted(context, fixtureServer.origin)
  const shown = await toast.waitFor((s) => plain(s.title).startsWith("Applied to"))
  expect(plain(shown.title)).toBe("Applied to Senior Engineer at Acme?")
  expect(shown.buttons.map((b) => b.action)).toEqual(["save-application", "not-now", "stop-next"])
  await expect.poll(() => mockApi.records.length).toBe(1)
  expect(mockApi.applications).toEqual([])

  await toast.click("save-application")
  const after = await toast.waitFor((s) => s.title?.startsWith("Application saved with") === true)
  expect(after.title).toMatch(/^Application saved with \d+ answers\.$/)
  expect(mockApi.applications).toEqual([
    { fillId: mockApi.records[0]?.fillId, title: "Senior Engineer", company: "Acme", url: page.url() },
  ])
})

test("the toolbar icon offers the save without a submit, and says so when nothing was filled", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  await connect(serviceWorker, mockApi)
  const click = () =>
    serviceWorker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
      const { action } = chrome as unknown as { action: { onClicked: { dispatch: (tab: unknown) => void } } }
      action.onClicked.dispatch(tab)
    })
  const empty = await openApplication(context, fixtureServer.origin)
  await click()
  await empty.toast.waitFor((s) => s.title?.startsWith("Nothing new to save") === true)
  await empty.page.close()

  const { toast } = await filled(context, fixtureServer.origin)
  await click()
  await toast.waitFor((s) => plain(s.title) === "Applied to Senior Engineer at Acme?")
  expect(mockApi.applications).toEqual([])
  await toast.click("save-application")
  await expect.poll(() => mockApi.applications.length).toBe(1)
})

test("a submit that leaves the page shows the offer on the page it led to", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  await connect(serviceWorker, mockApi)
  const { page, toast } = await filledAndSubmitted(context, fixtureServer.origin, { stay: false })
  await page.waitForURL(/\/submit/)
  const shown = await toast.waitFor(offered)
  expect(plain(shown.title)).toMatch(SUBMITTED)
  expect(mockApi.applications).toEqual([])
})

test("a queue that cannot be read still offers the save", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  mockApi.failQueue(503)
  await connect(serviceWorker, mockApi)
  const errors: string[] = []
  context.on("weberror", (error) => errors.push(error.error().message))
  const { page, toast } = await openApplication(context, fixtureServer.origin)
  page.on("pageerror", (error) => errors.push(error.message))
  await toast.click("yes")
  await toast.waitFor((s) => s.title !== null && FILLED.test(s.title))
  await keepPageOnSubmit(page)
  await page.locator(FIELDS.submit).click()

  await expect.poll(() => mockApi.requests.filter((r) => r.path === JOBS_PATH).length).toBe(1)
  await page.waitForTimeout(800)
  expect((await toast.snapshot()).buttons.some((b) => b.action === "open-next")).toBe(false)
  expect(errors).toEqual([])
  expect(mockApi.applications).toEqual([])
})

test("the offer is not shown on another site, and a late list does not follow the tab there", async ({
  context,
  serviceWorker,
  fixtureServer,
  mockApi,
}) => {
  const { current, next, queued } = queueFor(fixtureServer.origin)
  mockApi.setQueue([current, next])
  await connect(serviceWorker, mockApi)
  const first = await filledAndSubmitted(context, fixtureServer.origin)
  await first.toast.waitFor(offered)

  await first.page.goto(`${queued}/ats/ashby.html`)
  await first.page.waitForTimeout(1_000)
  const moved = await first.toast.snapshot()
  expect(moved.buttons.some((b) => b.action === "open-next" || b.action === "save-application")).toBe(false)
  await first.page.close()

  mockApi.delayQueue(1_500)
  const { page, toast } = await filledAndSubmitted(context, fixtureServer.origin, { stay: true })
  await page.goto(`${queued}/ats/ashby.html`)
  await expect.poll(() => mockApi.requests.filter((r) => r.path === JOBS_PATH).length).toBe(2)
  await page.waitForTimeout(2_500)
  expect(offered(await toast.snapshot())).toBe(false)
  expect(mockApi.applications).toEqual([])
})
