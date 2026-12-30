import { describe, expect, test } from "bun:test"
import { collectFields, fillPage } from "./fill"
import { mount, trusted } from "./fill/test-dom"
import { createLearningSession, type LearningSession } from "./learning-session"
import type { LearningRecordMessage } from "./messages"

const OK = { ok: true }
const DOWN = { ok: false, code: "unavailable" }

const FORM = `<form id="app">
  <label for="first">First name</label><input id="first" type="text">
  <label for="city">City</label><input id="city" type="text">
  <label for="why">Why us</label><textarea id="why"></textarea>
  <label for="pw">Password</label><input id="pw" type="password">
</form>
<form id="header"><input id="q" type="text" aria-label="Search the site"></form>`

async function setup(
  reply: (attempt: number) => unknown = () => ({ ok: true }),
  options: {
    html?: string
    idleMs?: number
    retryDelaysMs?: number[]
    url?: () => string
    onSubmitted?: () => void
    activated?: () => boolean
  } = {},
) {
  const { document, window, $ } = mount(options.html ?? FORM)
  const fields = collectFields(document).filter(
    (field) => field.descriptor.type !== "password" && field.descriptor.label !== "Search the site",
  )
  const ids = new Map(fields.map((field) => [field.descriptor.label, field.id]))
  const mapping = [
    { id: ids.get("First name") as string, action: "profile" as const, key: "first", confidence: 1, reason: "" },
    { id: ids.get("City") as string, action: "profile" as const, key: "city", confidence: 1, reason: "" },
  ]
  const summary = await fillPage({ root: document, fields, mapping, values: { first: "Ada", city: "Lisbon" } })
  const sent: LearningRecordMessage[] = []
  const session = createLearningSession({
    send: async (message) => {
      sent.push(message)
      return reply(sent.length)
    },
    doc: document,
    win: window as unknown as Window,
    url: options.url ?? (() => "https://jobs.example.com/apply"),
    newBatchId: () => crypto.randomUUID(),
    idleMs: options.idleMs ?? 60_000,
    retryDelaysMs: options.retryDelaysMs ?? [1, 1],
    onSubmitted: options.onSubmitted,
    ...("activated" in options ? { activated: options.activated } : { activated: () => true }),
  })
  const refill = (filled = summary.fields) =>
    session.begin({ root: document, fields, mapping, summary: { ...summary, fields: filled } })
  refill()
  const fire = (target: EventTarget, type: string, trustedEvent = true) => {
    const event = new (window as never as { Event: typeof Event }).Event(type, { bubbles: true })
    target.dispatchEvent(trustedEvent ? trusted(event) : event)
  }
  const type = (selector: string, value: string) => {
    const input = $<HTMLInputElement>(selector)
    fire(input, "keydown")
    input.value = value
    fire(input, "input")
    fire(input, "change")
  }
  return {
    session,
    refill,
    sent,
    type,
    $,
    fields,
    submit: (selector = "#app") => fire($(selector), "submit"),
    fire,
    document,
    window: window as unknown as Window,
  }
}

const byLabel = (message: LearningRecordMessage | undefined, label: string) =>
  message?.events.find((event) => event.label === label)

describe("learning session", () => {
  test("the person submitting the application form is reported, a scripted or other form's submit is not", async () => {
    let submitted = 0
    const { submit, fire, $ } = await setup(undefined, { onSubmitted: () => submitted++ })
    submit("#header")
    fire($("#app"), "submit", false)
    expect(submitted).toBe(0)
    submit()
    expect(submitted).toBe(1)
  })

  test("a trusted submit with no recent click or key press (a script's requestSubmit) is not reported, the batch still goes", async () => {
    let submitted = 0
    let active = false
    const { sent, submit } = await setup(undefined, { onSubmitted: () => submitted++, activated: () => active })
    submit()
    expect(submitted).toBe(0)
    expect(sent).toHaveLength(1)
    active = true
    submit()
    expect(submitted).toBe(1)
  })

  test("without the user activation api nothing is reported", async () => {
    let submitted = 0
    const { submit } = await setup(undefined, { onSubmitted: () => submitted++, activated: undefined })
    submit()
    expect(submitted).toBe(0)
  })

  test("submit sends one event for every field: corrected, untouched and never filled", async () => {
    const { sent, type, submit } = await setup()
    type("#first", "Ada Lovelace")
    submit()

    expect(sent).toHaveLength(1)
    expect(sent[0]?.siteKey).toBe("jobs.example.com")
    expect(byLabel(sent[0], "First name")).toMatchObject({
      filledValue: "Ada",
      finalValue: "Ada Lovelace",
      source: "profile",
    })
    expect(byLabel(sent[0], "City")).toMatchObject({ filledValue: "Lisbon", finalValue: "Lisbon" })
    expect(byLabel(sent[0], "Why us")).toMatchObject({ filledValue: "", finalValue: "", type: "textarea" })
  })

  test("a cleared field is sent with an empty final value", async () => {
    const { sent, type, submit } = await setup()
    type("#city", "")
    submit()
    expect(byLabel(sent[0], "City")).toMatchObject({ filledValue: "Lisbon", finalValue: "" })
  })

  test("a field the fill left empty and the person typed in is a correction from nothing", async () => {
    const { sent, type, submit } = await setup()
    type("#why", "I like the product")
    submit()
    expect(byLabel(sent[0], "Why us")).toMatchObject({ filledValue: "", finalValue: "I like the product" })
  })

  test("a page script changing a value is not an edit", async () => {
    const { sent, submit, document, fire } = await setup()
    const city = document.querySelector("#city") as HTMLInputElement
    city.value = "Porto"
    fire(city, "change", false)
    submit()
    expect(byLabel(sent[0], "City")).toMatchObject({ filledValue: "Lisbon", finalValue: "Lisbon" })
  })

  test("a batch is sent once, whatever fires next", async () => {
    const { sent, submit, fire, window } = await setup()
    submit()
    submit()
    fire(window, "pagehide")
    await Bun.sleep(5)
    expect(sent).toHaveLength(1)
  })

  test("leaving the page sends the batch", async () => {
    const { sent, fire, window } = await setup()
    fire(window, "pagehide")
    expect(sent).toHaveLength(1)
  })

  test("the page going hidden sends the batch, becoming visible does not", async () => {
    const { sent, fire, document } = await setup()
    let state = "visible"
    Object.defineProperty(document, "visibilityState", { get: () => state })
    fire(document, "visibilitychange")
    expect(sent).toHaveLength(0)
    state = "hidden"
    fire(document, "visibilitychange")
    expect(sent).toHaveLength(1)
  })

  test("a quiet spell sends the batch, an edit restarts it", async () => {
    const { sent, type } = await setup(undefined, { idleMs: 40 })
    await Bun.sleep(25)
    type("#first", "Grace")
    await Bun.sleep(25)
    expect(sent).toHaveLength(0)
    await Bun.sleep(40)
    expect(sent).toHaveLength(1)
    expect(byLabel(sent[0], "First name")?.finalValue).toBe("Grace")
  })

  test("a failed send is repeated with the same batch id, within limits", async () => {
    const { sent, submit } = await setup(() => ({ ok: false, code: "unavailable" }))
    submit()
    await Bun.sleep(30)
    expect(sent).toHaveLength(3)
    expect(new Set(sent.map((message) => message.batchId)).size).toBe(1)
    expect(sent[1]).toEqual(sent[0] as LearningRecordMessage)
  })

  test("a send that works on the second try is not repeated again", async () => {
    const { sent, submit } = await setup((attempt) => (attempt === 1 ? { ok: false, code: "busy" } : { ok: true }))
    submit()
    await Bun.sleep(30)
    expect(sent).toHaveLength(2)
  })

  test("a refusal that a retry cannot fix is not repeated", async () => {
    const { sent, submit } = await setup(() => ({ ok: false, code: "rejected" }))
    submit()
    await Bun.sleep(20)
    expect(sent).toHaveLength(1)
  })

  test("a worker that does not answer is retried", async () => {
    const { sent, submit } = await setup(() => {
      throw new Error("no receiver")
    })
    submit()
    await Bun.sleep(30)
    expect(sent).toHaveLength(3)
  })

  test("a batch the worker would not take stays open and goes out later with the new edits", async () => {
    const { sent, type, submit, window, fire } = await setup((attempt) => (attempt === 1 ? undefined : { ok: true }))
    fire(window, "pagehide")
    expect(sent).toHaveLength(1)
    await Bun.sleep(5)
    type("#first", "Grace")
    submit()
    expect(sent).toHaveLength(2)
    expect(sent[1]?.batchId).toBeDefined()
    expect(byLabel(sent[1], "First name")?.finalValue).toBe("Grace")
  })

  test("a second fill adds its fields to the open session and sends nothing yet", async () => {
    const { session, sent, type, submit, document, fields } = await setup()
    type("#first", "Grace")
    const why = fields.find((field) => field.descriptor.label === "Why us") as (typeof fields)[number]
    const mapping = [{ id: why.id, action: "profile" as const, key: "why", confidence: 1, reason: "" }]
    const summary = await fillPage({ root: document, fields: [why], mapping, values: { why: "Because" } })
    session.begin({ root: document, fields: [why], mapping, summary })
    expect(sent).toHaveLength(0)

    submit()
    expect(sent).toHaveLength(1)
    expect(byLabel(sent[0], "First name")?.finalValue).toBe("Grace")
    expect(byLabel(sent[0], "Why us")).toMatchObject({ filledValue: "Because", finalValue: "Because" })
  })

  test("a submit of a form that holds none of the fields sends nothing", async () => {
    const { sent, submit, type, $ } = await setup()
    type("#first", "Grace")
    ;($("#q") as HTMLInputElement).value = "my secret search"
    submit("#header")
    expect(sent).toHaveLength(0)
    submit()
    expect(JSON.stringify(sent)).not.toContain("secret search")
  })

  test("a submit stopped by the page is still seen, and the fixed value goes out in a follow-up", async () => {
    const { sent, type, submit, $ } = await setup()
    $("#app").addEventListener("submit", (event) => event.stopPropagation())
    type("#city", "Lisbon typo")
    submit()
    await Bun.sleep(5)
    type("#city", "Lisbon fixed")
    submit()

    expect(sent).toHaveLength(2)
    expect(sent[1]?.batchId).not.toBe(sent[0]?.batchId)
    expect(byLabel(sent[0], "City")?.finalValue).toBe("Lisbon typo")
    expect(byLabel(sent[1], "City")).toMatchObject({ filledValue: "Lisbon", finalValue: "Lisbon fixed" })
  })

  test("tab switches stop sending after a few batches, a submit is still heard and sends what is new", async () => {
    let submitted = 0
    const { sent, type, submit, fire, document } = await setup(undefined, { onSubmitted: () => submitted++ })
    let state = "visible"
    Object.defineProperty(document, "visibilityState", { get: () => state })
    for (let i = 0; i < 5; i++) {
      type("#city", `City ${i}`)
      state = "hidden"
      fire(document, "visibilitychange")
      await Bun.sleep(5)
      state = "visible"
    }
    expect(sent).toHaveLength(3)
    submit()
    await Bun.sleep(5)
    expect(byLabel(sent[3], "City")?.finalValue).toBe("City 4")
    type("#city", "City fixed")
    submit()
    expect(byLabel(sent[4], "City")?.finalValue).toBe("City fixed")
    expect(submitted).toBe(2)
  })

  test("after the cap a quiet spell sends nothing, leaving the page does", async () => {
    const { sent, type, submit, fire, window } = await setup(undefined, { idleMs: 200 })
    for (let i = 0; i < 3; i++) {
      type("#city", `City ${i}`)
      submit()
      await Bun.sleep(5)
    }
    type("#city", "Porto")
    await Bun.sleep(300)
    expect(sent).toHaveLength(3)
    fire(window, "pagehide")
    expect(byLabel(sent[3], "City")?.finalValue).toBe("Porto")
  })

  test("a new fill on the same page starts the cap again", async () => {
    const { sent, type, submit, refill } = await setup(undefined, { idleMs: 200 })
    for (let i = 0; i < 3; i++) {
      type("#city", `City ${i}`)
      submit()
      await Bun.sleep(5)
    }
    refill()
    type("#city", "Porto")
    await Bun.sleep(300)
    expect(byLabel(sent[3], "City")?.finalValue).toBe("Porto")
  })

  test("a batch given up while the api is down goes out with the next one", async () => {
    const down = { ok: false, code: "unreachable" }
    const { sent, type, submit } = await setup((attempt) => (attempt <= 3 ? down : { ok: true }))
    type("#city", "Porto")
    submit()
    await Bun.sleep(30)
    expect(sent).toHaveLength(3)
    submit()
    expect(byLabel(sent[3], "City")?.finalValue).toBe("Porto")
  })

  test("a value changed and submitted while a batch is on its way goes out after it", async () => {
    let arrive = (_: unknown) => {}
    const slow = new Promise((resolve) => (arrive = resolve))
    const { sent, type, submit } = await setup((attempt) => (attempt === 1 ? slow : { ok: true }))
    submit()
    type("#city", "Porto")
    submit()
    expect(sent).toHaveLength(1)
    arrive({ ok: true })
    await Bun.sleep(5)
    expect(sent).toHaveLength(2)
    expect(byLabel(sent[1], "City")?.finalValue).toBe("Porto")
  })

  test("a first step that could not be sent does not hold back the last one on submit", async () => {
    const down = { ok: false, code: "unreachable" }
    const { sent, type, submit, refill, $ } = await setup((attempt) => (attempt <= 3 ? down : new Promise(() => {})))
    type("#city", "Porto")
    $("#city").remove()
    refill([])
    await Bun.sleep(30)
    expect(sent).toHaveLength(3)
    type("#why", "My final answer")
    submit()
    await Bun.sleep(5)
    expect(sent).toHaveLength(4)
    expect(byLabel(sent[3], "Why us")?.finalValue).toBe("My final answer")
    expect(byLabel(sent[3], "City")?.finalValue).toBe("Porto")
  })

  test("a long first step that could not be sent takes no room from the last one, and is sent once", async () => {
    const down = { ok: false, code: "unreachable" }
    const inputs = (from: number, to: number) =>
      Array.from(
        { length: to - from },
        (_, i) => `<label for="q${from + i}">Question ${from + i}</label><input id="q${from + i}">`,
      )
    const html = `<form id="app"><label for="first">First name</label><input id="first"><label for="city">City</label>
      <input id="city"><div id="one">${inputs(0, 40).join("")}</div><div id="two">${inputs(40, 70).join("")}</div></form>`
    const { sent, type, submit, refill, $ } = await setup((attempt) => (attempt <= 3 ? down : { ok: true }), { html })
    $("#one").remove()
    refill([])
    await Bun.sleep(30)
    type("#q69", "Last answer")
    submit()
    await Bun.sleep(5)
    expect(byLabel(sent[3], "Question 69")?.finalValue).toBe("Last answer")
    expect(byLabel(sent[3], "Question 0")).toBeDefined()
    type("#q69", "Better answer")
    submit()
    expect(byLabel(sent[4], "Question 69")?.finalValue).toBe("Better answer")
    expect(byLabel(sent[4], "Question 0")).toBeUndefined()
  })

  test("tab switches while the api is down stop after a few batches too", async () => {
    const { sent, fire, document } = await setup(() => ({ ok: false, code: "unreachable" }), { retryDelaysMs: [] })
    Object.defineProperty(document, "visibilityState", { get: () => "hidden" })
    for (let i = 0; i < 5; i++) {
      fire(document, "visibilitychange")
      await Bun.sleep(5)
    }
    expect(sent).toHaveLength(3)
  })

  test("every batch of a fill carries its id and the ids of its fields", async () => {
    const { sent, type, submit } = await setup()
    submit()
    await Bun.sleep(5)
    type("#city", "Porto")
    submit()
    expect(sent[1]?.fillId).toBe(sent[0]?.fillId ?? "")
    const id = byLabel(sent[0], "City")?.fieldId
    expect(id).toBeDefined()
    expect(byLabel(sent[1], "City")?.fieldId).toBe(id ?? "")
  })

  test("the next job on the same page is another fill, and the first one keeps its own answers", async () => {
    const { sent, type, submit, session, document, $ } = await setup()
    type("#city", "Porto")
    const form = $("#app")
    form.replaceWith(form.cloneNode(true))
    for (const id of ["#first", "#city"]) $<HTMLInputElement>(id).value = ""
    const fields = collectFields(document).filter((field) =>
      ["First name", "City"].includes(field.descriptor.label ?? ""),
    )
    const profile = { action: "profile" as const, confidence: 1, reason: "" }
    const mapping = fields.map((field) => ({
      ...profile,
      id: field.id,
      key: field.descriptor.label === "City" ? "city" : "first",
    }))
    const summary = await fillPage({ root: document, fields, mapping, values: { first: "Ada", city: "Lisbon" } })
    session.begin({ root: document, fields, mapping, summary })
    await Bun.sleep(5)
    submit()
    await Bun.sleep(5)
    expect(sent.map((batch) => byLabel(batch, "City")?.finalValue)).toEqual(["Porto", "Lisbon"])
    expect(sent[1]?.fillId).not.toBe(sent[0]?.fillId ?? "")
  })

  async function fillAgain(session: LearningSession, document: Document, values: Record<string, string>) {
    const fields = collectFields(document).filter((field) => (field.descriptor.label ?? "") in values)
    const profile = { action: "profile" as const, confidence: 1, reason: "" }
    const mapping = fields.map((field) => ({ ...profile, id: field.id, key: field.descriptor.label ?? "" }))
    const summary = await fillPage({ root: document, fields, mapping, values })
    session.begin({ root: document, fields, mapping, summary })
    await Bun.sleep(5)
  }
  const cities = (sent: LearningRecordMessage[]) =>
    sent.flatMap((batch) =>
      byLabel(batch, "City")?.finalValue ? [[batch.fillId, byLabel(batch, "City")?.finalValue]] : [],
    )

  test("a site that keeps its inputs for the next job starts another fill when they are filled again", async () => {
    let url = "https://jobs.example.com/jobs/a"
    const { sent, submit, session, document, $ } = await setup(undefined, { url: () => url })
    submit()
    await Bun.sleep(5)
    url = "https://jobs.example.com/jobs/b"
    $<HTMLInputElement>("#city").value = ""
    await fillAgain(session, document, { City: "Porto" })
    submit()
    await Bun.sleep(5)
    const [first, second] = cities(sent)
    expect([first?.[1], second?.[1]]).toEqual(["Lisbon", "Porto"])
    expect(second?.[0]).not.toBe(first?.[0] ?? "")
  })

  test("a field emptied and filled again is the same fill, also after the address of a step changed", async () => {
    let url = "https://jobs.example.com/jobs/a"
    const { sent, submit, session, document, $ } = await setup(undefined, { url: () => url })
    url = "https://jobs.example.com/jobs/a/step-2"
    session.begin({ root: document, fields: [], mapping: [], summary: { fields: [] } as never })
    $<HTMLInputElement>("#city").value = ""
    await fillAgain(session, document, { City: "Porto" })
    submit()
    await Bun.sleep(5)
    expect(new Set(sent.map((batch) => batch.fillId)).size).toBe(1)
  })

  test("a panel that empties its inputs for the next job on the same address starts another fill", async () => {
    const { sent, submit, session, document, $ } = await setup()
    submit()
    await Bun.sleep(5)
    for (const id of ["#first", "#city"]) $<HTMLInputElement>(id).value = ""
    await fillAgain(session, document, { "First name": "Ada", City: "Porto" })
    submit()
    await Bun.sleep(5)
    const [first, second] = cities(sent)
    expect([first?.[1], second?.[1]]).toEqual(["Lisbon", "Porto"])
    expect(second?.[0]).not.toBe(first?.[0] ?? "")
  })

  test("the next job of a known board is not read or typed into the first one before it is filled", async () => {
    const job = "https://job-boards.greenhouse.io/acme/jobs/"
    let url = `${job}1`
    const { sent, type, submit, $ } = await setup(undefined, { url: () => url })
    submit()
    await Bun.sleep(5)
    type("#city", "Faro")
    url = `${job}2`
    $("#first").replaceWith($("#first").cloneNode(true))
    $<HTMLInputElement>("#first").value = "Bob"
    type("#city", "Porto")
    submit()
    await Bun.sleep(5)
    expect(cities(sent).map(([, city]) => city)).toEqual(["Lisbon", "Faro"])
    expect(JSON.stringify(sent)).not.toMatch(/Bob|Porto/)
  })

  test("a label that shows an error while the person types does not lose the edit", async () => {
    const { sent, type, submit, $ } = await setup()
    $("label[for=city]").textContent = "City (too short)"
    type("#city", "Faro")
    $("label[for=city]").textContent = "City"
    submit()
    await Bun.sleep(5)
    expect(byLabel(sent[0], "City")?.finalValue).toBe("Faro")
  })

  test("what is typed in a masked input stays on the page, also when the input is gone by the time of the send", async () => {
    const { sent, type, submit, window, $ } = await setup()
    const styleOf = window.getComputedStyle.bind(window)
    Object.assign(window, {
      getComputedStyle: (el: Parameters<typeof styleOf>[0]) => {
        const style = styleOf(el)
        const read = style.getPropertyValue.bind(style)
        return Object.assign(style, {
          getPropertyValue: (name: string) =>
            el.id === "city" && name.endsWith("text-security") ? "disc" : read(name),
        })
      },
    })
    type("#city", "secret-pin")
    $("#city").remove()
    submit()
    await Bun.sleep(5)
    expect(sent.length).toBeGreaterThan(0)
    expect(JSON.stringify(sent)).not.toContain("secret-pin")
  })

  test("a form with none of the earlier questions is another fill", async () => {
    const { sent, submit, session, document, $ } = await setup()
    submit()
    await Bun.sleep(5)
    $("#app").innerHTML = '<label for="town">Town</label><input id="town">'
    await fillAgain(session, document, { Town: "Porto" })
    submit()
    await Bun.sleep(5)
    expect(byLabel(sent.at(-1), "Town")?.finalValue).toBe("Porto")
    expect(sent.at(-1)?.fillId).not.toBe(sent[0]?.fillId ?? "")
  })

  test("what the next job shows while a batch is on its way is not read into the first job", async () => {
    const gate = Promise.withResolvers<void>()
    let calls = 0
    const { sent, submit, session, document, $ } = await setup(async () => {
      if (++calls === 1) await gate.promise
      return OK
    })
    $("#city").remove()
    submit()
    $("#app").innerHTML =
      '<label for="first">First name</label><input id="first"><label for="city">City</label><input id="city">'
    await fillAgain(session, document, { "First name": "Bob", City: "Porto" })
    gate.resolve()
    await Bun.sleep(10)
    submit()
    await Bun.sleep(5)
    const firstJob = sent.filter((batch) => batch.fillId === sent[0]?.fillId)
    expect(JSON.stringify(firstJob)).not.toMatch(/Bob|Porto/)
    expect(cities(sent).map(([, city]) => city)).toEqual(["Lisbon", "Porto"])
  })

  test("what is typed in an input that asks something else by now is not an answer of the first job", async () => {
    const job = "https://job-boards.greenhouse.io/acme/jobs/"
    let url = `${job}1`
    const { sent, type, session, document, $ } = await setup(undefined, { url: () => url })
    $("label[for=city]").textContent = "Salary expectation"
    type("#city", "90000")
    url = `${job}2`
    await fillAgain(session, document, { "First name": "Ada" })
    expect(sent.length).toBeGreaterThan(0)
    expect(JSON.stringify(sent)).not.toContain("90000")
  })

  test("a form left while the api was down goes out with the next batch", async () => {
    let down = true
    const { sent, submit, session, document, $ } = await setup(async () => (down ? DOWN : OK), { retryDelaysMs: [] })
    $("#app").innerHTML = '<label for="town">Town</label><input id="town">'
    await fillAgain(session, document, { Town: "Porto" })
    const failed = sent[0]?.batchId ?? ""
    down = false
    submit()
    await Bun.sleep(5)
    expect(sent.filter((batch) => batch.batchId === failed)).toHaveLength(2)
    expect(sent.at(-1)?.batchId).toBe(failed)
  })

  test("a field that was cleared, sent and filled again is not left as cleared", async () => {
    const { sent, type, submit, session, document, $ } = await setup()
    type("#city", "")
    submit()
    await Bun.sleep(5)
    await fillAgain(session, document, { City: "Lisbon" })
    $("#city").remove()
    submit()
    await Bun.sleep(5)
    expect(cities(sent).at(-1)?.[1]).toBe("Lisbon")
  })

  test("another job id in the address is another fill even in the same controls, another page of the same job is not", async () => {
    const job = "https://job-boards.greenhouse.io/acme/jobs/"
    let url = `${job}1`
    const { sent, type, submit, refill, session, document } = await setup(undefined, { url: () => url })
    submit()
    await Bun.sleep(5)
    url = `${job}1?step=2`
    session.begin({ root: document, fields: [], mapping: [], summary: { fields: [] } as never })
    type("#city", "Porto")
    submit()
    await Bun.sleep(5)
    url = `${job}2`
    refill()
    submit()
    const fills = sent.map((batch) => batch.fillId)
    expect(fills[1]).toBe(fills[0] ?? "")
    expect(fills.at(-1)).not.toBe(fills[0] ?? "")
  })

  test("a value sent from a swapped control is not lost when the control leaves the page", async () => {
    const { sent, submit, session, $ } = await setup()
    const old = $<HTMLInputElement>("#city")
    old.replaceWith(old.cloneNode(true))
    $<HTMLInputElement>("#city").value = "Porto"
    submit()
    await Bun.sleep(5)
    $("#city").remove()
    session.begin({ root: $("#header"), fields: [], mapping: [], summary: { fields: [] } as never })
    await Bun.sleep(5)
    expect(sent.map((batch) => byLabel(batch, "City")?.finalValue).filter(Boolean)).toEqual(["Porto"])
  })

  test("a question answered on a step that was already sent and left does not come back into the same fill", async () => {
    const { sent, submit, session, document, $ } = await setup()
    $("#city").remove()
    session.begin({ root: document, fields: [], mapping: [], summary: { fields: [] } as never })
    await Bun.sleep(5)
    $("#app").insertAdjacentHTML("afterbegin", '<label for="city">City</label><input id="city">')
    const fields = collectFields(document).filter((field) => field.descriptor.label === "City")
    session.begin({ root: document, fields, mapping: [], summary: { fields: [] } as never })
    $<HTMLInputElement>("#city").value = "Faro"
    submit()
    await Bun.sleep(5)
    const cities = sent.filter((batch) => byLabel(batch, "City")?.finalValue)
    expect(cities.map((batch) => byLabel(batch, "City")?.finalValue)).toEqual(["Lisbon", "Faro"])
    expect(cities[1]?.fillId).not.toBe(cities[0]?.fillId ?? "")
  })

  test("the same controls rendered again with their values are still the same fill", async () => {
    const { sent, submit, session, document, $ } = await setup()
    submit()
    await Bun.sleep(5)
    $("#app").replaceWith($("#app").cloneNode(true))
    const fields = collectFields(document).filter((field) => field.descriptor.label === "City")
    session.begin({ root: document, fields, mapping: [], summary: { fields: [] } as never })
    submit()
    await Bun.sleep(5)
    expect(new Set(sent.map((batch) => batch.fillId)).size).toBe(1)
  })

  test("a field relabelled after the fill is not recorded", async () => {
    const { sent, type, submit, document } = await setup()
    type("#first", "X1234567")
    ;(document.querySelector("label[for=first]") as HTMLElement).textContent = "Passport number"
    submit()
    expect(JSON.stringify(sent)).not.toContain("X1234567")
    expect(byLabel(sent[0], "City")).toBeDefined()
  })

  test("a control the page swapped in after the fill is read where it stands, not recorded as accepted", async () => {
    const { sent, submit, $ } = await setup()
    const old = $<HTMLInputElement>("#city")
    const swapped = old.cloneNode() as HTMLInputElement
    swapped.value = "Porto"
    old.replaceWith(swapped)
    submit()
    expect(byLabel(sent[0], "City")).toMatchObject({ filledValue: "Lisbon", finalValue: "Porto" })
  })

  test("a field that left the page goes out as a batch of its own with what the person left in it", async () => {
    const { sent, type, submit, $ } = await setup()
    type("#city", "Porto")
    $("#city").remove()
    submit()
    await Bun.sleep(5)
    expect(sent).toHaveLength(2)
    expect(sent[0]?.events.map((event) => event.label)).toEqual(["City"])
    expect(byLabel(sent[0], "City")).toMatchObject({ filledValue: "Lisbon", finalValue: "Porto" })
    expect(byLabel(sent[1], "City")).toBeUndefined()
    expect(byLabel(sent[1], "First name")).toBeDefined()
  })

  test("a multi step form: step one goes out when the step is replaced and filled again, step two on submit", async () => {
    const { sent, type, submit, $, document, session } = await setup()
    type("#first", "Grace")
    $("#app").outerHTML = `<form id="app"><label for="phone">Phone</label><input id="phone" type="text"></form>`
    const [phone] = collectFields(document).filter((field) => field.descriptor.label === "Phone")
    const field = phone as NonNullable<typeof phone>
    const mapping = [{ id: field.id, action: "profile" as const, key: "p", confidence: 1, reason: "" }]
    const summary = await fillPage({ root: document, fields: [field], mapping, values: { p: "+351 1" } })
    session.begin({ root: document, fields: [field], mapping, summary })
    await Bun.sleep(5)
    expect(sent).toHaveLength(1)
    expect(byLabel(sent[0], "First name")).toMatchObject({ filledValue: "Ada", finalValue: "Grace" })

    type("#phone", "+351 2")
    submit()
    await Bun.sleep(5)
    expect(sent).toHaveLength(2)
    expect(sent[1]?.events.map((event) => event.label)).toEqual(["Phone"])
    expect(byLabel(sent[1], "Phone")).toMatchObject({ filledValue: "+351 1", finalValue: "+351 2" })
  })

  test("a follow-up carries only what changed: one correction is one corrected event", async () => {
    const { sent, type, submit } = await setup()
    type("#city", "Porto")
    submit()
    await Bun.sleep(5)
    type("#first", "Grace")
    submit()
    await Bun.sleep(5)
    type("#why", "Because")
    submit()
    await Bun.sleep(5)

    expect(sent).toHaveLength(3)
    const corrected = (label: string) =>
      sent.filter((message) => {
        const event = byLabel(message, label)
        return event && event.finalValue !== "" && event.finalValue !== event.filledValue
      }).length
    expect(corrected("City")).toBe(1)
    expect(corrected("First name")).toBe(1)
    expect(corrected("Why us")).toBe(1)
    const labels = (message: LearningRecordMessage | undefined) => message?.events.map((event) => event.label)
    expect(labels(sent[1])).toEqual(labels(sent[0]))
    expect(labels(sent[2])).toEqual(labels(sent[0]))
    expect(byLabel(sent[2], "City")).toMatchObject({ filledValue: "", finalValue: "" })
  })

  test("text typed in an empty field before the fill landed is not recorded as empty", async () => {
    const { sent, submit, $ } = await setup()
    $<HTMLTextAreaElement>("#why").value = "typed during fill"
    submit()
    expect(byLabel(sent[0], "Why us")).toMatchObject({ filledValue: "", finalValue: "typed during fill" })
  })

  test("a search box in the form is kept as a blank entry, never with its text", async () => {
    const html = `<form id="app"><label for="first">First name</label><input id="first" type="text">
      <label for="s">Quick search</label><input id="s" type="text"></form>`
    const { sent, type, submit } = await setup(undefined, { html })
    type("#s", "my secret search")
    submit()
    expect(byLabel(sent[0], "Quick search")).toMatchObject({ filledValue: "", finalValue: "" })
    expect(JSON.stringify(sent)).not.toContain("secret search")
  })

  test("a field of another form is kept as a blank entry, never with its text", async () => {
    const html = `<form id="app"><label for="first">First name</label><input id="first" type="text">
      <label for="city">City</label><input id="city" type="text"></form>
      <form id="other"><label for="nick">Nickname</label><input id="nick" type="text"></form>`
    const { sent, type, submit } = await setup(undefined, { html })
    type("#nick", "Gracie")
    submit()
    expect(byLabel(sent[0], "Nickname")).toMatchObject({ filledValue: "", finalValue: "" })
    expect(JSON.stringify(sent)).not.toContain("Gracie")
  })

  test("a field relabelled to something harmless is kept as a blank entry, never with its text", async () => {
    const { sent, type, submit, document } = await setup()
    type("#city", "Porto")
    ;(document.querySelector("label[for=city]") as HTMLElement).textContent = "Favorite color"
    submit()
    expect(byLabel(sent[0], "City")).toMatchObject({ filledValue: "", finalValue: "" })
    expect(JSON.stringify(sent)).not.toContain("Porto")
    expect(JSON.stringify(sent)).not.toContain("Favorite color")
  })

  test("at most 60 events go out in a batch", async () => {
    const inputs = Array.from({ length: 70 }, (_, i) => `<label for="q${i}">Question ${i}</label><input id="q${i}">`)
    const { sent, submit } = await setup(undefined, { html: `<form id="app">${inputs.join("")}</form>` })
    submit()
    expect(sent[0]?.events).toHaveLength(60)
  })

  test("a batch stays under the request size the api takes", async () => {
    const options = Array.from({ length: 50 }, (_, i) => `<option>${String(i).padEnd(100, "x")}</option>`).join("")
    const selects = Array.from(
      { length: 40 },
      (_, i) => `<label for="s${i}">Pick ${i}</label><select id="s${i}">${options}</select>`,
    )
    const { sent, submit } = await setup(undefined, { html: `<form id="app">${selects.join("")}</form>` })
    submit()
    const size = (sent[0]?.events ?? []).reduce(
      (sum, event) =>
        sum + event.label.length + event.options.join("").length + event.filledValue.length + event.finalValue.length,
      0,
    )
    expect(size).toBeLessThanOrEqual(100_000)
    expect(sent[0]?.events.length).toBeLessThan(40)
  })

  test("a long value is cut just past the autofill limit", async () => {
    const { sent, type, submit } = await setup()
    type("#why", "y".repeat(500))
    submit()
    expect(byLabel(sent[0], "Why us")?.finalValue).toHaveLength(301)
  })

  test("passwords, private labels and card numbers never leave the frame", async () => {
    const html = `${FORM}
      <label for="ssn">Social security number</label><input id="ssn" type="text">
      <label for="ref">Reference</label><input id="ref" type="text">`
    const { sent, type, submit } = await setup(undefined, { html })
    type("#ref", "4242 4242 4242 4242")
    type("#ssn", "078-05-1120")
    submit()

    const text = JSON.stringify(sent)
    expect(text).not.toContain("4242")
    expect(text).not.toContain("078-05")
    expect(byLabel(sent[0], "Social security number")).toBeUndefined()
    expect(byLabel(sent[0], "Password")).toBeUndefined()
    expect(byLabel(sent[0], "Reference")).toMatchObject({ filledValue: "", finalValue: "" })
  })

  describe("a phone the page shows without its dial code", () => {
    const PHONE = `<form id="app"><label for="phone">Phone</label><input id="phone" type="tel"></form>`

    async function phone() {
      const { document, window, $ } = mount(PHONE)
      $<HTMLInputElement>("#phone").addEventListener("input", (event) => {
        const input = event.target as HTMLInputElement
        input.value = input.value.replace(/^\+351\s*/, "")
      })
      const fields = collectFields(document)
      const mapping = [
        { id: fields[0]?.id as string, action: "profile" as const, key: "phone", confidence: 1, reason: "" },
      ]
      const summary = await fillPage({ root: document, fields, mapping, values: { phone: "+351 912 345 678" } })
      const sent: LearningRecordMessage[] = []
      const session = createLearningSession({
        send: async (message) => {
          sent.push(message)
          return { ok: true }
        },
        doc: document,
        win: window as unknown as Window,
        url: () => "https://jobs.example.com/apply",
        idleMs: 60_000,
        activated: () => true,
      })
      session.begin({ root: document, fields, mapping, summary })
      const submit = () =>
        $("#app").dispatchEvent(
          trusted(new (window as never as { Event: typeof Event }).Event("submit", { bubbles: true })),
        )
      return { sent, submit, $, window, session, document, fields, mapping, summary }
    }

    test("is not recorded while it stays as the fill left it: the field matches, the national number teaches nothing", async () => {
      const { sent, submit, $ } = await phone()
      expect($<HTMLInputElement>("#phone").value).toBe("912 345 678")
      submit()
      expect(byLabel(sent[0], "Phone")).toMatchObject({ type: "tel", filledValue: "", finalValue: "" })
      expect(JSON.stringify(sent)).not.toContain("912")
    })

    test("is recorded again once a later fill leaves it as the page shows it", async () => {
      const { sent, submit, session, document, fields, mapping, summary } = await phone()
      const plain = { ...summary, fields: summary.fields.map(({ moved: _moved, ...field }) => field) }
      session.begin({ root: document, fields, mapping, summary: plain })
      submit()
      expect(byLabel(sent[0], "Phone")).toMatchObject({ filledValue: "912 345 678", finalValue: "912 345 678" })
    })

    test("is recorded as typed when the person changes it", async () => {
      const { sent, submit, $, window } = await phone()
      const input = $<HTMLInputElement>("#phone")
      const fire = (type: string) =>
        input.dispatchEvent(trusted(new (window as never as { Event: typeof Event }).Event(type, { bubbles: true })))
      fire("keydown")
      input.value = "912 000 111"
      fire("input")
      fire("change")
      submit()
      expect(byLabel(sent[0], "Phone")).toMatchObject({ filledValue: "912 345 678", finalValue: "912 000 111" })
    })
  })
})
