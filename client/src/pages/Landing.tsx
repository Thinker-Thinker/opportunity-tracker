import { Button } from "@/components/ui/button";
import { startLogin } from "@/const";
import { trpc } from "@/lib/trpc";
import { BellRing, BriefcaseBusiness, Compass, Files, PenLine, Sparkles } from "lucide-react";
import { Link } from "wouter";

const features = [
  { icon: Compass, title: "One feed for every opportunity", text: "Scholarships, fully funded Master's and PhD places, grants, conferences and jobs, collected daily from trusted public sources." },
  { icon: Sparkles, title: "Scored for you", text: "Each opportunity gets a clear Suitability, Urgency and Efficiency score from your profile, with the reasons shown." },
  { icon: BriefcaseBusiness, title: "Track every application", text: "Move each one from New to Won/Rejected on a board, with deadlines and follow-ups in one place." },
  { icon: Files, title: "A private document vault", text: "Keep your CV, transcripts and certificates versioned and ready, visible only to you." },
  { icon: PenLine, title: "Draft studio", text: "Get a truthful first draft of a cover letter, motivation letter or statement of purpose to edit." },
  { icon: BellRing, title: "Reminders that matter", text: "Deadline, follow-up and preparation reminders so nothing slips." },
];

export default function Landing() {
  const status = trpc.access.status.useQuery(undefined, { retry: false });
  const inviteOnly = status.data?.registrationMode !== "open";
  return (
    <main className="min-h-screen bg-[radial-gradient(circle_at_top_right,oklch(0.92_0.04_325),transparent_32%),var(--background)]">
      <div className="container max-w-5xl py-14 sm:py-20">
        <p className="eyebrow">Opportunity Atlas</p>
        <h1 className="editorial-title mt-4 max-w-3xl text-4xl sm:text-6xl">Find the opportunities worth your time, and finish the applications.</h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground">
          A calm workspace that gathers scholarships, funded postgraduate places, grants, conferences and jobs, scores them against your profile, and keeps every application moving.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button size="lg" onClick={() => startLogin()}>Sign in with Google</Button>
          {inviteOnly && <span className="text-sm text-muted-foreground">Invite-only for now. Signing in sends a request if you're not on the list yet.</span>}
        </div>
        <section className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(feature => (
            <article key={feature.title} className="soft-card p-5">
              <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary"><feature.icon className="h-4 w-4" /></div>
              <h2 className="mt-4 text-base font-semibold">{feature.title}</h2>
              <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{feature.text}</p>
            </article>
          ))}
        </section>
        <footer className="mt-14 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span>No application fees are ever charged here.</span>
          <Link href="/privacy" className="underline-offset-4 hover:underline">Privacy</Link>
        </footer>
      </div>
    </main>
  );
}
