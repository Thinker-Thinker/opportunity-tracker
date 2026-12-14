import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import { APPLICATION_STAGES, KIND_LABELS, OPPORTUNITY_KINDS, STAGE_LABELS, type ApplicationStageValue, type OpportunityKind } from "@shared/kinds";
import { Plus } from "lucide-react";
import { FormEvent, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

const selectClass = "mt-1.5 h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** Adds an application that didn't come from the discovery feed: a PhD, a job, a paper submission, an interview. */
export function AddApplicationDialog({ triggerLabel = "Add application", variant = "default" }: { triggerLabel?: string; variant?: "default" | "outline" }) {
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();
  const utils = trpc.useUtils();
  const [form, setForm] = useState({ title: "", organization: "", type: "job" as OpportunityKind, url: "", contactEmail: "", deadline: "", stage: "preparing" as ApplicationStageValue, notes: "" });
  const create = trpc.applications.create.useMutation({
    onSuccess: application => {
      utils.applications.list.invalidate();
      utils.assistant.today.invalidate();
      toast.success("Application added.");
      setOpen(false);
      setLocation(`/applications/${application.id}`);
    },
    onError: error => toast.error(error.message),
  });
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm(previous => ({ ...previous, [key]: event.target.value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({
      title: form.title,
      organization: form.organization || null,
      type: form.type,
      url: form.url || null,
      contactEmail: form.contactEmail || null,
      deadline: form.deadline ? new Date(`${form.deadline}T23:59:00`) : null,
      stage: form.stage,
      notes: form.notes || null,
    });
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={variant}><Plus className="mr-2 h-4 w-4" />{triggerLabel}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Add an application</DialogTitle>
            <DialogDescription>For anything you're applying to: a PhD, a job, a paper submission, an interview. You can add its questions and documents next.</DialogDescription>
          </DialogHeader>
          <div className="mt-4 space-y-3">
            <div><Label htmlFor="add-title">What are you applying for?</Label><Input id="add-title" className="mt-1.5" value={form.title} onChange={set("title")} placeholder="PhD in Power Systems" required minLength={2} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="add-org">Organisation</Label><Input id="add-org" className="mt-1.5" value={form.organization} onChange={set("organization")} placeholder="University of Bristol" /></div>
              <div><Label htmlFor="add-type">Kind</Label><select id="add-type" className={selectClass} value={form.type} onChange={set("type")}>{OPPORTUNITY_KINDS.map(kind => <option key={kind} value={kind}>{KIND_LABELS[kind]}</option>)}</select></div>
            </div>
            <div><Label htmlFor="add-url">Application link</Label><Input id="add-url" className="mt-1.5" type="url" value={form.url} onChange={set("url")} placeholder="https://…" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label htmlFor="add-email">Contact email</Label><Input id="add-email" className="mt-1.5" type="email" value={form.contactEmail} onChange={set("contactEmail")} placeholder="admissions@…" /></div>
              <div><Label htmlFor="add-deadline">Deadline</Label><Input id="add-deadline" className="mt-1.5" type="date" value={form.deadline} onChange={set("deadline")} /></div>
            </div>
            <div><Label htmlFor="add-stage">Where is it now?</Label><select id="add-stage" className={selectClass} value={form.stage} onChange={set("stage")}>{APPLICATION_STAGES.map(stage => <option key={stage} value={stage}>{STAGE_LABELS[stage]}</option>)}</select></div>
            <div><Label htmlFor="add-notes">Notes</Label><Textarea id="add-notes" className="mt-1.5" rows={3} value={form.notes} onChange={set("notes")} placeholder="Anything worth remembering" /></div>
            <p className="text-xs leading-5 text-muted-foreground">The contact email helps the app spot their replies once you link Gmail on the Today page.</p>
          </div>
          <DialogFooter className="mt-5"><Button type="submit" disabled={create.isPending}>{create.isPending ? "Adding…" : "Add application"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
