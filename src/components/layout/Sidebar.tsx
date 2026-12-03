import { useState, useEffect, useRef } from "react";
import { NavLink, useNavigate, Link } from "react-router-dom";
import { Zap, LogOut, Lock, LifeBuoy, ShieldAlert } from "lucide-react";
import { NAV_ITEMS } from "../../lib/constants";
import { ThemeToggle } from "../shared/ThemeToggle";
import { useAuth } from "../../contexts/AuthContext";
import { useNotifications } from "../../contexts/NotificationsContext";
import { isCompanyUrssafExempt } from "../../lib/urssafChoice";
import { SupportModal } from "../support/SupportModal";
import { UpgradeModal } from "../shared/UpgradeModal";
import { trackUpgradeClick } from "../../lib/analytics";
import { cn } from "../../lib/utils";

import { Logo } from "../shared/Logo";

const PLAN_BADGE: Record<string, { label: string; icon: typeof Zap; className: string }> = {
  starter: { label: "STARTER", icon: Lock, className: "bg-surface-hover text-muted" },
  solo: { label: "SOLO", icon: Zap, className: "bg-primary/15 text-primary" },
  pro: { label: "PRO", icon: Zap, className: "bg-amber-500/15 text-amber-800 dark:text-amber-400 border border-amber-500/30" },
};

export function Sidebar() {
  const { user, profile, company, realProfile, signOut } = useAuth();
  const { lateInvoicesCount, urssafDueSoon } = useNotifications();
  const isUrssafExempt = isCompanyUrssafExempt(company);
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeProfile = realProfile || profile;
  const isAdmin = activeProfile?.is_admin === true;

  const email = user?.email || profile?.email || "";
  const initial = email.charAt(0).toUpperCase() || "U";

  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", handler);
    return () => window.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  async function handleSignOut() {
    setMenuOpen(false);
    await signOut();
    navigate("/login");
  }

  const isMatthias =
    user?.email?.toLowerCase() === "matthiasollivier123@gmail.com" ||
    profile?.email?.toLowerCase() === "matthiasollivier123@gmail.com";

  const visibleNavItems = NAV_ITEMS.filter((item) => item.path !== "/bank" || isMatthias);

  return (
    <>
      <aside className="hidden md:flex fixed left-0 top-0 bottom-0 w-[280px] bg-bg-sidebar border-r border-border flex-col z-30">
        <div className="flex items-center justify-between px-6 h-16 border-b border-border">
          <Logo variant="gradient" height={32} to="/dashboard" />
          {(() => {
            const plan = profile?.plan || "starter";
            const badge = PLAN_BADGE[plan] ?? PLAN_BADGE.starter;
            const BadgeIcon = badge.icon;
            return (
              <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-pill text-xs font-semibold", badge.className)}>
                {badge.label} <BadgeIcon className="w-3 h-3" />
              </span>
            );
          })()}
        </div>

        <nav className="flex-1 flex flex-col gap-1 p-4 overflow-y-auto">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const userPlan = profile?.plan || "starter";
            const isLocked =
              item.requiredPlan === "pro"
                ? userPlan !== "pro"
                : item.requiredPlan === "solo"
                ? userPlan === "starter"
                : false;

            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === "/"}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 px-3 py-2.5 rounded text-sm font-medium transition-all duration-200 border-l-[3px]",
                    isActive
                      ? "bg-primary/10 text-primary border-primary dark:text-blue-300 dark:bg-blue-950/40 dark:border-blue-400 bylz-glow-primary"
                      : "text-muted border-transparent hover:text-text hover:bg-surface-hover"
                  )
                }
              >
                <Icon className="w-5 h-5" />
                {item.label}
                {/* Notifications */}
                {item.path === "/invoices" && lateInvoicesCount > 0 && (
                  <span className="ml-auto w-2 h-2 rounded-full bg-danger flex-shrink-0" />
                )}
                {item.path === "/urssaf" && urssafDueSoon && !isUrssafExempt && (
                  <span className="ml-auto w-2 h-2 rounded-full bg-danger flex-shrink-0" />
                )}
                {/* Plan lock indicator — only for Starter users */}
                {isLocked && (
                  <span className={cn(
                    "ml-auto inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold flex-shrink-0",
                    item.requiredPlan === "pro"
                      ? "bg-amber-500/15 text-amber-500"
                      : "bg-primary/15 text-primary"
                  )}>
                    {item.requiredPlan === "pro" ? "PRO" : "SOLO"}
                    <Zap className="w-2.5 h-2.5" />
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        
        {/* Permanent upgrade button for Starter */}
        {(!profile?.plan || profile?.plan === "starter") && (
          <div className="px-4 py-2 border-t border-border/60">
            <button
              type="button"
              onClick={() => {
                trackUpgradeClick("solo", "sidebar_permanent_button");
                setUpgradeModalOpen(true);
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5 fill-current" />
              <span>Passer à Solo</span>
            </button>
          </div>
        )}
  
        {/* Support & Admin link footer strip */}
        <div className="px-4 py-2 space-y-1.5 border-t border-border/60">
          <Link
            to="/?public=true"
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-bold text-muted hover:text-text hover:bg-surface-hover transition-colors"
          >
            <span className="text-sm">🌐</span>
            <span>Accueil</span>
          </Link>

          <button
            type="button"
            onClick={() => setSupportOpen(true)}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-bold text-muted hover:text-text hover:bg-surface-hover transition-colors"
          >
            <LifeBuoy className="w-4 h-4 text-primary" />
            <span>Contacter le support</span>
          </button>

          {isAdmin && (
            <Link
              to="/admin"
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors"
            >
              <ShieldAlert className="w-4 h-4" />
              <span>Back-Office Admin</span>
            </Link>
          )}
        </div>

        <div className="relative flex items-center gap-3 p-4 border-t border-border" ref={menuRef}>
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="flex items-center gap-3 flex-1 min-w-0 text-left hover:bg-surface-hover rounded p-1 -m-1 transition-colors"
          >
            <div className="w-9 h-9 rounded-pill bg-primary/20 flex items-center justify-center text-primary font-semibold text-sm flex-shrink-0">
              {initial}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-text truncate">{email || "Utilisateur"}</p>
              <p className="text-xs text-muted truncate">{profile?.plan?.toUpperCase() || "STARTER"}</p>
            </div>
          </button>
          <ThemeToggle />

          {menuOpen && (
            <div className="absolute bottom-full left-4 right-4 mb-2 bg-surface border border-border rounded-card shadow-lg p-1">
              <button
                onClick={handleSignOut}
                className="w-full flex items-center gap-2 px-3 py-2 rounded text-sm text-text hover:bg-surface-hover transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Déconnexion
              </button>
            </div>
          )}
        </div>
      </aside>
      <UpgradeModal open={upgradeModalOpen} onClose={() => setUpgradeModalOpen(false)} targetPlan="solo" />

      <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
    </>
  );
}
