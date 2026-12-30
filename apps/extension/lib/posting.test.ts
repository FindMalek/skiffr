import { expect, test } from "bun:test"
import { mount } from "./fill/test-dom"
import { readPosting } from "./posting"

function read(url: string, page: { title?: string; body?: string; site?: string }) {
  const { document } = mount(page.body ?? "")
  document.title = page.title ?? ""
  if (page.site) {
    const meta = document.createElement("meta")
    meta.setAttribute("property", "og:site_name")
    meta.content = page.site
    document.head.append(meta)
  }
  const { title, company } = readPosting(document, url)
  return [title, company]
}

const ID = "2b1c5f57-0a6d-4c8e-9f1d-3a7e5d9c1b11"

test("the title is the heading, and the company comes from the board", () => {
  expect(
    read("https://job-boards.greenhouse.io/acme/jobs/1", {
      title: "Job Application for Backend Engineer at Acme Inc",
      body: "<h1>Backend Engineer</h1>",
    }),
  ).toEqual(["Backend Engineer", "Acme Inc"])
  expect(read(`https://jobs.ashbyhq.com/big-corp/${ID}/application`, { body: "<h1>Designer</h1>" })).toEqual([
    "Designer",
    "Big Corp",
  ])
  expect(
    read("https://boards.greenhouse.io/embed/job_app?for=acme&token=1", { body: "<h1>Apply for Data Analyst</h1>" }),
  ).toEqual(["Data Analyst", "Acme"])
})

test("a page without a heading for the job is read from its title, whichever side the company is on", () => {
  const lever = `https://jobs.lever.co/leverdemo-2/${ID}/apply`
  expect(read(lever, { title: "Lever Demo 2 - Customer Success Manager" })).toEqual([
    "Customer Success Manager",
    "Lever Demo 2",
  ])
  expect(
    read("https://careers.acme.dev/apply", { title: "Full-Stack Engineer – Careers – Acme", site: "Acme" }),
  ).toEqual(["Full-Stack Engineer", "Acme"])
})

test("a step or a generic page names no job", () => {
  for (const heading of [
    "Apply now",
    "Careers",
    "My Information",
    "Application form",
    "Join our team",
    "Review",
    "Apply for this position",
    "Submit your application",
    "Start Your Application",
    "Easy Apply",
    "Application Questions",
  ]) {
    expect([heading, read("https://careers.acme.dev/apply", { body: `<h1>${heading}</h1>` })[0]]).toEqual([heading, ""])
  }
})

test("a job title that starts with a generic word is kept", () => {
  for (const heading of [
    "Review Manager",
    "Information Security Engineer",
    "Application Support Engineer",
    "Home Care Nurse",
  ]) {
    expect(read("https://careers.acme.dev/apply", { body: `<h1>${heading}</h1>` })[0]).toBe(heading)
  }
})

test("a careers page of the company itself names it by its address", () => {
  expect(
    read("https://careers.acme.dev/jobs/1", { title: "Berlin - Engineer - Acme", body: "<h1>Engineer</h1>" }),
  ).toEqual(["Engineer", "Acme"])
  expect(read("https://careers.acme.dev/jobs/1", { body: "<h1>Engineer</h1>" })).toEqual(["Engineer", "acme.dev"])
})

test("a role with a separator in it is kept whole", () => {
  const lever = `https://jobs.lever.co/acme/${ID}/apply`
  const role = "Backend Software Engineer - Application Development"
  expect(read(lever, { title: `Acme - ${role}` })).toEqual([role, "Acme"])
  expect(read(lever, { title: `Acme Payments Europe - ${role}` })).toEqual([role, "Acme Payments Europe"])
})

test("a Lever role that ends in a word pages use for themselves is kept whole", () => {
  expect(read(`https://jobs.lever.co/acme/${ID}`, { title: "Acme - Account Executive - Education" })).toEqual([
    "Account Executive - Education",
    "Acme",
  ])
})

test("headings of the job description are not the role", () => {
  expect(
    read(`https://jobs.ashbyhq.com/ramp/${ID}/application`, {
      title: "Customer Activation Manager | Mid-Market @ Ramp",
      body: "<h1>About Ramp</h1><h1>About the Role</h1>",
    }),
  ).toEqual(["Customer Activation Manager | Mid-Market", "Ramp"])
})

test("a role that has the company's name in it, or a two part domain, is not taken for the company", () => {
  expect(
    read("https://job-boards.greenhouse.io/stripe/jobs/1", {
      title: "Job Application for Stripe Terminal Engineer at Stripe",
      body: "<h1>Stripe Terminal Engineer</h1>",
    }),
  ).toEqual(["Stripe Terminal Engineer", "Stripe"])
  expect(
    read("https://careers.acme.co.uk/1", { title: "Content Designer - Acme", body: "<h1>Content Designer</h1>" }),
  ).toEqual(["Content Designer", "Acme"])
})

test("a heading nobody sees is not the role", () => {
  const { document } = mount("<h1>Old role</h1><h1>Designer</h1>")
  const [hidden] = document.querySelectorAll("h1")
  Object.assign(hidden as object, { checkVisibility: () => false })
  expect(readPosting(document, "https://careers.acme.dev/1").title).toBe("Designer")
})

test("an aggregator is not the company", () => {
  expect(
    read("https://www.linkedin.com/jobs/view/1", { title: "Engineer at Acme | LinkedIn", site: "LinkedIn" }),
  ).toEqual(["Engineer", "Acme"])
})
