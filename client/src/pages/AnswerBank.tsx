import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { PageHeading } from "@/components/WorkspacePrimitives";
import { trpc } from "@/lib/trpc";
import { countWords } from "@shared/assistant";
import { BookOpenText, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { FormEvent, useState } from "react";
import { toast } from "sonner";

type Editing = { id?: number; question: string; answer: string; tags: string };
const empty: Editing = { question: "", answer: "", tags: "" };

export default function AnswerBank() {
  const utils = trpc.useUtils();
  const bank = trpc.answers.list.useQuery();
  const [editing, setEditing] = useState<Editing>(empty);
  const [filter, setFilter] = useState("");
  const save = trpc.answers.save.useMutation({ onSuccess: () => { utils.answers.list.invalidate(); setEditing(empty); toast.success("Answer saved."); }, onError: error => toast.error(error.message) });
  const remove = trpc.answers.delete.useMutation({ onSuccess: () => utils.answers.list.invalidate() });
  const starters = trpc.answers.addStarters.useMutation({ onSuccess: result => { utils.answers.list.invalidate(); toast.success(result.added ? `Added ${result.added} common questions. Fill in your answers.` : "You already have the common questions."); } });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({ id: editing.id, question: editing.question, answer: editing.answer, tags: editing.tags.split(",").map(tag => tag.trim()).filter(Boolean) });
  };
  const rows = (bank.data ?? []).filter(entry => !filter || `${entry.question} ${entry.answer} ${(entry.tags ?? []).join(" ")}`.toLowerCase().includes(filter.toLowerCase()));
  const filled = (bank.data ?? []).filter(entry => entry.answer.trim()).length;

  return (
    <div className="container">
      <PageHeading
        eyebrow="Answer bank"
        title="Write it once. Reuse it everywhere."
        description="Save your answers to the questions applications keep asking. Auto-fill reuses the closest one for each new application and, when AI is on, tailors it."
        action={<Button variant="outline" disabled={starters.isPending} onClick={() => starters.mutate()}><Sparkles className="mr-2 h-4 w-4" />Add common questions</Button>}
      />
      <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <form onSubmit={submit} className="soft-card h-fit p-6">
          <p className="eyebrow">{editing.id ? "Edit answer" : "New answer"}</p>
          <div className="mt-4 space-y-4">
            <div><Label htmlFor="bank-question">Question</Label><Input id="bank-question" className="mt-1.5" value={editing.question} onChange={event => setEditing(previous => ({ ...previous, question: event.target.value }))} placeholder="Why do you want to do a PhD?" required minLength={3} /></div>
            <div>
              <Label htmlFor="bank-answer">Your answer</Label>
              <Textarea id="bank-answer" className="mt-1.5 min-h-48" value={editing.answer} onChange={event => setEditing(previous => ({ ...previous, answer: event.target.value }))} placeholder="Write it in your own words. Keep facts you can stand behind." />
              <p className="mt-1 text-right text-[0.68rem] text-muted-foreground">{countWords(editing.answer)} words</p>
            </div>
            <div><Label htmlFor="bank-tags">Tags</Label><Input id="bank-tags" className="mt-1.5" value={editing.tags} onChange={event => setEditing(previous => ({ ...previous, tags: event.target.value }))} placeholder="motivation, research" /></div>
          </div>
          <div className="mt-5 flex gap-2">
            <Button type="submit" disabled={save.isPending}><Plus className="mr-2 h-4 w-4" />{editing.id ? "Save changes" : "Save answer"}</Button>
            {editing.id && <Button type="button" variant="ghost" onClick={() => setEditing(empty)}>Cancel</Button>}
          </div>
        </form>
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{filled} of {bank.data?.length ?? 0} answered</p>
            <Input className="max-w-60" placeholder="Search answers" value={filter} onChange={event => setFilter(event.target.value)} />
          </div>
          <div className="space-y-3">
            {rows.map(entry => (
              <article key={entry.id} className="soft-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-sm font-bold leading-5">{entry.question}</h3>
                  <div className="flex shrink-0 gap-1">
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Edit" onClick={() => setEditing({ id: entry.id, question: entry.question, answer: entry.answer, tags: (entry.tags ?? []).join(", ") })}><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Delete" onClick={() => remove.mutate({ id: entry.id })}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
                {entry.answer.trim() ? <p className="mt-2 line-clamp-4 whitespace-pre-line text-xs leading-5 text-muted-foreground">{entry.answer}</p> : <p className="mt-2 text-xs font-semibold text-amber-700">No answer yet</p>}
                <p className="mt-2 text-[0.65rem] text-muted-foreground">{countWords(entry.answer)} words · used {entry.timesUsed} time{entry.timesUsed === 1 ? "" : "s"}{entry.tags?.length ? ` · ${entry.tags.join(", ")}` : ""}</p>
              </article>
            ))}
            {!rows.length && (
              <div className="soft-card grid place-items-center p-10 text-center">
                <BookOpenText className="h-6 w-6 text-primary" />
                <p className="mt-3 text-sm font-semibold">{bank.data?.length ? "No answers match that search." : "Your answer bank is empty."}</p>
                <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">Start with the common questions, or save answers straight from any application's question list.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
