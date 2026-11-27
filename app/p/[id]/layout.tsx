import { getProject, session } from "@/lib/supabase";
import { Shell, type MenuLink } from "@/components/Shell";
import type { NavItem } from "@/components/Nav";

export default async function ProjectLayout({ children, params }: LayoutProps<"/p/[id]">) {
  const { id } = await params;
  const [{ db, isAdmin, login }, p] = await Promise.all([session(), getProject(id)]);
  // A client with one project has nowhere else to go, so they get no "Your projects" link.
  const [count, last] = await Promise.all([
    isAdmin ? null : db.from("projects").select("id", { count: "exact", head: true }),
    isAdmin ? db.from("messages").select("from_client").eq("project_id", id).order("id", { ascending: false }).limit(1) : null,
  ]);
  const several = isAdmin || (count?.count ?? 0) > 1;
  const clientWaiting = !!last?.data?.[0]?.from_client; // Kevin owes a reply
  const base = `/p/${id}`;
  // Desktop sidebar: these stay on top on every page, with the project's own pages under its name.
  const top: NavItem[] = [
    ...(several ? [{ href: "/", label: isAdmin ? "Projects" : "Your projects", icon: "home", exact: true } as const] : []),
    ...(isAdmin ? [{ href: "/due", label: "Schedule", icon: "calendar" } as const, { href: "/pay", label: "Pay details", icon: "wallet" } as const] : []),
  ];
  const items: NavItem[] = [
    { href: base, label: "Overview", icon: "overview", exact: true },
    { href: `${base}/tasks`, label: "Tasks", icon: "tasks" },
    { href: `${base}/messages`, label: "Messages", icon: "message", dot: clientWaiting },
    { href: `${base}/files`, label: "Files", icon: "file" },
    { href: `${base}/payments`, label: "Payments", icon: "wallet" },
    ...(isAdmin ? [{ href: `${base}/settings`, label: "Settings", icon: "settings", tab: false } as const] : []),
  ];
  const links: MenuLink[] = [
    ...(isAdmin ? [{ href: `${base}/settings`, label: "Settings", icon: "settings", phone: true } as const] : []),
    { href: `${base}#updates`, label: "All updates", icon: "history" },
    ...top.map((t) => ({ ...t, phone: true })),
  ];
  return <Shell items={top} group={{ title: p.name, items }} links={links} who={login}>{children}</Shell>;
}
