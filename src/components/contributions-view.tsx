"use client";

import Link from "next/link";
import {
  Banknote,
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Home,
  Landmark,
  Moon,
  Smartphone,
  Sun,
  UserRound,
  Users,
  WalletCards,
} from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { formatRwf, sumMoney } from "@/lib/money";
import type { Language } from "@/i18n/translations";
import styles from "./contributions-view.module.css";

type Theme = "light" | "dark";
type PaymentMethod = "mobile-money" | "cash" | "bank";
type ContributionStatus = "paid" | "pending";
type HistoryFilter = "all" | ContributionStatus;
type DueStatus = "dueSoon" | "overdue" | "scheduled";

type Group = {
  id: string;
  name: string;
  amount: number;
  frequency: "weekly" | "monthly";
};

type Contribution = {
  id: string;
  date: string;
  groupId: string;
  groupName: string;
  method: PaymentMethod;
  amount: number;
  status: ContributionStatus;
  receiptId: string;
};

type Due = {
  id: string;
  groupId: string;
  groupName: string;
  amount: number;
  dueDate: string;
  status: DueStatus;
};

type Copy = {
  home: string;
  groups: string;
  pay: string;
  track: string;
  profile: string;
  contributions: string;
  overview: string;
  welcome: string;
  heroTitle: string;
  heroDescription: string;
  totalSaved: string;
  savedStatus: string;
  groupsCount: string;
  recordTitle: string;
  groupLabel: string;
  amountLabel: string;
  amountHint: string;
  methodLabel: string;
  mobileMoney: string;
  cash: string;
  bank: string;
  recordButton: string;
  demoNotice: string;
  dueTitle: string;
  dueSoon: string;
  overdue: string;
  scheduled: string;
  dueBy: string;
  payButton: string;
  historyTitle: string;
  all: string;
  paidFilter: string;
  pendingFilter: string;
  date: string;
  group: string;
  method: string;
  amount: string;
  status: string;
  receipt: string;
  paid: string;
  pending: string;
  emptyHistory: string;
  invalidGroup: string;
  invalidAmount: string;
  cashPendingSuccess: string;
  demoPendingSuccess: string;
  language: string;
  themeLight: string;
  themeDark: string;
  downloadReceipt: string;
  localData: string;
  weekly: string;
  monthly: string;
};

const COPY: Record<Language, Copy> = {
  en: {
    home: "Home",
    groups: "Groups",
    pay: "Pay",
    track: "Track",
    profile: "Profile",
    contributions: "Contributions",
    overview: "Savings overview",
    welcome: "Good morning, Aline",
    heroTitle: "Your savings are growing.",
    heroDescription: "Every contribution brings your group closer to its shared goals.",
    totalSaved: "Total saved",
    savedStatus: "You are building a steady savings habit.",
    groupsCount: "active groups",
    recordTitle: "Record a contribution",
    groupLabel: "Choose a group",
    amountLabel: "Amount (RWF)",
    amountHint: "The group amount is filled in; you can change it.",
    methodLabel: "Payment method",
    mobileMoney: "Mobile Money",
    cash: "Cash",
    bank: "Bank",
    recordButton: "Record contribution",
    demoNotice: "Sample only: this records a pending entry for this session. No money moves.",
    dueTitle: "Upcoming dues",
    dueSoon: "Due soon",
    overdue: "Overdue",
    scheduled: "Scheduled",
    dueBy: "Due",
    payButton: "Pay",
    historyTitle: "Contribution history",
    all: "All",
    paidFilter: "Paid",
    pendingFilter: "Pending",
    date: "Date",
    group: "Group",
    method: "Method",
    amount: "Amount",
    status: "Status",
    receipt: "Receipt",
    paid: "Paid",
    pending: "Pending",
    emptyHistory: "No contributions match this filter.",
    invalidGroup: "Choose a group before recording a contribution.",
    invalidAmount: "Enter a whole RWF amount greater than zero.",
    cashPendingSuccess: "Cash contribution recorded as pending. A group leader must confirm it.",
    demoPendingSuccess: "Contribution recorded as pending. This sample app does not process a payment.",
    language: "Language",
    themeLight: "Switch to light mode",
    themeDark: "Switch to dark mode",
    downloadReceipt: "Download receipt",
    localData: "The regular amount is filled in for this group.",
    weekly: "Weekly",
    monthly: "Monthly",
  },
  rw: {
    home: "Ahabanza",
    groups: "Amatsinda",
    pay: "Ishyura",
    track: "Kurikirana",
    profile: "Umwirondoro",
    contributions: "Imisanzu",
    overview: "Incamake y'ubwizigame",
    welcome: "Mwaramutse, Aline",
    heroTitle: "Ubwizigame bwawe buriyongera.",
    heroDescription: "Buri musanzu wegereza itsinda ryawe intego mwihaye.",
    totalSaved: "Amafaranga yazigamwe",
    savedStatus: "Uri kubaka umuco mwiza wo kuzigama.",
    groupsCount: "amatsinda akora",
    recordTitle: "Andika umusanzu",
    groupLabel: "Hitamo itsinda",
    amountLabel: "Amafaranga (RWF)",
    amountHint: "Amafaranga asanzwe y'itsinda yuzuzwa, ariko ushobora kuyahindura.",
    methodLabel: "Uburyo bwo kwishyura",
    mobileMoney: "Mobile Money",
    cash: "Amafaranga mu ntoki",
    bank: "Banki",
    recordButton: "Andika umusanzu",
    demoNotice: "Iyi ni porogaramu y'igerageza: ibika umusanzu w'igerageza muri iki gihe gusa, nta mafaranga yoherezwa.",
    dueTitle: "Imisanzu iteganyijwe",
    dueSoon: "Igihe kiri hafi",
    overdue: "Yarengeje igihe",
    scheduled: "Iteganijwe",
    dueBy: "Itariki",
    payButton: "Ishyura",
    historyTitle: "Amateka y'imisanzu",
    all: "Byose",
    paidFilter: "Yishyuwe",
    pendingFilter: "Itegereje",
    date: "Itariki",
    group: "Itsinda",
    method: "Uburyo",
    amount: "Amafaranga",
    status: "Imiterere",
    receipt: "Inyemezabwishyu",
    paid: "Yishyuwe",
    pending: "Itegereje",
    emptyHistory: "Nta musanzu uhuye n'ibyo wahisemo.",
    invalidGroup: "Banza uhitemo itsinda mbere yo kwandika umusanzu.",
    invalidAmount: "Andika amafaranga yuzuye arengeje zeru.",
    cashPendingSuccess: "Umusanzu watanzwe mu ntoki wanditswe utegereje kwemezwa n'umuyobozi w'itsinda.",
    demoPendingSuccess: "Umusanzu wanditswe utegereje. Iyi porogaramu y'igerageza ntiyohereza amafaranga.",
    language: "Ururimi",
    themeLight: "Hindura ujye ku mucyo",
    themeDark: "Hindura ujye mu mwijima",
    downloadReceipt: "Manura inyemezabwishyu",
    localData: "Amafaranga asanzwe y'itsinda yuzuzwa mu buryo bwikora.",
    weekly: "Buri cyumweru",
    monthly: "Buri kwezi",
  },
  fr: {
    home: "Accueil",
    groups: "Groupes",
    pay: "Payer",
    track: "Suivi",
    profile: "Profil",
    contributions: "Cotisations",
    overview: "Aperçu de l'épargne",
    welcome: "Bonjour, Aline",
    heroTitle: "Votre épargne progresse.",
    heroDescription: "Chaque cotisation rapproche votre groupe de ses objectifs communs.",
    totalSaved: "Total épargné",
    savedStatus: "Vous prenez une bonne habitude d'épargne.",
    groupsCount: "groupes actifs",
    recordTitle: "Enregistrer une cotisation",
    groupLabel: "Choisir un groupe",
    amountLabel: "Montant (RWF)",
    amountHint: "Le montant habituel est prérempli, mais vous pouvez le modifier.",
    methodLabel: "Mode de paiement",
    mobileMoney: "Mobile Money",
    cash: "Espèces",
    bank: "Banque",
    recordButton: "Enregistrer la cotisation",
    demoNotice: "Démonstration : une cotisation est enregistrée pour cette session. Aucun argent n'est transféré.",
    dueTitle: "Cotisations à venir",
    dueSoon: "Bientôt due",
    overdue: "En retard",
    scheduled: "Prévue",
    dueBy: "Échéance",
    payButton: "Payer",
    historyTitle: "Historique des cotisations",
    all: "Toutes",
    paidFilter: "Payées",
    pendingFilter: "En attente",
    date: "Date",
    group: "Groupe",
    method: "Mode",
    amount: "Montant",
    status: "État",
    receipt: "Reçu",
    paid: "Payée",
    pending: "En attente",
    emptyHistory: "Aucune cotisation ne correspond à ce filtre.",
    invalidGroup: "Choisissez un groupe avant d'enregistrer une cotisation.",
    invalidAmount: "Saisissez un montant entier en RWF supérieur à zéro.",
    cashPendingSuccess: "Cotisation en espèces enregistrée en attente. Un responsable du groupe doit la confirmer.",
    demoPendingSuccess: "Cotisation enregistrée en attente. Cette application de démonstration ne traite pas de paiement.",
    language: "Langue",
    themeLight: "Passer au mode clair",
    themeDark: "Passer au mode sombre",
    downloadReceipt: "Télécharger le reçu",
    localData: "Le montant habituel est prérempli pour ce groupe.",
    weekly: "Chaque semaine",
    monthly: "Chaque mois",
  },
};

const GROUPS: Group[] = [
  { id: "kigali-market", name: "Kigali Market Traders", amount: 5000, frequency: "monthly" },
  { id: "twiteze-imbere", name: "Twiteze Imbere", amount: 10000, frequency: "weekly" },
  { id: "isoko-women", name: "Isoko Women Savings", amount: 15000, frequency: "monthly" },
];

const KINYARWANDA_MONTHS = [
  "Mutarama", "Gashyantare", "Werurwe", "Mata", "Gicurasi", "Kamena",
  "Nyakanga", "Kanama", "Nzeri", "Ukwakira", "Ugushyingo", "Ukuboza",
];

const SAMPLE_CONTRIBUTIONS: Contribution[] = [
  { id: "sample-1", date: "2026-11-22", groupId: "isoko-women", groupName: "Isoko Women Savings", method: "mobile-money", amount: 15000, status: "paid", receiptId: "BL-2026-0104" },
  { id: "sample-2", date: "2026-11-21", groupId: "twiteze-imbere", groupName: "Twiteze Imbere", method: "bank", amount: 10000, status: "paid", receiptId: "BL-2026-0103" },
  { id: "sample-3", date: "2026-11-20", groupId: "kigali-market", groupName: "Kigali Market Traders", method: "cash", amount: 5000, status: "pending", receiptId: "BL-2026-0102" },
  { id: "sample-4", date: "2026-11-14", groupId: "twiteze-imbere", groupName: "Twiteze Imbere", method: "cash", amount: 10000, status: "paid", receiptId: "BL-2026-0101" },
  { id: "sample-5", date: "2026-11-01", groupId: "kigali-market", groupName: "Kigali Market Traders", method: "mobile-money", amount: 5000, status: "paid", receiptId: "BL-2026-0100" },
];

const UPCOMING_DUES: Due[] = [
  { id: "due-1", groupId: "isoko-women", groupName: "Isoko Women Savings", amount: 15000, dueDate: "2026-11-24", status: "overdue" },
  { id: "due-2", groupId: "kigali-market", groupName: "Kigali Market Traders", amount: 5000, dueDate: "2026-11-29", status: "dueSoon" },
  { id: "due-3", groupId: "twiteze-imbere", groupName: "Twiteze Imbere", amount: 10000, dueDate: "2026-12-05", status: "scheduled" },
];

const LOCALES: Record<Language, string> = { rw: "rw-RW", en: "en-RW", fr: "fr-RW" };

function formatDate(date: string, language: Language) {
  const parsedDate = new Date(`${date}T12:00:00`);
  if (language === "rw") {
    return `${parsedDate.getDate()} ${KINYARWANDA_MONTHS[parsedDate.getMonth()]} ${parsedDate.getFullYear()}`;
  }
  return new Intl.DateTimeFormat(LOCALES[language], { day: "numeric", month: "short", year: "numeric" }).format(parsedDate);
}

function methodName(method: PaymentMethod, copy: Copy) {
  if (method === "cash") return copy.cash;
  if (method === "bank") return copy.bank;
  return copy.mobileMoney;
}

function createContribution(group: Group, amount: number, method: PaymentMethod, sequence: number): Contribution {
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  return {
    id: `demo-${now.getTime()}-${sequence}`,
    date,
    groupId: group.id,
    groupName: group.name,
    method,
    amount,
    status: "pending",
    receiptId: `BL-${date.slice(0, 4)}-${now.getTime().toString().slice(-6)}`,
  };
}

export function ContributionsView() {
  const [language, setLanguage] = useState<Language>("en");
  const [theme, setTheme] = useState<Theme>("light");
  const [entries, setEntries] = useState<Contribution[]>(SAMPLE_CONTRIBUTIONS);
  const [selectedGroupId, setSelectedGroupId] = useState(GROUPS[0].id);
  const [amount, setAmount] = useState(String(GROUPS[0].amount));
  const [method, setMethod] = useState<PaymentMethod>("mobile-money");
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const copy = COPY[language];

  const paidEntries = useMemo(() => entries.filter((entry) => entry.status === "paid"), [entries]);
  const totalSaved = sumMoney(paidEntries.map((entry) => String(entry.amount)));
  const visibleEntries = entries
    .filter((entry) => filter === "all" || entry.status === filter)
    .slice()
    .sort((left, right) => right.date.localeCompare(left.date));
  const selectedGroup = GROUPS.find((group) => group.id === selectedGroupId);

  function chooseGroup(groupId: string) {
    const group = GROUPS.find((item) => item.id === groupId);
    setSelectedGroupId(groupId);
    if (group) setAmount(String(group.amount));
    setErrorMessage("");
    setSuccessMessage("");
  }

  function changeLanguage(nextLanguage: Language) {
    setLanguage(nextLanguage);
    document.documentElement.lang = nextLanguage;
  }

  function preparePayment(due: Due) {
    chooseGroup(due.groupId);
    setMethod("mobile-money");
    setSuccessMessage("");
    document.getElementById("record-contribution")?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.requestAnimationFrame(() => document.getElementById("contribution-amount")?.focus());
  }

  function recordContribution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    if (!selectedGroup) {
      setErrorMessage(copy.invalidGroup);
      return;
    }

    const numericAmount = Number(amount);
    if (!Number.isSafeInteger(numericAmount) || numericAmount <= 0) {
      setErrorMessage(copy.invalidAmount);
      return;
    }

    const entry = createContribution(selectedGroup, numericAmount, method, entries.length + 1);
    setEntries((current) => [entry, ...current]);
    setAmount(String(selectedGroup.amount));
    setSuccessMessage(method === "cash" ? copy.cashPendingSuccess : copy.demoPendingSuccess);
  }

  function downloadReceipt(entry: Contribution) {
    const receipt = [
      "BinaLink contribution receipt",
      `Receipt: ${entry.receiptId}`,
      `Date: ${formatDate(entry.date, language)}`,
      `Group: ${entry.groupName}`,
      `Amount: ${formatRwf(entry.amount)}`,
      `Method: ${methodName(entry.method, copy)}`,
      `Status: ${entry.status === "paid" ? copy.paid : copy.pending}`,
      copy.demoNotice,
    ].join("\n");
    const url = URL.createObjectURL(new Blob([receipt], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `binalink-${entry.receiptId}.txt`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const navigation = [
    { label: copy.home, href: "/dashboard", icon: Home },
    { label: copy.groups, href: "/dashboard#groups", icon: Users },
    { label: copy.pay, href: "/contributions", icon: WalletCards, active: true },
    { label: copy.track, href: "/dashboard#activity", icon: Clock3 },
    { label: copy.profile, href: "/profile", icon: UserRound },
  ];

  return (
    <div className={styles.app} data-theme={theme}>
      <aside className={styles.sidebar}>
        <Link className={styles.brand} href="/">
          <span className={styles.brandMark}>b</span>
          <span>BinaLink</span>
        </Link>
        <p className={styles.navCaption}>{copy.overview}</p>
        <nav className={styles.sideNav} aria-label={copy.overview}>
          {navigation.map(({ label, href, icon: Icon, active }) => (
            <Link
              className={`${styles.navLink}${active ? ` ${styles.navActive}` : ""}`}
              href={href}
              key={label}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className={styles.sidebarFooter}>
          <span className={styles.avatar}>AM</span>
          <span className={styles.profileName}><strong>Aline Mukamana</strong><small>Demo member</small></span>
        </div>
      </aside>

      <div className={styles.stage}>
        <header className={styles.header}>
          <div className={styles.headerCopy}>
            <p className={styles.breadcrumb}>{copy.overview} <ChevronRight size={14} aria-hidden="true" /> {copy.contributions}</p>
            <h1>{copy.contributions}</h1>
          </div>
          <div className={styles.headerActions}>
            <label className={styles.languagePicker}>
              <span className={styles.srOnly}>{copy.language}</span>
              <select value={language} aria-label={copy.language} onChange={(event) => changeLanguage(event.target.value as Language)}>
                <option value="en">EN</option>
                <option value="rw">RW</option>
                <option value="fr">FR</option>
              </select>
            </label>
            <button
              className={styles.themeButton}
              type="button"
              onClick={() => setTheme((current) => current === "light" ? "dark" : "light")}
              aria-label={theme === "light" ? copy.themeDark : copy.themeLight}
              title={theme === "light" ? copy.themeDark : copy.themeLight}
            >
              {theme === "light" ? <Moon size={18} aria-hidden="true" /> : <Sun size={18} aria-hidden="true" />}
            </button>
            <span className={styles.avatarSmall} aria-label="Aline Mukamana">AM</span>
          </div>
        </header>

        <main className={styles.main}>
          <section className={styles.hero} aria-labelledby="contributions-title">
            <div className={styles.heroContent}>
              <p className={styles.heroEyebrow}><span className={styles.heroDot} />{copy.welcome}</p>
              <h2 id="contributions-title">{copy.heroTitle}</h2>
              <p className={styles.heroDescription}>{copy.heroDescription}</p>
            </div>
            <div className={styles.savingsSummary}>
              <div>
                <span className={styles.summaryLabel}>{copy.totalSaved}</span>
                <strong className={styles.totalSaved}>{formatRwf(totalSaved)}</strong>
                <span className={styles.summaryNote}>{GROUPS.length} {copy.groupsCount}</span>
              </div>
              <div className={styles.summaryDivider} aria-hidden="true" />
              <div className={styles.savingsMessage}>
                <span className={styles.summaryIcon}><Check size={17} aria-hidden="true" /></span>
                <span>{copy.savedStatus}</span>
              </div>
            </div>
          </section>

          <div className={styles.contentGrid}>
            <div className={styles.topGrid}>
              <section className={`${styles.panel} ${styles.recordPanel}`} id="record-contribution">
                <div className={styles.panelHeading}>
                  <span className={styles.panelIcon}><WalletCards size={18} aria-hidden="true" /></span>
                  <div><h2>{copy.recordTitle}</h2><p>{copy.localData}</p></div>
                </div>
                <form className={styles.recordForm} onSubmit={recordContribution} noValidate>
                  <label className={styles.field}>
                    <span>{copy.groupLabel}</span>
                    <select value={selectedGroupId} onChange={(event) => chooseGroup(event.target.value)} required>
                      {GROUPS.map((group) => (
                        <option key={group.id} value={group.id}>{group.name}</option>
                      ))}
                    </select>
                    {selectedGroup && <small>{selectedGroup.frequency === "weekly" ? copy.weekly : copy.monthly}: {formatRwf(selectedGroup.amount)}</small>}
                  </label>

                  <label className={styles.field}>
                    <span>{copy.amountLabel}</span>
                    <div className={styles.amountField}>
                      <span aria-hidden="true">RWF</span>
                      <input
                        id="contribution-amount"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        step="1"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value)}
                        aria-describedby="amount-help"
                        required
                      />
                    </div>
                    <small id="amount-help">{copy.amountHint}</small>
                  </label>

                  <fieldset className={styles.paymentField}>
                    <legend>{copy.methodLabel}</legend>
                    <div className={styles.methodGrid}>
                      {([
                        { value: "mobile-money", label: copy.mobileMoney, icon: Smartphone },
                        { value: "cash", label: copy.cash, icon: Banknote },
                        { value: "bank", label: copy.bank, icon: Landmark },
                      ] as const).map(({ value, label, icon: Icon }) => (
                        <label className={`${styles.methodOption}${method === value ? ` ${styles.methodSelected}` : ""}`} key={value}>
                          <input type="radio" name="payment-method" value={value} checked={method === value} onChange={() => setMethod(value)} />
                          <Icon size={17} aria-hidden="true" />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>

                  {errorMessage && <p className={styles.formError} role="alert">{errorMessage}</p>}
                  {successMessage && <p className={styles.formSuccess} role="status">{successMessage}</p>}
                  <p className={styles.demoNotice}><span aria-hidden="true">i</span>{copy.demoNotice}</p>
                  <button className={styles.recordButton} type="submit">{copy.recordButton}<ChevronRight size={17} aria-hidden="true" /></button>
                </form>
              </section>

              <section className={`${styles.panel} ${styles.duePanel}`}>
                <div className={styles.panelHeading}>
                  <span className={`${styles.panelIcon} ${styles.calendarIcon}`}><CalendarDays size={18} aria-hidden="true" /></span>
                  <div><h2>{copy.dueTitle}</h2></div>
                </div>
                <div className={styles.dueList}>
                  {UPCOMING_DUES.map((due) => (
                    <article className={styles.dueRow} key={due.id}>
                      <div className={styles.dueDateIcon}><CalendarDays size={17} aria-hidden="true" /></div>
                      <div className={styles.dueDetails}>
                        <div className={styles.dueTitleRow}>
                          <h3>{due.groupName}</h3>
                          <span className={`${styles.badge} ${styles[`badge_${due.status}`]}`}>
                            {due.status === "overdue" ? copy.overdue : due.status === "dueSoon" ? copy.dueSoon : copy.scheduled}
                          </span>
                        </div>
                        <div className={styles.dueMeta}>
                          <span>{copy.dueBy} {formatDate(due.dueDate, language)}</span>
                          <strong>{formatRwf(due.amount)}</strong>
                        </div>
                      </div>
                      <button className={styles.payButton} type="button" onClick={() => preparePayment(due)}>{copy.payButton}</button>
                    </article>
                  ))}
                </div>
              </section>
            </div>

            <section className={`${styles.panel} ${styles.historyPanel}`}>
              <div className={styles.historyHeading}>
                <div className={styles.panelHeading}>
                  <span className={`${styles.panelIcon} ${styles.historyIcon}`}><Clock3 size={18} aria-hidden="true" /></span>
                  <div><h2>{copy.historyTitle}</h2><p>{entries.length} {copy.contributions.toLowerCase()}</p></div>
                </div>
                <div className={styles.filters} role="group" aria-label={copy.historyTitle}>
                  {([
                    ["all", copy.all],
                    ["paid", copy.paidFilter],
                    ["pending", copy.pendingFilter],
                  ] as const).map(([value, label]) => (
                    <button
                      className={`${styles.filterButton}${filter === value ? ` ${styles.filterActive}` : ""}`}
                      key={value}
                      type="button"
                      aria-pressed={filter === value}
                      onClick={() => setFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {visibleEntries.length ? (
                <div className={styles.tableWrap}>
                  <table className={styles.historyTable}>
                    <thead>
                      <tr><th scope="col">{copy.date}</th><th scope="col">{copy.group}</th><th scope="col">{copy.method}</th><th scope="col">{copy.amount}</th><th scope="col">{copy.status}</th><th scope="col">{copy.receipt}</th></tr>
                    </thead>
                    <tbody>
                      {visibleEntries.map((entry) => (
                        <tr key={entry.id}>
                          <td data-label={copy.date}>{formatDate(entry.date, language)}</td>
                          <td data-label={copy.group}><strong>{entry.groupName}</strong></td>
                          <td data-label={copy.method}>{methodName(entry.method, copy)}</td>
                          <td data-label={copy.amount} className={styles.tableAmount}>{formatRwf(entry.amount)}</td>
                          <td data-label={copy.status}><span className={`${styles.badge} ${entry.status === "paid" ? styles.badge_paid : styles.badge_pending}`}>{entry.status === "paid" ? copy.paid : copy.pending}</span></td>
                          <td data-label={copy.receipt}>
                            <button className={styles.receiptButton} type="button" onClick={() => downloadReceipt(entry)} aria-label={`${copy.downloadReceipt}: ${entry.receiptId}`}>
                              {entry.receiptId}<ChevronRight size={14} aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className={styles.emptyState}><WalletCards size={22} aria-hidden="true" /><p>{copy.emptyHistory}</p></div>
              )}
            </section>
          </div>
        </main>

        <footer className={styles.footer}><span><Check size={14} aria-hidden="true" /> {copy.demoNotice}</span></footer>
      </div>

      <nav className={styles.bottomNav} aria-label={copy.overview}>
        {navigation.map(({ label, href, icon: Icon, active }) => (
          <Link className={`${styles.bottomNavLink}${active ? ` ${styles.bottomNavActive}` : ""}`} href={href} key={label} aria-current={active ? "page" : undefined}>
            <Icon size={19} aria-hidden="true" /><span>{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
