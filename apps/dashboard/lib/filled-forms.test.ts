import { expect, test } from "bun:test"
import { employerOf } from "./filled-forms"

test("the employer comes from the path or the subdomain, and a shared address names nobody", () => {
  expect(employerOf("job-boards.greenhouse.io/mercury")).toBe("mercury")
  expect(employerOf("boards.greenhouse.io/embed")).toBeNull()
  expect(employerOf("jobs.smartrecruiters.com/oneclick-ui")).toBeNull()
  expect(employerOf("cito.jobs.personio.de")).toBe("cito")
  expect(employerOf("group1001wd.wd5.myworkdayjobs.com")).toBe("group1001wd")
  expect(employerOf("careers.upstart.com")).toBeNull()
})
