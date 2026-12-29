import { RowIntro } from "./row-intro"

const STEPS = [
  {
    when: "First application",
    question: "Notice period",
    value: "1 month",
    old: true,
    note: "You change it to two weeks before you submit.",
  },
  {
    when: "Next application",
    question: "Notice period",
    value: "Two weeks",
    note: "Your correction is filled in, unless you confirmed another answer yourself.",
  },
  {
    when: "When you keep changing it",
    question: "How did you hear about us?",
    value: "Stop filling it?",
    note: "The dashboard asks whether to keep an answer or leave the field to you.",
  },
]

export function Learning() {
  return (
    <section className="border-b" aria-labelledby="learning">
      <RowIntro id="learning" title="Correct an answer once.">
        When you change a short answer after a fill, skiffr uses your version for that question next time. Fields it
        recognizes as sensitive are not saved. You can read, change or delete every answer in the dashboard.
      </RowIntro>
      <ol className="grid border-t md:grid-cols-3 md:divide-x max-md:divide-y">
        {STEPS.map((step) => (
          <li key={step.when} className="flex flex-col gap-6 px-6 py-8 lg:px-12 lg:py-10">
            <p className="font-medium">{step.when}</p>
            <div className="flex flex-col gap-2 text-sm">
              <span className="text-muted-foreground">{step.question}</span>
              <span className="flex h-10 items-center border border-input bg-card px-3">
                {step.old ? (
                  <>
                    <s className="me-2 text-muted-foreground">{step.value}</s> Two weeks
                  </>
                ) : (
                  step.value
                )}
              </span>
            </div>
            <p className="text-muted-foreground text-sm leading-relaxed">{step.note}</p>
          </li>
        ))}
      </ol>
    </section>
  )
}
