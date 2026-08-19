import { useAuth } from "@/_core/hooks/useAuth";
import { startLogin } from "@/const";
import { useIsMobile } from "@/hooks/useMobile";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Bell, BellRing, BriefcaseBusiness, Compass, Files, LayoutDashboard, LogOut, PanelLeft, PenLine, Settings2 } from "lucide-react";
import { CSSProperties, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { DashboardLayoutSkeleton } from "./DashboardLayoutSkeleton";

const menuItems = [
  { icon: LayoutDashboard, label: "Overview", path: "/" },
  { icon: Compass, label: "Discover", path: "/opportunities" },
  { icon: BriefcaseBusiness, label: "Applications", path: "/applications" },
  { icon: BellRing, label: "Reminders", path: "/reminders" },
  { icon: Files, label: "Vault", path: "/documents" },
  { icon: PenLine, label: "Draft studio", path: "/drafts" },
  { icon: Settings2, label: "Profile & sources", path: "/profile" },
];
const SIDEBAR_WIDTH_KEY = "opportunity-atlas-sidebar-width";
const DEFAULT_WIDTH = 266;

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const [sidebarWidth, setSidebarWidth] = useState(() => Number(localStorage.getItem(SIDEBAR_WIDTH_KEY)) || DEFAULT_WIDTH);
  const { loading, user } = useAuth();
  useEffect(() => localStorage.setItem(SIDEBAR_WIDTH_KEY, String(sidebarWidth)), [sidebarWidth]);
  if (loading) return <DashboardLayoutSkeleton />;
  if (!user) return <main className="min-h-screen bg-[radial-gradient(circle_at_top_right,oklch(0.92_0.04_325),transparent_32%),var(--background)] grid place-items-center p-6"><section className="soft-card w-full max-w-md p-9 text-center"><p className="eyebrow">Opportunity Atlas</p><h1 className="editorial-title mt-4 text-4xl">Make the right next move.</h1><p className="mt-4 text-sm leading-6 text-muted-foreground">Sign in to build your opportunity workspace, protect your documents, and tailor every recommendation.</p><Button onClick={() => startLogin()} className="mt-7 w-full">Sign in to your workspace</Button></section></main>;
  return <SidebarProvider style={{ "--sidebar-width": `${sidebarWidth}px` } as CSSProperties}><LayoutContent setSidebarWidth={setSidebarWidth}>{children}</LayoutContent></SidebarProvider>;
}

function LayoutContent({ children, setSidebarWidth }: { children: React.ReactNode; setSidebarWidth: (width: number) => void }) {
  const { user, logout } = useAuth();
  const [location, setLocation] = useLocation();
  const profile = trpc.profile.me.useQuery();
  const { state, toggleSidebar } = useSidebar();
  const [resizing, setResizing] = useState(false);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const activeItem = menuItems.find(item => item.path === location);
  useEffect(() => {
    if (!resizing) return;
    const move = (event: MouseEvent) => { const left = sidebarRef.current?.getBoundingClientRect().left ?? 0; const next = event.clientX - left; if (next >= 210 && next <= 390) setSidebarWidth(next); };
    const stop = () => setResizing(false);
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", stop); document.body.style.cursor = "col-resize";
    return () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", stop); document.body.style.cursor = ""; };
  }, [resizing, setSidebarWidth]);
  useEffect(() => {
    if (!profile.isLoading && profile.data && !profile.data.onboardingCompleted && location !== "/onboarding") {
      setLocation("/onboarding");
    }
  }, [location, profile.data, profile.isLoading, setLocation]);
  return <><div className="relative" ref={sidebarRef}><Sidebar collapsible="icon" className="border-r border-sidebar-border bg-sidebar"><SidebarHeader className="h-[74px] justify-center px-3"><div className="flex items-center gap-3"><button onClick={toggleSidebar} aria-label="Toggle navigation" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-sidebar-accent"><PanelLeft className="h-4 w-4" /></button>{state !== "collapsed" && <div className="min-w-0"><p className="editorial-title truncate text-[1.18rem] leading-none">Opportunity Atlas</p><p className="mt-1 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-primary">Your next chapter</p></div>}</div></SidebarHeader><SidebarContent className="pt-4"><SidebarMenu className="gap-1 px-3">{menuItems.map(item => <SidebarMenuItem key={item.path}><SidebarMenuButton isActive={item.path === location} onClick={() => setLocation(item.path)} tooltip={item.label} className="h-10 rounded-xl px-3 text-[0.84rem] font-medium"><item.icon className="h-4 w-4" /><span>{item.label}</span></SidebarMenuButton></SidebarMenuItem>)}</SidebarMenu></SidebarContent><SidebarFooter className="p-3"><DropdownMenu><DropdownMenuTrigger asChild><button className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-sidebar-accent"><Avatar className="h-8 w-8 border border-border bg-primary/5"><AvatarFallback className="bg-primary/10 text-xs font-bold text-primary">{user?.name?.slice(0, 1).toUpperCase() ?? "A"}</AvatarFallback></Avatar><div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden"><p className="truncate text-xs font-semibold">{user?.name || "Your workspace"}</p><p className="truncate text-[0.68rem] text-muted-foreground">{user?.email || "Profile in progress"}</p></div></button></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-48"><DropdownMenuItem onClick={logout} className="text-destructive focus:text-destructive"><LogOut className="mr-2 h-4 w-4" />Sign out</DropdownMenuItem></DropdownMenuContent></DropdownMenu></SidebarFooter></Sidebar>{state !== "collapsed" && <div className="absolute right-0 top-0 h-full w-1 cursor-col-resize hover:bg-primary/20" onMouseDown={() => setResizing(true)} />}</div><SidebarInset className="bg-[radial-gradient(circle_at_100%_0%,oklch(0.95_0.025_325/0.5),transparent_28%),var(--background)]">{isMobile && <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border/70 bg-background/90 px-3 backdrop-blur"><div className="flex items-center gap-2"><SidebarTrigger className="rounded-lg" /><span className="font-semibold">{activeItem?.label ?? "Opportunity Atlas"}</span></div><Bell className="h-4 w-4 text-muted-foreground" /></div>}<main className="min-h-screen p-4 sm:p-6 lg:p-8">{children}</main></SidebarInset></>;
}
