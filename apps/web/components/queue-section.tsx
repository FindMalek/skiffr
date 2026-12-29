import { RowIntro } from "./row-intro"

const JOBS = [
  { company: "Thistle Games", role: "Software Engineer, Growth", from: "Added by hand", age: "2 weeks ago" },
  { company: "Inkwell Media", role: "Senior Frontend Engineer", from: "Gmail · LinkedIn", age: "6 days ago" },
  { company: "Quartz Ledger", role: "Tech Lead, Infrastructure", from: "Watched · Quartz Ledger", age: "Yesterday" },
  { company: "Nimbus Forge", role: "Platform Engineer", from: "Watched · Nimbus Forge", age: "Today" },
]

const AROUND = [
  {
    title: "Jobs come to you",
    text: "Paste a link or watch a careers page or feed. With a Google client of your own, LinkedIn, Indeed and Glassdoor alerts in Gmail join the queue too.",
  },
  {
    title: "A CV for each posting",
    text: "Through Reactive Resume, skiffr reorders and trims your own sentences to fit the job. It cannot write a claim you did not.",
  },
  {
    title: "See what gets replies",
    text: "Applications, replies and interviews by source, site and role, next to how often you had to correct a fill.",
  },
]

export function QueueSection() {
  return (
    <section className="border-b" aria-labelledby="queue">
      <RowIntro id="queue" title="One queue for the whole search.">
        The dashboard keeps the jobs you mean to apply to in order. Open the next one, fill it, submit it, move on.
      </RowIntro>
      <div className="overflow-x-auto border-t">
        <table className="w-full min-w-160 text-left text-sm">
          <caption className="sr-only">An example queue</caption>
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th className="px-6 py-3 font-normal lg:ps-12">Company</th>
              <th className="px-6 py-3 font-normal">Role</th>
              <th className="px-6 py-3 font-normal">Found through</th>
              <th className="px-6 py-3 text-right font-normal lg:pe-12">Queued</th>
            </tr>
          </thead>
          <tbody>
            {JOBS.map((job) => (
              <tr key={job.company} className="border-b first:bg-muted last:border-0">
                <th scope="row" className="px-6 py-4 font-medium lg:ps-12">
                  {job.company}
                </th>
                <td className="px-6 py-4">{job.role}</td>
                <td className="px-6 py-4 text-muted-foreground">{job.from}</td>
                <td className="px-6 py-4 text-right text-muted-foreground lg:pe-12">{job.age}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid border-t md:grid-cols-3 md:divide-x max-md:divide-y">
        {AROUND.map((item) => (
          <div key={item.title} className="flex flex-col gap-2 px-6 py-8 lg:px-12 lg:py-10">
            <h3 className="font-medium text-base">{item.title}</h3>
            <p className="text-muted-foreground text-sm leading-relaxed">{item.text}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
