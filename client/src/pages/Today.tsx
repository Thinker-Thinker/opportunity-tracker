import { AddApplicationDialog } from "@/components/AddApplicationDialog";
import { Button } from "@/components/ui/button";
import { PageHeading, formatDate } from "@/components/WorkspacePrimitives";
import { trpc } from "@/lib/trpc";
import { AlertCircle, ArrowRight, CheckCircle2, Clock3, Inbox, Mail, MailCheck, RefreshCw, Unplug } from "lucide-react";
import { useEffect } from "react";
import { useLocation, useSearch } from "wouter";
import { toast } from "sonner";

const GROUPS = [
  { key: "do_now", label: "Do now", empty: "Nothing urgent. Nice.", icon: AlertCircle },
  { key: "ready", label: "Ready for you", empty: "Nothing is waiting to be submitted.", icon: CheckCircle2 },
  { key: "waiting", label: "Waiting on them", empty: "No applications are waiting on a reply.", icon: Clock3 },
] as const;

const GMAIL_MESSAGES: Record<string, string> = {
  connected: "Gmail is linked. I'll look for replies to your applications.",
  cancelled: "Gmail wasn't linked.",
  failed: "Linking Gmail didn't work. Try again.",
  scope: "Gmail was linked without permission to read mail, so replies can't be checked. Try again and tick the Gmail box.",
  unavailable: "Gmail linking isn't set up on this site yet.",
};

const REPLY_LABELS: Record<string, string> = { acknowledged: "Received", request: "Asked for something", interview: "Interview", offer: "Good news", rejected: "Decision", other: "Reply" };

export default function Today() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const utils = trpc.useUtils();
  const today = trpc.assistant.today.useQuery();
  const checkMail = trpc.assistant.checkMail.useMutation({
    onSuccess: result => {
      utils.assistant.today.invalidate();
      utils.applications.list.invalidate();
      if (result.connected) toast.success(result.updated ? `Found ${result.updated} new repl${result.updated === 1 ? "y" : "ies"} to your applications.` : "No new replies to your applications.");
    },
    onError: error => toast.error(error.message),
  });
  const disconnect = trpc.assistant.disconnectMail.useMutation({ onSuccess: () => { utils.assistant.today.invalidate(); toast.success("Gmail unlinked."); } });

  useEffect(() => {
    const status = new URLSearchParams(search).get("gmail");
    if (status && GMAIL_MESSAGES[status]) {
      (status === "connected" ? toast.success : toast.error)(GMAIL_MESSAGES[status]);
      window.history.replaceState(null, "", "/today");
    }
  }, [search]);

  const actions = today.data?.actions ?? [];
  const connection = today.data?.connection;
  const doNow = actions.filter(action => action.group === "do_now").length;

  return (
    <div className="container">
      <PageHeading
        eyebrow="Today"
        title={today.isLoading ? "Checking your applications…" : doNow ? `${doNow} thing${doNow === 1 ? "" : "s"} need${doNow === 1 ? "s" : ""} you today.` : "You're on top of things."}
        description="Your next steps across every application, worked out from deadlines, documents, answers and replies."
        action={<AddApplicationDialog />}
      />

      <section className="mb-6 soft-card p-5" aria-label="Gmail">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary">{connection?.status === "active" ? <MailCheck className="h-5 w-5" /> : <Mail className="h-5 w-5" />}</div>
            <div>
              <p className="text-sm font-bold">{connection ? `Gmail linked${connection.email ? `: ${connection.email}` : ""}` : "Track replies from your Gmail"}</p>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {connection
                  ? connection.status === "active"
                    ? `Last checked ${connection.lastSyncedAt ? new Date(connection.lastSyncedAt).toLocaleString() : "not yet"}. Only emails that match an application are kept.`
                    : connection.lastError || "The link stopped working. Link Gmail again."
                  : "Read-only. The app spots replies to your applications, updates their status and tells you what to do. It never sends, deletes or changes your mail."}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {connection?.status === "active" && <Button variant="outline" disabled={checkMail.isPending} onClick={() => checkMail.mutate()}><RefreshCw className={`mr-2 h-4 w-4 ${checkMail.isPending ? "animate-spin" : ""}`} />Check now</Button>}
            {(!connection || connection.status !== "active") && (today.data?.gmailAvailable ? <Button asChild><a href="/api/integrations/gmail/start"><Mail className="mr-2 h-4 w-4" />{connection ? "Link again" : "Link Gmail"}</a></Button> : <p className="max-w-56 text-xs text-muted-foreground">Gmail linking turns on once Google sign-in is set up for the site.</p>)}
            {connection && <Button variant="ghost" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}><Unplug className="mr-2 h-4 w-4" />Unlink</Button>}
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-3">
        {GROUPS.map(group => {
          const items = actions.filter(action => action.group === group.key);
          return (
            <section key={group.key} className="soft-card p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold"><group.icon className="h-4 w-4 text-primary" />{group.label}</h2>
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-muted px-1.5 text-[0.65rem] font-bold text-muted-foreground">{items.length}</span>
              </div>
              <div className="space-y-2.5">
                {items.map(action => (
                  <button key={`${action.kind}-${action.applicationId}`} onClick={() => setLocation(`/applications/${action.applicationId}`)} className="group w-full rounded-xl border border-border/80 bg-card p-3.5 text-left transition hover:border-primary/40">
                    <p className="text-sm font-semibold leading-5">{action.title}</p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">{action.detail}</p>
                    <p className="mt-2 flex items-center text-[0.68rem] font-bold text-primary">Open <ArrowRight className="ml-1 h-3 w-3 transition group-hover:translate-x-0.5" /></p>
                  </button>
                ))}
                {!items.length && <p className="py-6 text-center text-xs text-muted-foreground">{group.empty}</p>}
              </div>
            </section>
          );
        })}
      </div>

      <section className="mt-6 soft-card p-5">
        <h2 className="flex items-center gap-2 text-sm font-bold"><Inbox className="h-4 w-4 text-primary" />Replies in the last two weeks</h2>
        <div className="mt-4 divide-y divide-border/60">
          {(today.data?.recentReplies ?? []).map(({ event, title }) => (
            <button key={event.id} onClick={() => setLocation(`/applications/${event.applicationId}`)} className="flex w-full items-start justify-between gap-4 py-3 text-left">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{title}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">{event.subject}: {event.snippet}</p>
              </div>
              <div className="shrink-0 text-right">
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[0.65rem] font-bold text-primary">{REPLY_LABELS[event.classification] ?? "Reply"}</span>
                <p className="mt-1 text-[0.65rem] text-muted-foreground">{formatDate(event.receivedAt)}</p>
              </div>
            </button>
          ))}
          {!today.data?.recentReplies?.length && <p className="py-4 text-xs text-muted-foreground">{connection ? "No replies matched to your applications yet." : "Link Gmail to see replies here."}</p>}
        </div>
      </section>
    </div>
  );
}
