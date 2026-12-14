import { Link } from "wouter";

const sections: Array<{ title: string; body: string[] }> = [
  {
    title: "What we store",
    body: [
      "Your Google account's name, email address and a stable account id, so you can sign in.",
      "What you add yourself: your profile and interests, CV text, documents in your vault, tracked applications, reminders, drafts and saved searches.",
      "Scores and explanations the site works out for you, and the time you last signed in.",
      "If you link Gmail: a read-only key to your mailbox, stored encrypted. The site looks at sender, subject and a short snippet of recent mail, and keeps only those details for mail that matches one of your applications. It never sends, deletes or changes mail, and you can unlink it on the Today page at any time.",
    ],
  },
  {
    title: "How it's used",
    body: [
      "Only to run your workspace: matching opportunities to your profile, reminding you of deadlines and helping you draft applications.",
      "When AI features are switched on, the relevant text (for example your CV text or a draft request) is sent to the configured AI provider to produce the result. It is not used for advertising.",
      "We don't sell your data or share it with other members. Your documents are visible only to your account.",
    ],
  },
  {
    title: "Opportunity data",
    body: [
      "Listings are collected from public pages and feeds. Each one links back to its original source; always confirm details there before applying.",
    ],
  },
  {
    title: "Your choices",
    body: [
      "You can edit or remove what you've added at any time. To delete your account and everything in it, contact the site's administrator, who will remove it.",
    ],
  },
];

export default function Privacy() {
  return (
    <main className="min-h-screen bg-background">
      <div className="container max-w-3xl py-14">
        <p className="eyebrow">Opportunity Atlas</p>
        <h1 className="editorial-title mt-3 text-4xl">Privacy</h1>
        <p className="mt-3 text-sm text-muted-foreground">A plain summary of what this site keeps and why.</p>
        {sections.map(section => (
          <section key={section.title} className="mt-8">
            <h2 className="text-lg font-semibold">{section.title}</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-muted-foreground">
              {section.body.map(line => <li key={line}>{line}</li>)}
            </ul>
          </section>
        ))}
        <Link href="/" className="mt-10 inline-block text-sm font-semibold text-primary hover:underline">Back to the home page</Link>
      </div>
    </main>
  );
}
