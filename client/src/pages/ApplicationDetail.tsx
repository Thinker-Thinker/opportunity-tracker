import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { KindBadge, formatDate } from "@/components/WorkspacePrimitives";
import { trpc } from "@/lib/trpc";
import { countWords } from "@shared/assistant";
import { APPLICATION_STAGES, STAGE_LABELS, type ApplicationStageValue } from "@shared/kinds";
import { ArrowLeft, BookmarkPlus, CheckCircle2, Circle, ClipboardCopy, ExternalLink, FileUp, Inbox, ListPlus, Mail, Plus, Send, Sparkles, Trash2, Wand2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useParams } from "wouter";
import { toast } from "sonner";

const selectClass = "mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const REPLY_LABELS: Record<string, string> = { none: "No reply yet", acknowledged: "Received", request: "They asked for something", interview: "Interview invite", offer: "Offer or acceptance", rejected: "Not successful", other: "Reply" };
const COMMON_DOCUMENTS = ["CV", "Transcript", "Certificate", "Reference letter", "Personal statement", "Research proposal", "Cover letter", "Writing sample", "ID document"];

function toBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result.split(",")[1] ?? "") : reject(new Error("Unable to read file")));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
function dateInput(value: Date | string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function fromDateInput(value: string, endOfDay = false) {
  return value ? new Date(`${value}T${endOfDay ? "23:59:00" : "12:00:00"}`) : null;
}
function splitEmail(content: string) {
  const lines = content.split("\n");
  const subjectLine = lines.findIndex(line => /^subject:/i.test(line.trim()));
  if (subjectLine === -1) return { subject: "", body: content.trim() };
  return { subject: lines[subjectLine].replace(/^subject:\s*/i, "").trim(), body: lines.slice(subjectLine + 1).join("\n").trim() };
}
async function copy(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(message);
  } catch {
    toast.error("Couldn't copy. Select the text and copy it yourself.");
  }
}

type Question = { id: number; question: string; answer: string | null; answerSource: string; wordLimit: number | null };

function QuestionCard({ item, index, onChanged }: { item: Question; index: number; onChanged: () => void }) {
  const [answer, setAnswer] = useState(item.answer ?? "");
  useEffect(() => setAnswer(item.answer ?? ""), [item.answer]);
  const save = trpc.applications.updateQuestion.useMutation({ onSuccess: onChanged, onError: error => toast.error(error.message) });
  const remove = trpc.applications.deleteQuestion.useMutation({ onSuccess: onChanged });
  const toBank = trpc.applications.saveQuestionToBank.useMutation({ onSuccess: () => toast.success("Saved to your answer bank."), onError: error => toast.error(error.message) });
  const words = countWords(answer);
  const over = item.wordLimit ? words > item.wordLimit : false;
  const dirty = answer !== (item.answer ?? "");
  return (
    <article className="rounded-xl border border-border/80 bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-bold leading-5"><span className="mr-1.5 text-muted-foreground">{index + 1}.</span>{item.question}</p>
        <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label="Remove question" onClick={() => remove.mutate({ id: item.id })}><Trash2 className="h-3.5 w-3.5" /></Button>
      </div>
      <Textarea className="mt-3 min-h-32 text-sm" value={answer} placeholder="Your answer" onChange={event => setAnswer(event.target.value)} onBlur={() => dirty && save.mutate({ id: item.id, answer })} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[0.68rem]">
        <span className={over ? "font-bold text-destructive" : "text-muted-foreground"}>
          {words}{item.wordLimit ? ` of ${item.wordLimit}` : ""} words
          {item.answerSource === "bank" && " · from your answer bank"}
          {item.answerSource === "ai" && " · AI draft, check the facts"}
          {dirty && " · not saved yet"}
        </span>
        <div className="flex gap-1.5">
          {dirty && <Button size="sm" variant="outline" className="h-7 text-[0.68rem]" onClick={() => save.mutate({ id: item.id, answer })}>Save</Button>}
          <Button size="sm" variant="ghost" className="h-7 text-[0.68rem]" disabled={!answer.trim() || toBank.isPending} onClick={async () => { if (dirty) await save.mutateAsync({ id: item.id, answer }); toBank.mutate({ id: item.id }); }}><BookmarkPlus className="mr-1 h-3 w-3" />Save to bank</Button>
        </div>
      </div>
    </article>
  );
}

export default function ApplicationDetail() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const detail = trpc.applications.detail.useQuery({ id }, { enabled: Number.isInteger(id) && id > 0, retry: false });
  const today = trpc.assistant.today.useQuery();
  const refresh = () => {
    utils.applications.detail.invalidate({ id });
    utils.assistant.today.invalidate();
    utils.applications.list.invalidate();
  };

  const [form, setForm] = useState({ stage: "preparing" as ApplicationStageValue, deadline: "", applied: "", portalUrl: "", contactEmail: "", notes: "" });
  const [docs, setDocs] = useState<string[]>([]);
  const [newDoc, setNewDoc] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [followUp, setFollowUp] = useState<{ content: string; to: string | null } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const data = detail.data;
  useEffect(() => {
    if (!data) return;
    const { application } = data;
    setForm({ stage: application.stage as ApplicationStageValue, deadline: dateInput(application.deadlineAt), applied: dateInput(application.appliedAt), portalUrl: application.portalUrl ?? data.opportunity.url ?? "", contactEmail: application.contactEmail ?? "", notes: application.notes ?? "" });
    setDocs(application.requiredDocuments);
  }, [data?.application.id, data?.application.updatedAt]);

  const updateDetails = trpc.applications.updateDetails.useMutation({ onSuccess: () => { refresh(); toast.success("Saved."); }, onError: error => toast.error(error.message) });
  const addQuestions = trpc.applications.addQuestions.useMutation({ onSuccess: result => { refresh(); setQuestionText(""); toast.success(result.added ? `Added ${result.added} question${result.added === 1 ? "" : "s"}.` : "Those questions are already on the list."); }, onError: error => toast.error(error.message) });
  const fromFile = trpc.applications.questionsFromFile.useMutation({ onError: error => toast.error(error.message) });
  const autofill = trpc.applications.autofill.useMutation({
    onSuccess: result => {
      refresh();
      const filled = result.fromBank + result.fromAi;
      toast.success(filled ? `Filled ${filled} answer${filled === 1 ? "" : "s"}${result.fromAi ? `, ${result.fromAi} drafted by AI` : ""}.${result.left ? ` ${result.left} still need you.` : ""}` : result.left ? `${result.left} question${result.left === 1 ? "" : "s"} had no close match in your answer bank${result.aiAvailable ? "" : ", and AI drafting isn't switched on"}.` : "Every question already has an answer.");
    },
    onError: error => toast.error(error.message),
  });
  const draftFollowUp = trpc.applications.draftFollowUp.useMutation({ onSuccess: result => setFollowUp(result), onError: error => toast.error(error.message) });
  const followUpSent = trpc.applications.followUpSent.useMutation({ onSuccess: () => { refresh(); setFollowUp(null); toast.success("Noted. I'll time the next nudge from today."); } });

  const nextSteps = useMemo(() => (today.data?.actions ?? []).filter(action => action.applicationId === id), [today.data, id]);

  if (detail.isLoading) return <div className="container py-16 text-sm text-muted-foreground">Loading the application…</div>;
  if (!data) {
    return (
      <div className="container py-16 text-center">
        <p className="text-sm font-semibold">This application wasn't found.</p>
        <Button className="mt-4" variant="outline" onClick={() => setLocation("/applications")}><ArrowLeft className="mr-2 h-4 w-4" />Back to applications</Button>
      </div>
    );
  }

  const { application, opportunity, questions, replies, requirements } = data;
  const saveDetails = (extra: Partial<Parameters<typeof updateDetails.mutate>[0]> = {}) =>
    updateDetails.mutate({
      id,
      stage: form.stage,
      deadlineAt: fromDateInput(form.deadline, true),
      appliedAt: fromDateInput(form.applied),
      portalUrl: form.portalUrl || null,
      contactEmail: form.contactEmail || null,
      notes: form.notes || null,
      requiredDocuments: docs,
      ...extra,
    });
  const saveDocs = (next: string[]) => {
    setDocs(next);
    updateDetails.mutate({ id, requiredDocuments: next });
  };
  const handleQuestionFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5_000_000) return toast.error("Files must be 5 MB or smaller.");
    try {
      const result = await fromFile.mutateAsync({ filename: file.name, mimeType: file.type || "application/octet-stream", base64: await toBase64(file) });
      if (!result.questions.length) toast.error("No questions found in that file. Paste them instead, one per line.");
      else addQuestions.mutate({ id, questions: result.questions.slice(0, 60) });
    } catch {
      /* the mutation already showed the error */
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  const link = application.portalUrl || opportunity.url;
  const unanswered = questions.filter(question => !question.answer?.trim()).length;
  const missing = requirements.filter(item => !item.ready).length;
  const packet = [
    `${opportunity.title}${opportunity.organization ? ` (${opportunity.organization})` : ""}`,
    link ? `Link: ${link}` : null,
    application.deadlineAt ? `Deadline: ${formatDate(application.deadlineAt)}` : null,
    "",
    ...questions.flatMap((question, index) => [`${index + 1}. ${question.question}`, question.answer?.trim() || "[not answered yet]", ""]),
    requirements.length ? `Documents: ${requirements.map(item => `${item.requirement}${item.ready ? "" : " (missing)"}`).join(", ")}` : null,
  ]
    .filter(line => line !== null)
    .join("\n")
    .trim();
  const email = followUp ? splitEmail(followUp.content) : null;
  const composeUrl = email ? `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(followUp?.to ?? "")}&su=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}` : "";

  return (
    <div className="container max-w-6xl">
      <Button variant="ghost" className="mb-4 -ml-3 text-muted-foreground" onClick={() => setLocation("/applications")}><ArrowLeft className="mr-2 h-4 w-4" />Applications</Button>
      <header className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="max-w-3xl">
          <KindBadge type={opportunity.type} />
          <h1 className="editorial-title mt-3 text-3xl sm:text-4xl">{opportunity.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {opportunity.organization || "No organisation recorded"} · {STAGE_LABELS[application.stage as ApplicationStageValue] ?? application.stage} · {application.deadlineAt ? `due ${formatDate(application.deadlineAt)}` : "no deadline"}
            {application.replyStatus !== "none" && ` · ${REPLY_LABELS[application.replyStatus] ?? "Reply"}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {link && <Button variant="outline" asChild><a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-2 h-4 w-4" />Open application</a></Button>}
          <Button variant="outline" onClick={() => copy(packet, "Copied the whole application. Paste it into the form.")}><ClipboardCopy className="mr-2 h-4 w-4" />Copy everything</Button>
        </div>
      </header>

      <section className="mb-6 soft-card border-primary/20 bg-primary/5 p-5">
        <p className="flex items-center gap-2 text-sm font-bold"><Sparkles className="h-4 w-4 text-primary" />Where this stands</p>
        <ul className="mt-3 space-y-2">
          {nextSteps.map(step => (
            <li key={step.kind} className="text-sm leading-6"><span className="font-semibold">{step.title}.</span> <span className="text-muted-foreground">{step.detail}</span></li>
          ))}
          {!nextSteps.length && <li className="text-sm text-muted-foreground">{["won", "rejected"].includes(application.stage) ? "This one is closed." : "Nothing needs you on this one right now."}</li>}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">{questions.length} question{questions.length === 1 ? "" : "s"}, {unanswered} unanswered · {requirements.length} document{requirements.length === 1 ? "" : "s"} asked for, {missing} missing</p>
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.35fr_0.9fr]">
        <div className="space-y-6">
          <section className="soft-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold">Questions they ask</h2>
              <Button size="sm" disabled={!questions.length || autofill.isPending} onClick={() => autofill.mutate({ id, useAi: true })}><Wand2 className="mr-2 h-4 w-4" />{autofill.isPending ? "Filling…" : "Auto-fill answers"}</Button>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">Auto-fill uses your answer bank first, then AI where it's switched on. It never overwrites an answer you've written.</p>
            <div className="mt-4 space-y-3">
              {questions.map((question, index) => <QuestionCard key={question.id} item={question} index={index} onChanged={refresh} />)}
              {!questions.length && <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">No questions yet. Paste the form's questions below or upload the page as a file.</p>}
            </div>
            <div className="mt-5 border-t border-border/60 pt-4">
              <Label htmlFor="questions-text">Add questions</Label>
              <Textarea id="questions-text" className="mt-1.5 min-h-24" value={questionText} onChange={event => setQuestionText(event.target.value)} placeholder={"Paste the questions, one per line. Word limits like (max 300 words) are picked up.\n1. Why are you interested in this programme?\n2. Describe your research experience."} />
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={!questionText.trim() || addQuestions.isPending} onClick={() => addQuestions.mutate({ id, text: questionText })}><ListPlus className="mr-2 h-4 w-4" />Add these</Button>
                <input ref={fileInput} type="file" className="hidden" accept=".pdf,.doc,.docx,.txt,.md,text/plain,application/pdf" onChange={event => handleQuestionFile(event.target.files?.[0])} />
                <Button size="sm" variant="ghost" disabled={fromFile.isPending} onClick={() => fileInput.current?.click()}><FileUp className="mr-2 h-4 w-4" />{fromFile.isPending ? "Reading…" : "Upload a file"}</Button>
              </div>
            </div>
          </section>

          <section className="soft-card p-5">
            <h2 className="flex items-center gap-2 text-base font-bold"><Inbox className="h-4 w-4 text-primary" />Replies and follow-ups</h2>
            <div className="mt-3 space-y-2">
              {replies.map(reply => (
                <div key={reply.id} className="rounded-xl border border-border/70 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[0.65rem] font-bold text-primary">{REPLY_LABELS[reply.classification] ?? "Reply"}</span>
                    <span className="text-[0.65rem] text-muted-foreground">{formatDate(reply.receivedAt)}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold">{reply.subject}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{reply.fromAddress} · {reply.snippet}</p>
                </div>
              ))}
              {!replies.length && <p className="text-xs leading-5 text-muted-foreground">No replies matched yet. Link Gmail on the Today page and replies from this organisation show up here by themselves.</p>}
            </div>
            {application.replyStatus === "request" && (
              <Button size="sm" variant="outline" className="mt-3" onClick={() => updateDetails.mutate({ id, replyStatus: "acknowledged" })}><CheckCircle2 className="mr-2 h-4 w-4" />I've dealt with their request</Button>
            )}
            <div className="mt-5 border-t border-border/60 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">Follow-up email</p>
                <p className="text-[0.68rem] text-muted-foreground">{application.followUpCount ? `${application.followUpCount} sent, last on ${formatDate(application.lastFollowUpAt)}` : "None sent yet"}</p>
              </div>
              {!followUp ? (
                <Button size="sm" variant="outline" className="mt-3" disabled={draftFollowUp.isPending} onClick={() => draftFollowUp.mutate({ id })}><Mail className="mr-2 h-4 w-4" />{draftFollowUp.isPending ? "Writing…" : "Draft a follow-up"}</Button>
              ) : (
                <div className="mt-3">
                  <Textarea className="min-h-48 text-sm" value={followUp.content} onChange={event => setFollowUp({ ...followUp, content: event.target.value })} />
                  {!followUp.to && <p className="mt-1 text-[0.68rem] text-amber-700">Add their contact email in the details to fill in the To line.</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" asChild><a href={composeUrl} target="_blank" rel="noopener noreferrer"><Send className="mr-2 h-4 w-4" />Open in Gmail</a></Button>
                    <Button size="sm" variant="outline" onClick={() => copy(followUp.content, "Copied the email.")}><ClipboardCopy className="mr-2 h-4 w-4" />Copy</Button>
                    <Button size="sm" variant="outline" disabled={followUpSent.isPending} onClick={() => followUpSent.mutate({ id })}><CheckCircle2 className="mr-2 h-4 w-4" />I sent it</Button>
                    <Button size="sm" variant="ghost" onClick={() => setFollowUp(null)}>Discard</Button>
                  </div>
                  <p className="mt-2 text-[0.68rem] text-muted-foreground">Nothing is sent for you. Gmail opens with the email filled in, and you press Send there.</p>
                </div>
              )}
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="soft-card p-5">
            <h2 className="text-base font-bold">Documents they ask for</h2>
            <div className="mt-3 space-y-2">
              {requirements.map(item => (
                <div key={item.requirement} className="flex items-center justify-between gap-2 text-sm">
                  <span className={`flex items-center gap-2 ${item.ready ? "text-emerald-700" : ""}`}>{item.ready ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4 text-muted-foreground" />}{item.requirement}</span>
                  <span className="flex items-center gap-1">
                    {item.document?.fileUrl ? <a className="text-[0.68rem] font-semibold text-primary" href={item.document.fileUrl} target="_blank" rel="noopener noreferrer">{item.document.filename}</a> : !item.ready && <button className="text-[0.68rem] font-semibold text-primary" onClick={() => setLocation("/documents")}>Upload</button>}
                    <button aria-label={`Remove ${item.requirement}`} className="text-muted-foreground hover:text-foreground" onClick={() => saveDocs(docs.filter(doc => doc !== item.requirement))}><X className="h-3.5 w-3.5" /></button>
                  </span>
                </div>
              ))}
              {!requirements.length && <p className="text-xs text-muted-foreground">No documents listed yet.</p>}
            </div>
            <form className="mt-3 flex gap-2" onSubmit={event => { event.preventDefault(); const value = newDoc.trim(); if (value && !docs.includes(value)) saveDocs([...docs, value]); setNewDoc(""); }}>
              <Input value={newDoc} onChange={event => setNewDoc(event.target.value)} placeholder="Add a document" list="common-documents" />
              <datalist id="common-documents">{COMMON_DOCUMENTS.map(doc => <option key={doc} value={doc} />)}</datalist>
              <Button type="submit" size="icon" variant="outline" aria-label="Add document"><Plus className="h-4 w-4" /></Button>
            </form>
          </section>

          <section className="soft-card p-5">
            <h2 className="text-base font-bold">Details</h2>
            <div className="mt-3 space-y-3">
              <div>
                <Label htmlFor="detail-stage">Stage</Label>
                <select id="detail-stage" className={selectClass} value={form.stage} onChange={event => setForm(previous => ({ ...previous, stage: event.target.value as ApplicationStageValue }))}>
                  {APPLICATION_STAGES.map(stage => <option key={stage} value={stage}>{STAGE_LABELS[stage]}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label htmlFor="detail-deadline">Deadline</Label><Input id="detail-deadline" type="date" className="mt-1.5" value={form.deadline} onChange={event => setForm(previous => ({ ...previous, deadline: event.target.value }))} /></div>
                <div><Label htmlFor="detail-applied">Applied on</Label><Input id="detail-applied" type="date" className="mt-1.5" value={form.applied} onChange={event => setForm(previous => ({ ...previous, applied: event.target.value }))} /></div>
              </div>
              <div><Label htmlFor="detail-link">Application link</Label><Input id="detail-link" className="mt-1.5" value={form.portalUrl} onChange={event => setForm(previous => ({ ...previous, portalUrl: event.target.value }))} placeholder="https://" /></div>
              <div><Label htmlFor="detail-email">Their contact email</Label><Input id="detail-email" type="email" className="mt-1.5" value={form.contactEmail} onChange={event => setForm(previous => ({ ...previous, contactEmail: event.target.value }))} placeholder="admissions@university.edu" /><p className="mt-1 text-[0.65rem] text-muted-foreground">Helps match their replies in Gmail and fills follow-ups.</p></div>
              <div><Label htmlFor="detail-notes">Notes</Label><Textarea id="detail-notes" className="mt-1.5 min-h-24" value={form.notes} onChange={event => setForm(previous => ({ ...previous, notes: event.target.value }))} /></div>
              <Button className="w-full" disabled={updateDetails.isPending} onClick={() => saveDetails()}>Save details</Button>
              {["new", "shortlisted", "preparing"].includes(application.stage) && (
                <Button className="w-full" variant="outline" disabled={updateDetails.isPending} onClick={() => saveDetails({ stage: "applied", appliedAt: form.applied ? fromDateInput(form.applied) : new Date() })}><Send className="mr-2 h-4 w-4" />I've submitted it</Button>
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
