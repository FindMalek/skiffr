import { docsHref } from "@/lib/seo"
import { RowIntro } from "./row-intro"

const RULES = [
  { what: "Name, city, country, work authorization, links", model: "Sees the value", stored: "Saved in the database" },
  {
    what: "Career fields such as headline, summary, skills, languages, notice period",
    model: "Sees the value",
    stored: "Saved in the database",
  },
  {
    what: "Email, phone, expected pay",
    model: "Sees that the field exists, not the value",
    stored: "Saved in the database",
  },
  {
    what: "Government ids, birth date, gender, ethnicity, health",
    model: "Gets no value from skiffr",
    stored: "Left empty for you when recognized",
  },
  { what: "Passwords and hidden fields", model: "Never asked", stored: "Never touched" },
]

export function PrivacySection() {
  return (
    <section className="border-b" aria-labelledby="privacy">
      <RowIntro id="privacy" title="You can check exactly what the model sees.">
        Run skiffr on your own server, with your own database and your own Groq, OpenAI or Anthropic key. This is what
        the model gets when a form is matched to your profile.
      </RowIntro>
      <div className="overflow-x-auto border-t">
        <table className="w-full min-w-160 text-left text-sm">
          <caption className="sr-only">What the model and skiffr do with each kind of field</caption>
          <thead className="text-muted-foreground">
            <tr className="border-b">
              <th className="px-6 py-3 font-normal lg:ps-12">On the form</th>
              <th className="px-6 py-3 font-normal">The model</th>
              <th className="px-6 py-3 font-normal lg:pe-12">skiffr</th>
            </tr>
          </thead>
          <tbody>
            {RULES.map((rule) => (
              <tr key={rule.what} className="border-b last:border-0">
                <th scope="row" className="px-6 py-4 font-medium lg:ps-12">
                  {rule.what}
                </th>
                <td className="px-6 py-4 text-muted-foreground">{rule.model}</td>
                <td className="px-6 py-4 text-muted-foreground lg:pe-12">{rule.stored}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="border-t px-6 py-5 text-muted-foreground text-sm lg:px-12">
        Tailoring a CV also sends the resume text and the posting, when you ask for it.{" "}
        <a href={docsHref("privacy")} className="text-foreground underline underline-offset-4">
          Read the full list
        </a>
      </p>
    </section>
  )
}
