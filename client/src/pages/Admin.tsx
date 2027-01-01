import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, PageHeading, formatDate } from "@/components/WorkspacePrimitives";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Check, Mail, Trash2, UserPlus, X } from "lucide-react";
import { FormEvent, useState } from "react";
import { toast } from "sonner";

export default function Admin() {
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const access = trpc.access.list.useQuery(undefined, { enabled: user?.role === "admin" });
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const refresh = () => utils.access.list.invalidate();
  const invite = trpc.access.invite.useMutation({
    onSuccess: result => { toast.success(`${result.email} can now sign in.`); setEmail(""); setNote(""); refresh(); },
    onError: error => toast.error(error.message),
  });
  const removeInvite = trpc.access.removeInvite.useMutation({ onSuccess: refresh, onError: error => toast.error(error.message) });
  const decide = trpc.access.decide.useMutation({ onSuccess: refresh, onError: error => toast.error(error.message) });
  const reviewSource = trpc.access.reviewSource.useMutation({ onSuccess: refresh, onError: error => toast.error(error.message) });

  if (user?.role !== "admin") {
    return <div className="container"><EmptyState title="Admins only" description="This page manages who can join the site." /></div>;
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    invite.mutate({ email: email.trim(), note: note.trim() || undefined });
  };
  const data = access.data;
  const pending = data?.requests.filter(request => request.status === "pending") ?? [];

  return (
    <div className="container">
      <PageHeading
        eyebrow="Members"
        title="Who can join"
        description={data?.mode === "open"
          ? "Sign-ups are open: anyone with a verified Google account can join. Invites still help you track who you asked."
          : "Sign-ups are invite-only. Invite people by email, or approve requests from people who tried to sign in. To open sign-ups, set REGISTRATION_MODE=open."}
      />
      <div className="grid gap-6 xl:grid-cols-[0.9fr_1.1fr]">
        <form onSubmit={submit} className="soft-card p-6">
          <p className="eyebrow">Invite</p>
          <h2 className="editorial-title mt-1 text-2xl">Add a friend</h2>
          <div className="mt-5 space-y-4">
            <div>
              <Label htmlFor="invite-email">Their Google email</Label>
              <Input id="invite-email" type="email" required value={email} onChange={event => setEmail(event.target.value)} placeholder="name@gmail.com" className="mt-1.5" />
            </div>
            <div>
              <Label htmlFor="invite-note">Note <span className="text-muted-foreground">(optional)</span></Label>
              <Input id="invite-note" value={note} maxLength={200} onChange={event => setNote(event.target.value)} placeholder="Course mate" className="mt-1.5" />
            </div>
            <Button type="submit" disabled={invite.isPending}><UserPlus className="mr-2 h-4 w-4" />{invite.isPending ? "Adding…" : "Allow sign-in"}</Button>
            <p className="text-xs text-muted-foreground">This doesn't send an email. Tell them the site address yourself.</p>
          </div>
        </form>

        <section className="soft-card p-6">
          <p className="eyebrow">Waiting</p>
          <h2 className="editorial-title mt-1 text-2xl">Access requests ({pending.length})</h2>
          <div className="mt-4 divide-y divide-border/60">
            {!pending.length && <p className="py-3 text-sm text-muted-foreground">No one is waiting.</p>}
            {pending.map(request => (
              <div key={request.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{request.name || request.email}</p>
                  <p className="truncate text-xs text-muted-foreground">{request.email} · {formatDate(request.createdAt)}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" onClick={() => decide.mutate({ id: request.id, approve: true })}><Check className="mr-1 h-3.5 w-3.5" />Approve</Button>
                  <Button size="sm" variant="outline" onClick={() => decide.mutate({ id: request.id, approve: false })}><X className="mr-1 h-3.5 w-3.5" />Decline</Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {Boolean(data?.pendingSources.length) && (
        <section className="soft-card mt-6 p-6">
          <p className="eyebrow">Shared sources</p>
          <h2 className="editorial-title mt-1 text-2xl">Waiting for review ({data?.pendingSources.length})</h2>
          <p className="mt-1 text-sm text-muted-foreground">Members asked to share these. Approving shows their listings to everyone.</p>
          <div className="mt-4 divide-y divide-border/60">
            {data?.pendingSources.map(source => (
              <div key={source.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{source.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{source.url}{source.qualityScore != null ? ` · quality ${source.qualityScore}` : ""}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" onClick={() => reviewSource.mutate({ id: source.id, approve: true })}><Check className="mr-1 h-3.5 w-3.5" />Publish</Button>
                  <Button size="sm" variant="outline" onClick={() => reviewSource.mutate({ id: source.id, approve: false })}><X className="mr-1 h-3.5 w-3.5" />Reject</Button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <section className="soft-card p-6">
          <p className="eyebrow">Invited</p>
          <h2 className="editorial-title mt-1 text-2xl">Invites ({data?.invites.length ?? 0})</h2>
          <div className="mt-4 divide-y divide-border/60">
            {data?.invites.map(item => (
              <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-sm font-medium"><Mail className="h-3.5 w-3.5 text-muted-foreground" />{item.email}</p>
                  <p className="truncate text-xs text-muted-foreground">{item.acceptedAt ? `Joined ${formatDate(item.acceptedAt)}` : "Not joined yet"}{item.note ? ` · ${item.note}` : ""}</p>
                </div>
                {!item.acceptedAt && (
                  <Button size="sm" variant="ghost" aria-label={`Remove invite for ${item.email}`} onClick={() => removeInvite.mutate({ id: item.id })}><Trash2 className="h-4 w-4" /></Button>
                )}
              </div>
            ))}
          </div>
        </section>
        <section className="soft-card p-6">
          <p className="eyebrow">Members</p>
          <h2 className="editorial-title mt-1 text-2xl">Accounts ({data?.members.length ?? 0})</h2>
          <div className="mt-4 divide-y divide-border/60">
            {data?.members.map(member => (
              <div key={member.id} className="py-3">
                <p className="truncate text-sm font-medium">{member.name || member.email}{member.role === "admin" ? " · admin" : ""}</p>
                <p className="truncate text-xs text-muted-foreground">{member.email} · last seen {formatDate(member.lastSignedIn)}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
