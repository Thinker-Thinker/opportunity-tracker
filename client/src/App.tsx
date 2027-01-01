import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import DashboardLayout from "@/components/DashboardLayout";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import Applications from "./pages/Applications";
import ApplicationDetail from "./pages/ApplicationDetail";
import AnswerBank from "./pages/AnswerBank";
import Today from "./pages/Today";
import Documents from "./pages/Documents";
import Drafts from "./pages/Drafts";
import Home from "./pages/Home";
import NotFound from "./pages/NotFound";
import Opportunities from "./pages/Opportunities";
import Onboarding from "./pages/Onboarding";
import Profile from "./pages/Profile";
import Reminders from "./pages/Reminders";
import Admin from "./pages/Admin";
import AccessRequested from "./pages/AccessRequested";
import Privacy from "./pages/Privacy";
import { Route, Switch } from "wouter";

const withDashboard = (Component: React.ComponentType) => () => <DashboardLayout><Component /></DashboardLayout>;
function Router() { return <Switch><Route path="/" component={withDashboard(Home)} /><Route path="/onboarding" component={withDashboard(Onboarding)} /><Route path="/opportunities" component={withDashboard(Opportunities)} /><Route path="/today" component={withDashboard(Today)} /><Route path="/applications/:id" component={withDashboard(ApplicationDetail)} /><Route path="/applications" component={withDashboard(Applications)} /><Route path="/answers" component={withDashboard(AnswerBank)} /><Route path="/reminders" component={withDashboard(Reminders)} /><Route path="/documents" component={withDashboard(Documents)} /><Route path="/drafts" component={withDashboard(Drafts)} /><Route path="/profile" component={withDashboard(Profile)} /><Route path="/admin" component={withDashboard(Admin)} /><Route path="/privacy" component={Privacy} /><Route path="/access-requested" component={AccessRequested} /><Route path="/404" component={NotFound} /><Route component={NotFound} /></Switch>; }
export default function App() { return <ErrorBoundary><ThemeProvider defaultTheme="light"><TooltipProvider><Toaster richColors position="top-right" /><Router /></TooltipProvider></ThemeProvider></ErrorBoundary>; }
