import { KIND_LABELS } from "@shared/kinds";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ArrowRight, FilePlus2, Inbox } from "lucide-react";
import { ReactNode } from "react";
import { useLocation } from "wouter";

export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description: string; action?: ReactNode }) { return <header className="mb-7 flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div className="max-w-2xl"><p className="eyebrow">{eyebrow}</p><h1 className="editorial-title mt-2 text-4xl sm:text-5xl">{title}</h1><p className="mt-3 text-sm leading-6 text-muted-foreground sm:text-[0.94rem]">{description}</p></div>{action}</header>; }
export function KindBadge({ type }: { type: string }) { const label = (KIND_LABELS as Record<string, string>)[type] ?? type.charAt(0).toUpperCase() + type.slice(1); return <Badge variant="secondary" className="border-0 bg-primary/8 text-[0.66rem] font-bold uppercase tracking-[0.08em] text-primary">{label}</Badge>; }
export function EmptyState({ title, description, actionLabel, to }: { title: string; description: string; actionLabel?: string; to?: string }) { const [, setLocation] = useLocation(); return <div className="soft-card grid min-h-72 place-items-center p-8 text-center"><div className="max-w-sm"><div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-primary/10 text-primary"><Inbox className="h-5 w-5" /></div><h2 className="editorial-title mt-5 text-2xl">{title}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>{actionLabel && to && <Button className="mt-5" onClick={() => setLocation(to)}><FilePlus2 className="mr-2 h-4 w-4" />{actionLabel}<ArrowRight className="ml-2 h-4 w-4" /></Button>}</div></div>; }
export function formatDate(value: Date | string | null | undefined) { if (!value) return "No deadline"; const date = new Date(value); return Number.isNaN(date.getTime()) ? "No deadline" : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); }
