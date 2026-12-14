import { AddApplicationDialog } from "@/components/AddApplicationDialog";
import { Button } from "@/components/ui/button";
import { PageHeading, EmptyState, KindBadge, formatDate } from "@/components/WorkspacePrimitives";
import { asStringArray, isRequirementReady } from "@/lib/documentUtils";
import { trpc } from "@/lib/trpc";
import { rowsFromTrackerCsv } from "@shared/trackerImport";
import { APPLICATION_STAGES, STAGE_LABELS } from "@shared/kinds";
import { useLocation } from "wouter";
import { CalendarDays, Upload, CheckCircle2, ChevronRight, Circle, Clock3, FileCheck2, ListChecks, MessageCircle, Plus, StickyNote } from "lucide-react";
import { useMemo, useRef } from "react";
import { toast } from "sonner";

const columns = [{ key: "new", label: "New" }, { key: "shortlisted", label: "Shortlisted" }, { key: "preparing", label: "Preparing" }, { key: "applied", label: "Applied" }, { key: "under_review", label: "Under Review" }, { key: "interview", label: "Interview" }, { key: "won_rejected", label: "Won/Rejected" }] as const;
const finalStages = ["won", "rejected"];
const replyBadges: Record<string, string> = { acknowledged: "Received", request: "They asked for something", interview: "Interview invite", offer: "Good news", rejected: "Decision in", other: "New reply" };
const followUps = [{ label: "Check acknowledgement", days: 3 }, { label: "Follow up politely", days: 10 }, { label: "Prepare interview notes", days: 14 }];
const checklistTemplates = [
  { value: "academic", label: "Academic application", documents: ["CV", "transcript", "certificate", "essay"] },
  { value: "job", label: "Job application", documents: ["CV", "certificate", "essay"] },
  { value: "event", label: "Conference / seminar", documents: ["CV", "essay"] },
] as const;

function dateKey(value: Date) { return `${value.getFullYear()}-${value.getMonth()}-${value.getDate()}`; }
function monthDay(value: Date) { return value.toLocaleDateString(undefined, { month: "short", day: "numeric" }); }

export default function Applications() {
  const [, setLocation] = useLocation();
  const applications = trpc.applications.list.useQuery();
  const documents = trpc.documents.list.useQuery();
  const utils = trpc.useUtils();
  const update = trpc.applications.save.useMutation({ onSuccess: () => { utils.applications.list.invalidate(); toast.success("Application updated."); } });
  const createReminder = trpc.reminders.create.useMutation({ onSuccess: () => { utils.reminders.list.invalidate(); toast.success("Follow-up reminder added."); } });
  const importRows = trpc.applications.importRows.useMutation({ onSuccess: result => { utils.applications.list.invalidate(); toast.success(`Imported ${result.imported} rows from your tracker.`); }, onError: error => toast.error(error.message) });
  const fileInput = useRef<HTMLInputElement>(null);
  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2_000_000) { toast.error("That file is too large. Export one sheet as CSV and try again."); return; }
    const { rows: parsed, skipped, missingColumns } = rowsFromTrackerCsv(await file.text());
    if (missingColumns.length) { toast.error(`The CSV needs these columns: ${missingColumns.join(", ")}.`); return; }
    if (!parsed.length) { toast.error("No rows with an opportunity name were found."); return; }
    if (skipped) toast.info(`${skipped} rows were skipped because they had no opportunity name or went past the limit.`);
    importRows.mutate({ rows: parsed });
    if (fileInput.current) fileInput.current.value = "";
  };
  const rows = applications.data ?? [];
  const activeRows = rows.filter(({ application }) => !finalStages.includes(application.stage));
  const now = useMemo(() => new Date(), []);
  const soon = activeRows.filter(({ application }) => application.deadlineAt && application.deadlineAt.getTime() >= now.getTime() && application.deadlineAt.getTime() <= now.getTime() + 14 * 86_400_000);
  const preparing = activeRows.filter(({ application }) => application.stage === "preparing").length;
  const readiness = useMemo(() => {
    const required = activeRows.flatMap(({ application }) => asStringArray(application.requiredDocuments));
    const ready = required.filter(requirement => isRequirementReady(requirement, documents.data ?? []));
    return { total: required.length, ready: ready.length };
  }, [activeRows, documents.data]);
  const calendar = useMemo(() => {
    const start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - start.getDay());
    return Array.from({ length: 28 }, (_, index) => { const day = new Date(start); day.setDate(start.getDate() + index); return day; });
  }, [now]);
  const deadlinesByDay = useMemo(() => {
    const map = new Map<string, typeof rows>();
    rows.forEach(row => { if (!row.application.deadlineAt || finalStages.includes(row.application.stage)) return; const key = dateKey(row.application.deadlineAt); map.set(key, [...(map.get(key) ?? []), row]); });
    return map;
  }, [rows]);
  const addFollowUp = (applicationId: number, title: string, days: number) => {
    const dueAt = new Date(); dueAt.setDate(dueAt.getDate() + days); dueAt.setHours(9, 0, 0, 0);
    createReminder.mutate({ applicationId, type: "follow_up", title, dueAt });
  };
  const applyChecklistTemplate = (opportunityId: number, existing: string[], templateValue: string) => {
    const template = checklistTemplates.find(item => item.value === templateValue);
    if (!template) return;
    update.mutate({ opportunityId, requiredDocuments: Array.from(new Set([...existing, ...template.documents])) });
    toast.info(`${template.label} checklist applied.`);
  };

  return <div className="container">
    <PageHeading eyebrow="Application tracker" title="Move each application forward." description="Keep deadlines, required documents, and thoughtful next steps visible throughout the application journey." action={<div className="flex flex-wrap gap-2"><AddApplicationDialog /><input ref={fileInput} type="file" accept=".csv,text/csv" className="hidden" onChange={event => handleImport(event.target.files?.[0])} /><Button variant="outline" disabled={importRows.isPending} onClick={() => fileInput.current?.click()}><Upload className="mr-2 h-4 w-4" />{importRows.isPending ? "Importing..." : "Import tracker CSV"}</Button></div>} />

    <section className="mb-6 grid gap-3 md:grid-cols-3" aria-label="Application insights">
      <div className="soft-card p-4"><div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Active applications</p><FileCheck2 className="h-4 w-4 text-primary" /></div><p className="editorial-title mt-3 text-3xl">{activeRows.length}</p><p className="mt-1 text-xs text-muted-foreground">Across your current pipeline</p></div>
      <div className="soft-card p-4"><div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Due in 14 days</p><Clock3 className="h-4 w-4 text-primary" /></div><p className="editorial-title mt-3 text-3xl">{soon.length}</p><p className="mt-1 text-xs text-muted-foreground">{preparing ? `${preparing} actively being prepared` : "Nothing currently in preparation"}</p></div>
      <div className="soft-card p-4"><div className="flex items-center justify-between"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Document readiness</p><CheckCircle2 className="h-4 w-4 text-primary" /></div><p className="editorial-title mt-3 text-3xl">{readiness.total ? `${readiness.ready}/${readiness.total}` : "Ready"}</p><p className="mt-1 text-xs text-muted-foreground">Required items present in your vault</p></div>
    </section>

    <section className="mb-6 grid gap-5 xl:grid-cols-[1.45fr_0.85fr]">
      <div className="soft-card overflow-hidden p-5"><div className="flex items-center justify-between"><div><p className="text-xs font-bold uppercase tracking-wider text-primary">Deadline horizon</p><h2 className="editorial-title mt-1 text-2xl">Your next four weeks</h2></div><CalendarDays className="h-5 w-5 text-primary" /></div><div className="mt-5 grid grid-cols-7 gap-1 text-center text-[0.62rem] font-bold uppercase tracking-wider text-muted-foreground">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => <div key={day} className="pb-1">{day}</div>)}</div><div className="grid grid-cols-7 gap-1">{calendar.map(day => { const entries = deadlinesByDay.get(dateKey(day)) ?? []; const isToday = dateKey(day) === dateKey(now); return <div key={day.toISOString()} className={`min-h-16 rounded-xl border p-1.5 text-left ${isToday ? "border-primary/30 bg-primary/5" : "border-border/60 bg-background/45"}`}><p className={`text-[0.65rem] font-bold ${isToday ? "text-primary" : "text-muted-foreground"}`}>{day.getDate()}</p>{entries.slice(0, 2).map(({ opportunity }) => <p className="mt-1 truncate rounded bg-amber-100 px-1 py-0.5 text-[0.56rem] font-bold text-amber-900" key={opportunity.id} title={opportunity.title}>{opportunity.title}</p>)}</div>; })}</div><p className="mt-3 text-xs text-muted-foreground">Deadline cards highlight the active applications that need attention in the coming month.</p></div>
      <aside className="soft-card p-5"><p className="text-xs font-bold uppercase tracking-wider text-primary">Reusable application rhythm</p><h2 className="editorial-title mt-1 text-2xl">Prepare once. Move faster.</h2><div className="mt-5 space-y-4">{[{ title: "Keep your vault current", detail: "Refresh your CV, transcript, certificates, and story bank before shortlisting.", done: Boolean(documents.data?.length) }, { title: "Record the requirements", detail: "Track each requested document immediately after adding an opportunity.", done: readiness.total > 0 }, { title: "Plan the next contact", detail: "Set a polite follow-up once you submit or receive an acknowledgement.", done: rows.some(({ application }) => application.stage === "applied" || application.stage === "under_review") }].map(step => <div className="flex gap-3" key={step.title}>{step.done ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" /> : <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}<div><p className="text-sm font-bold">{step.title}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">{step.detail}</p></div></div>)}</div><div className="mt-5 rounded-xl border border-border/70 bg-secondary/35 p-3"><p className="flex items-center gap-1.5 text-xs font-bold"><ListChecks className="h-3.5 w-3.5 text-primary" />Checklist templates</p><p className="mt-1 text-[0.68rem] leading-5 text-muted-foreground">Apply an academic, job, or event checklist directly to any card below. Existing requirements are preserved.</p></div></aside>
    </section>

    {!rows.length ? <EmptyState title="Your application board is clear." description="When an opportunity looks promising, add it from the discovery feed. Its deadline and document requirements will travel with it." actionLabel="Discover opportunities" to="/opportunities" /> : <div className="flex gap-4 overflow-x-auto pb-4">{columns.map(column => { const cards = rows.filter(({ application }) => column.key === "won_rejected" ? finalStages.includes(application.stage) : application.stage === column.key); return <section className="w-72 shrink-0" key={column.key}><div className="mb-3 flex items-center justify-between px-1"><h2 className="text-sm font-bold">{column.label}</h2><span className="grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1.5 text-[0.65rem] font-bold text-muted-foreground">{cards.length}</span></div><div className="min-h-52 space-y-3 rounded-2xl bg-secondary/45 p-2.5">{cards.map(({ application, opportunity, match }) => { const requirements = asStringArray(application.requiredDocuments); return <article className="rounded-xl border border-border/80 bg-card p-4 shadow-[0_8px_20px_-18px_rgba(70,35,53,.45)]" key={application.id}><div className="flex items-start justify-between gap-2"><KindBadge type={opportunity.type} />{match?.overall && <span className="text-xs font-bold text-primary">{match.overall}</span>}</div><h3 className="editorial-title mt-3 text-lg leading-6"><button className="text-left hover:text-primary hover:underline" onClick={() => setLocation(`/applications/${application.id}`)}>{opportunity.title}</button></h3>{application.replyStatus && application.replyStatus !== "none" && <span className="mt-2 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-[0.62rem] font-bold text-primary">{replyBadges[application.replyStatus] ?? "Reply"}</span>}<p className="mt-1 text-xs text-muted-foreground">{opportunity.organization || "Independent opportunity"}</p><div className="mt-4 flex items-center justify-between text-[0.68rem] text-muted-foreground"><span>Due {formatDate(application.deadlineAt)}</span><StickyNote className="h-3.5 w-3.5" /></div><div className="mt-4 border-t border-border/60 pt-3"><p className="mb-2 text-[0.61rem] font-bold uppercase tracking-wider text-muted-foreground">Apply checklist template</p><select aria-label={`Apply a checklist template to ${opportunity.title}`} defaultValue="" onChange={event => { applyChecklistTemplate(opportunity.id, requirements, event.target.value); event.currentTarget.value = ""; }} className="h-8 w-full rounded-lg border border-border bg-background px-2 text-[0.68rem] font-semibold outline-none focus:ring-2 focus:ring-ring"><option value="" disabled>Choose a template…</option>{checklistTemplates.map(template => <option key={template.value} value={template.value}>{template.label}</option>)}</select></div>{requirements.length > 0 && <div className="mt-4 border-t border-border/60 pt-3"><p className="mb-2 text-[0.61rem] font-bold uppercase tracking-wider text-muted-foreground">Document checklist</p><div className="space-y-1.5">{requirements.map(requirement => { const ready = isRequirementReady(requirement, documents.data ?? []); return <div key={requirement} className={`flex items-center gap-1.5 text-[0.68rem] ${ready ? "text-emerald-700" : "text-muted-foreground"}`}>{ready ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}<span>{requirement}</span></div>; })}</div></div>}<div className="mt-4 border-t border-border/60 pt-3"><p className="mb-2 text-[0.61rem] font-bold uppercase tracking-wider text-muted-foreground">Follow-up template</p><div className="flex flex-wrap gap-1.5">{followUps.map(template => <Button key={template.label} size="sm" variant="outline" className="h-7 px-2 text-[0.62rem]" disabled={createReminder.isPending} onClick={() => addFollowUp(application.id, `${template.label}: ${opportunity.title}`, template.days)}><MessageCircle className="mr-1 h-3 w-3" />{template.days}d</Button>)}</div></div><select aria-label={`Update ${opportunity.title} stage`} value={application.stage} onChange={event => update.mutate({ opportunityId: opportunity.id, stage: event.target.value as typeof application.stage })} className="mt-4 h-8 w-full rounded-lg border border-border bg-background px-2 text-[0.68rem] font-semibold outline-none focus:ring-2 focus:ring-ring">{APPLICATION_STAGES.map(stage => <option key={stage} value={stage}>{STAGE_LABELS[stage]}</option>)}</select><Button size="sm" variant="ghost" className="mt-2 h-7 w-full text-[0.68rem] text-primary" onClick={() => setLocation(`/applications/${application.id}`)}>Questions, replies and follow-ups <ChevronRight className="ml-1 h-3 w-3" /></Button></article>; })}{!cards.length && <div className="grid min-h-36 place-items-center px-5 text-center text-xs leading-5 text-muted-foreground">Nothing here yet.</div>}</div></section>; })}</div>}
    <Button variant="ghost" className="mt-2 text-muted-foreground" onClick={() => setLocation("/today")}>See what to do today <ChevronRight className="ml-1 h-4 w-4" /></Button>
  </div>;
}
