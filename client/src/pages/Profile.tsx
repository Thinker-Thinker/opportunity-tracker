import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeading } from "@/components/WorkspacePrimitives";
import { trpc } from "@/lib/trpc";
import { BrainCircuit, CheckCircle2, Link2, Plus, Save, Sparkles } from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";

type SourceType = "rss" | "api" | "ats" | "web" | "manual";

export default function Profile() {
  const profile = trpc.profile.me.useQuery();
  const sources = trpc.sources.list.useQuery();
  const utils = trpc.useUtils();
  const [cvText, setCvText] = useState("");
  const [voiceNotes, setVoiceNotes] = useState("");
  const [weights, setWeights] = useState({ suitabilityWeight: 50, urgencyWeight: 30, efficiencyWeight: 20 });
  const [source, setSource] = useState({ name: "", url: "", type: "web" as SourceType, category: "", shareRequested: false });

  useEffect(() => {
    if (!profile.data) return;
    setCvText(profile.data.cvText ?? "");
    setVoiceNotes(profile.data.voiceNotes ?? "");
    setWeights({ suitabilityWeight: profile.data.suitabilityWeight, urgencyWeight: profile.data.urgencyWeight, efficiencyWeight: profile.data.efficiencyWeight });
  }, [profile.data]);

  const save = trpc.profile.save.useMutation({ onSuccess: () => { toast.success("Profile preferences saved."); utils.profile.me.invalidate(); } });
  const parse = trpc.profile.parseCv.useMutation({ onSuccess: () => { toast.success("Your CV has been structured into a profile."); utils.profile.me.invalidate(); } });
  const addSource = trpc.sources.create.useMutation({
    onSuccess: (result) => {
      const count = result.refresh.opportunities;
      if (result.refresh.errors.length) toast.warning(`Source saved, but collection needs attention: ${result.refresh.errors[0]}`);
      else toast.success(count ? `${count} ${count === 1 ? "opportunity" : "opportunities"} processed and added to discovery.` : "Source saved. No eligible listings were found on its first refresh.");
      utils.sources.list.invalidate();
      utils.opportunities.list.invalidate();
      utils.notifications.list.invalidate();
      setSource({ name: "", url: "", type: "web", category: "", shareRequested: false });
    },
  });

  const submitProfile = (event: FormEvent) => {
    event.preventDefault();
    if (weights.suitabilityWeight + weights.urgencyWeight + weights.efficiencyWeight !== 100) return toast.error("The three score weights must total 100.");
    save.mutate({ cvText, voiceNotes, ...weights });
  };
  const submitSource = (event: FormEvent) => {
    event.preventDefault();
    addSource.mutate({ ...source, category: source.category ? source.category as import("@shared/kinds").OpportunityKind : null });
  };

  return <div className="container">
    <PageHeading eyebrow="Profile & sources" title="Shape your signal." description="Your profile tells the matching engine what to value. A new source now refreshes immediately, rather than waiting for the scheduled collection cycle." />
    <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
      <form onSubmit={submitProfile} className="soft-card p-6">
        <div className="flex items-center justify-between gap-3"><div><p className="eyebrow">Your direction</p><h2 className="editorial-title mt-1 text-2xl">Career profile</h2></div><Button size="sm" type="button" variant="secondary" disabled={parse.isPending || cvText.trim().length < 80} onClick={() => parse.mutate({ cvText })}><BrainCircuit className="mr-2 h-4 w-4" />{parse.isPending ? "Parsing…" : "Parse CV with AI"}</Button></div>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">Paste CV text to extract skills, domains, career stage, languages, locations, and education level. You will set discovery interests during the focused onboarding step.</p>
        <div className="mt-5"><Label htmlFor="cv">CV text</Label><Textarea id="cv" value={cvText} onChange={event => setCvText(event.target.value)} className="mt-2 min-h-48 resize-y" placeholder="Paste your CV or résumé text here…" /></div>
        <div className="mt-5"><Label htmlFor="voice">Personal voice notes</Label><Textarea id="voice" value={voiceNotes} onChange={event => setVoiceNotes(event.target.value)} className="mt-2 min-h-24" placeholder="How should letters sound? What should always be emphasised?" /></div>
        <div className="mt-6 rounded-xl bg-secondary/55 p-4"><div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /><p className="text-sm font-bold">Your scoring lens</p></div><p className="mt-1 text-xs leading-5 text-muted-foreground">Choose how the composite score prioritizes Suitability, Urgency, and Efficiency. All three must total 100.</p><div className="mt-4 grid gap-3 sm:grid-cols-3">{([ ["Suitability", "suitabilityWeight"], ["Urgency", "urgencyWeight"], ["Efficiency", "efficiencyWeight"] ] as const).map(([label, key]) => <div key={key}><Label className="text-xs">{label}</Label><div className="mt-1 flex items-center rounded-lg border border-border bg-card px-3"><Input className="h-9 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0" type="number" min="0" max="100" value={weights[key]} onChange={event => setWeights(previous => ({ ...previous, [key]: Number(event.target.value) }))} /><span className="text-xs text-muted-foreground">%</span></div></div>)}</div></div>
        <Button className="mt-6" type="submit" disabled={save.isPending}><Save className="mr-2 h-4 w-4" />Save profile preferences</Button>
      </form>
      <div className="space-y-6">
        <form onSubmit={submitSource} className="soft-card p-6"><p className="eyebrow">Source library</p><h2 className="editorial-title mt-1 text-2xl">Add a source</h2><p className="mt-3 text-sm leading-6 text-muted-foreground">Paste a public opportunity page, RSS/Atom feed, public API, or Greenhouse/Lever/Ashby job board. The platform identifies the connection where it can and begins a first refresh immediately.</p><div className="mt-5 space-y-3"><div><Label htmlFor="source-name">Source name</Label><Input id="source-name" className="mt-1.5" value={source.name} onChange={event => setSource(previous => ({ ...previous, name: event.target.value }))} placeholder="Example: University funding news" required /></div><div><Label htmlFor="source-url">Public URL</Label><Input id="source-url" className="mt-1.5" value={source.url} onChange={event => setSource(previous => ({ ...previous, url: event.target.value }))} placeholder="https://…" type="url" required /></div><div className="grid grid-cols-2 gap-3"><div><Label htmlFor="source-type">Connection</Label><select id="source-type" value={source.type} onChange={event => setSource(previous => ({ ...previous, type: event.target.value as SourceType }))} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="web">Automatic page scan</option><option value="rss">RSS / Atom</option><option value="api">Public API</option><option value="ats">ATS board</option><option value="manual">Try automatic scan</option></select></div><div><Label htmlFor="category">Focus</Label><select id="category" value={source.category} onChange={event => setSource(previous => ({ ...previous, category: event.target.value }))} className="mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Any type</option><option value="scholarship">Scholarship</option><option value="grant">Grant</option><option value="seminar">Seminar</option><option value="conference">Conference</option><option value="job">Job</option><option value="phd">PhD / Master's</option><option value="internship">Internship</option><option value="fellowship">Fellowship</option><option value="paper">Paper submission</option></select></div></div><label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-secondary/35 p-3"><input className="mt-0.5 h-4 w-4 accent-primary" type="checkbox" checked={source.shareRequested} onChange={event => setSource(previous => ({ ...previous, shareRequested: event.target.checked }))} /><span><span className="block text-sm font-semibold">Offer this source to the community</span><span className="mt-0.5 block text-xs leading-5 text-muted-foreground">If it yields enough high-quality, public opportunity listings, the platform can approve it for the shared internal catalog. Otherwise it remains private to your workspace.</span></span></label></div><Button className="mt-5" type="submit" disabled={addSource.isPending}><Plus className="mr-2 h-4 w-4" />{addSource.isPending ? "Refreshing source…" : "Add & refresh source"}</Button></form>
        <section className="soft-card p-6"><div className="flex items-center gap-2"><Link2 className="h-4 w-4 text-primary" /><p className="text-sm font-bold">Connected & curated sources</p></div><div className="mt-4 space-y-2">{sources.data?.length ? sources.data.map(item => <div className="flex items-center justify-between rounded-xl bg-secondary/55 px-3 py-2.5" key={item.id}><div className="min-w-0"><p className="truncate text-sm font-semibold">{item.name}</p><p className="mt-0.5 text-[0.68rem] uppercase tracking-wide text-muted-foreground">{item.isBuiltIn ? "Curated catalog" : item.reviewStatus === "pending_review" ? "Community review" : item.type} · {item.status}</p></div>{item.status === "active" ? <CheckCircle2 className="h-4 w-4 text-[#589461]" /> : <span className="h-2 w-2 rounded-full bg-amber-500" />}</div>) : <p className="text-sm leading-6 text-muted-foreground">The curated catalog is being prepared. Add your first source above to begin.</p>}</div></section>
      </div>
    </div>
  </div>;
}
