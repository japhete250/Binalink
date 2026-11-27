"use client";

import { ArrowRight, Bell, CalendarDays, Check, ChevronRight, CircleDollarSign, Clock3, HandCoins, Home, Landmark, LogOut, Plus, UserRound, Users, WalletCards } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type Language, translate } from "@/i18n/translations";
import { formatRwf } from "@/lib/money";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type DashboardGroup = {
  id: string;
  name: string;
  description: string;
  contributionAmount: string;
  currency: string;
  groupType: string;
  contributionFrequency: string;
  role: string;
};

export type DashboardContribution = { amount: string; status: string; dueDate: string };
export type DashboardInvitation = { id: string; token: string };
export type DashboardLoanRequest = { id: string; groupId: string; groupName: string; amount: string };

export function DashboardView({
  fullName,
  phone,
  groups,
  totalSaved,
  activeLoanCount,
  contributions,
  nextPayout,
  invitations,
  loanRequests,
  currentTime,
}: {
  fullName: string;
  phone: string;
  groups: DashboardGroup[];
  totalSaved: string;
  activeLoanCount: number;
  contributions: DashboardContribution[];
  nextPayout: { groupName: string; amount: string; scheduledAt: string } | null;
  invitations: DashboardInvitation[];
  loanRequests: DashboardLoanRequest[];
  currentTime: string;
}) {
  const [language, setLanguage] = useState<Language>("rw");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const t = translate(language);
  const router = useRouter();
  const upcoming = contributions.filter((item) => item.status === "PENDING").slice(0, 3);
  const recent = contributions.filter((item) => item.status === "CONFIRMED").slice(0, 3);

  async function signOut() {
    await createSupabaseBrowserClient().auth.signOut();
    router.push("/");
    router.refresh();
  }

  function selectLanguage(nextLanguage: Language) {
    setLanguage(nextLanguage);
    document.documentElement.lang = nextLanguage;
  }

  const languageSelect = (
    <label className="language-control">
      <span className="sr-only">{t.language}</span>
      <select className="language-select" aria-label={t.language} value={language} onChange={(event) => selectLanguage(event.target.value as Language)}>
        <option value="rw">RW</option><option value="en">EN</option><option value="fr">FR</option>
      </select>
    </label>
  );

  const navItems = [
    { label: t.dashboard, icon: Home, href: "/dashboard", active: true },
    { label: t.myGroups, icon: Users, href: "/dashboard#groups", active: false },
    { label: t.contributions, icon: WalletCards, href: "/contributions", active: false },
    { label: t.history, icon: Clock3, href: "/dashboard#activity", active: false },
    { label: t.profile, icon: UserRound, href: "/profile", active: false },
  ];
  const initials = fullName.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase();
  const dateLocale = language === "rw" ? "rw-RW" : language === "fr" ? "fr-RW" : "en-RW";
  const currentTimeMs = new Date(currentTime).getTime();
  const totalNotificationCount = invitations.length + loanRequests.length;
  const notificationCount = totalNotificationCount > 9 ? "9+" : totalNotificationCount;

  function statusLabel(status: string) {
    if (status === "CONFIRMED") return t.confirmed;
    if (status === "FAILED") return t.failed;
    if (status === "REVERSED") return t.reversed;
    return t.pending;
  }

  function frequencyLabel(frequency: string) {
    if (frequency === "WEEKLY") return t.perWeek;
    if (frequency === "BIWEEKLY") return t.perTwoWeeks;
    return t.perMonth;
  }

  return (
    <main className="dashboard-shell">
      <aside className="dashboard-sidebar">
        <Link className="brand" href="/"><span className="brand-mark light">b</span><span>{t.brand}</span></Link>
        <span className="sidebar-caption">{t.dashboard}</span>
        <nav className="side-nav" aria-label={t.dashboard}>
          {navItems.map(({ label, icon: Icon, href, active }) => <Link className={`side-link${active ? " active" : ""}`} href={href} key={label} aria-current={active ? "page" : undefined}><Icon aria-hidden="true" />{label}</Link>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="profile-chip"><span className="avatar">{initials || "B"}</span><div><strong>{fullName}</strong><small>{phone}</small></div></div>
          <div className="sidebar-tools"><button className="signout-button" onClick={signOut}><LogOut size={15} aria-hidden="true" />{t.signOut}</button></div>
        </div>
      </aside>

      <section className="dashboard-main">
        <header className="dashboard-topbar">
          <div><h1 className="dashboard-title">{t.dashboard}</h1><p>{t.goodMorning}, {fullName.split(" ")[0]}.</p></div>
          <div className="dashboard-top-actions">
            <div className="notification-menu-wrap">
              <button
                className="icon-button notification-button"
                type="button"
                aria-label={`${t.notifications}${totalNotificationCount ? ` (${totalNotificationCount})` : ""}`}
                aria-expanded={notificationsOpen}
                aria-controls="dashboard-notifications"
                onClick={() => setNotificationsOpen((open) => !open)}
              >
                <Bell size={18} aria-hidden="true" />
                {totalNotificationCount > 0 && <span className="notification-count">{notificationCount}</span>}
              </button>
              {notificationsOpen && <section className="notification-menu" id="dashboard-notifications" aria-label={t.notifications}>
                <h2>{t.notifications}</h2>
                {invitations.length || loanRequests.length ? <ul className="notification-list">
                  {invitations.map((invitation) => <li key={invitation.id}>
                    <Link className="notification-item" href={`/invite/${encodeURIComponent(invitation.token)}`} onClick={() => setNotificationsOpen(false)}>
                      <strong>{t.newGroupInvitation}</strong>
                      <span>{t.invitationNotificationText}</span>
                      <small>{t.openInvitation}<ArrowRight size={13} aria-hidden="true" /></small>
                    </Link>
                  </li>)}
                  {loanRequests.map((loan) => <li key={loan.id}>
                    <Link className="notification-item" href={`/groups/${loan.groupId}/loans/${loan.id}`} onClick={() => setNotificationsOpen(false)}>
                      <strong>{t.newLoanRequest}</strong>
                      <span>{t.loanRequestNotificationText.replace("{amount}", formatRwf(loan.amount)).replace("{group}", loan.groupName)}</span>
                      <small>{t.reviewLoanRequest}<ArrowRight size={13} aria-hidden="true" /></small>
                    </Link>
                  </li>)}
                </ul> : <p className="notification-empty">{t.noNotifications}</p>}
              </section>}
            </div>
            <Link className="icon-button" href="/groups/new" title={t.createGroup} aria-label={t.createGroup}><Plus size={18} aria-hidden="true" /></Link>
            {languageSelect}
          </div>
        </header>

        <section className="dashboard-welcome">
          <div><div className="eyebrow"><Check size={14} aria-hidden="true" />{t.tagline}</div><h2>{t.dashboardWelcome}</h2><p>{t.welcomeDescription}</p></div>
          <div className="welcome-graphic" aria-hidden="true"><Landmark /></div>
        </section>

        <section className="stat-grid" aria-label={t.dashboard}>
          <article className="stat-card"><div className="stat-card-head">{t.totalSaved}<WalletCards size={16} aria-hidden="true" /></div><strong>{formatRwf(totalSaved)}</strong></article>
          <article className="stat-card"><div className="stat-card-head">{t.activeLoans}<HandCoins size={16} aria-hidden="true" /></div><strong>{activeLoanCount}</strong></article>
          <article className="stat-card"><div className="stat-card-head">{t.groupCount}<Users size={16} aria-hidden="true" /></div><strong>{groups.length}</strong></article>
        </section>

        <div className="dashboard-columns">
          <section className="dashboard-panel" id="groups">
            <div className="panel-heading"><h3>{t.groupsTitle}</h3><a className="panel-link" href="#groups">{t.viewAll}<ChevronRight size={15} aria-hidden="true" /></a></div>
            {groups.length ? <div className="group-list">{groups.map((group) => (
                <Link className="group-row" href={`/groups/${group.id}`} key={group.id}>
                <span className="group-emblem"><Users size={19} aria-hidden="true" /></span>
                <span className="group-row-copy"><strong>{group.name}</strong><small>{group.role === "GROUP_LEADER" ? t.leaderRole : t.memberRole}</small></span>
                  <span className="group-amount">{formatRwf(group.contributionAmount)}<small>{frequencyLabel(group.contributionFrequency)}</small></span><ArrowRight size={16} aria-hidden="true" />
                </Link>
            ))}</div> : <div className="empty-state"><Users size={25} aria-hidden="true" /><strong>{t.emptyGroups}</strong><p>{t.emptyGroupsText}</p></div>}
          </section>

          <section className="dashboard-panel">
            <div className="panel-heading"><h3>{t.nextPayout}</h3><CalendarDays size={17} aria-hidden="true" /></div>
            {nextPayout ? <div className="upcoming-row"><span className="date-tile"><strong>{new Date(nextPayout.scheduledAt).getDate()}</strong>{new Date(nextPayout.scheduledAt).toLocaleDateString(dateLocale, { month: "short" })}</span><span className="upcoming-copy"><strong>{nextPayout.groupName}</strong><small>{formatRwf(nextPayout.amount)}</small></span></div> : <div className="empty-state"><CalendarDays size={23} aria-hidden="true" /><strong>{t.noPayout}</strong></div>}
          </section>

          <section className="dashboard-panel">
            <div className="panel-heading"><h3>{t.upcomingTitle}</h3><Clock3 size={17} aria-hidden="true" /></div>
            {upcoming.length ? <div className="upcoming-list">{upcoming.map((item, index) => {
              const date = new Date(`${item.dueDate}T12:00:00`);
              const isLate = date.getTime() < currentTimeMs;
              return <div className="upcoming-row" key={`${item.dueDate}-${index}`}><span className="date-tile"><strong>{date.getDate()}</strong>{date.toLocaleDateString(dateLocale, { month: "short" })}</span><span className="upcoming-copy"><strong>{t.contributions}</strong><small>{t.due}: {formatRwf(item.amount)}</small></span><span className={`status-badge${isLate ? " late" : ""}`}>{isLate ? t.late : t.pending}</span></div>;
            })}</div> : <div className="empty-state"><CalendarDays size={23} aria-hidden="true" /><strong>{t.emptyContributions}</strong></div>}
          </section>

          <section className="dashboard-panel" id="activity">
            <div className="panel-heading"><h3>{t.recentTitle}</h3></div>
            {recent.length ? <div className="activity-list">{recent.map((item, index) => <div className="activity-row" key={`${item.dueDate}-${index}`}><span className="activity-dot"><Check size={15} aria-hidden="true" /></span><span className="activity-copy"><strong>{t.contributions}</strong><small>{item.dueDate}</small></span><span className="status-badge confirmed">{statusLabel(item.status)}</span></div>)}</div> : <div className="empty-state"><CircleDollarSign size={23} aria-hidden="true" /><strong>{t.emptyActivity}</strong></div>}
          </section>
        </div>
      </section>

      <nav className="mobile-bottom-nav" aria-label={t.dashboard}>
        {navItems.map(({ label, icon: Icon, href, active }) => <Link className={active ? "active" : ""} href={href} key={label} aria-current={active ? "page" : undefined}><Icon aria-hidden="true" /><span>{label}</span></Link>)}
      </nav>
    </main>
  );
}