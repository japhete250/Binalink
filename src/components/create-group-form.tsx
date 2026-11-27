"use client";

import { ArrowLeft, ArrowRight, Check, Globe2, LogOut, UserRound, Users } from "lucide-react";
import { type FormEvent, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type Language, translate } from "@/i18n/translations";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

function isPositiveDecimal(value: string, decimalPlaces: number): boolean {
  const pattern = new RegExp(`^(?:0|[1-9]\\d*)(?:\\.\\d{1,${decimalPlaces}})?$`);
  return pattern.test(value) && /[1-9]/.test(value);
}

function dateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getClientToday(): string {
  return dateInputValue(new Date());
}

function subscribeToDateChanges(): () => void {
  return () => {};
}

export function CreateGroupForm() {
  const [language, setLanguage] = useState<Language>("rw");
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [groupType, setGroupType] = useState("BOTH");
  const [amount, setAmount] = useState("");
  const [frequency, setFrequency] = useState("MONTHLY");
  const [startDate, setStartDate] = useState<string | null>(null);
  const [endDate, setEndDate] = useState("");
  const [lateFee, setLateFee] = useState("0");
  const [graceDays, setGraceDays] = useState("7");
  const [maxLoanMultiple, setMaxLoanMultiple] = useState("3");
  const [interestRate, setInterestRate] = useState("0");
  const [error, setError] = useState("");
  const [accountError, setAccountError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const router = useRouter();
  const t = translate(language);
  const today = useSyncExternalStore(subscribeToDateChanges, getClientToday, () => "");
  const selectedStartDate = startDate ?? today;

  function validateBasics(): boolean {
    if (name.trim().length < 3 || name.trim().length > 80) {
      setError(t.groupNameError);
      return false;
    }
    if (!isPositiveDecimal(amount, 2)) {
      setError(t.amountError);
      return false;
    }
    if (description.length > 500) {
      setError(t.groupCreateFailed);
      return false;
    }
    setError("");
    return true;
  }

  function continueToRules() {
    if (validateBasics()) setStep(2);
  }

  async function signOut() {
    setAccountError("");
    setIsSigningOut(true);
    try {
      const { error: signOutError } = await createSupabaseBrowserClient().auth.signOut();
      if (signOutError) throw signOutError;
      router.replace("/");
      router.refresh();
    } catch (caughtError) {
      console.error("Supabase sign-out failed", caughtError);
      setAccountError(t.signOutFailed);
    } finally {
      setIsSigningOut(false);
    }
  }

  async function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (!validateBasics()) {
      setStep(1);
      return;
    }
    if (!today || !selectedStartDate || selectedStartDate < today || (endDate && endDate < selectedStartDate) || !/^\d+$/.test(graceDays)) {
      setError(t.dateError);
      return;
    }
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(lateFee) || !isPositiveDecimal(maxLoanMultiple, 4) || !/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(interestRate)) {
      setError(t.groupCreateFailed);
      return;
    }

    setIsSaving(true);
    try {
      const { data, error: createError } = await createSupabaseBrowserClient().rpc("create_savings_group", {
        p_name: name.trim(),
        p_description: description.trim(),
        p_group_type: groupType,
        p_contribution_amount: amount,
        p_contribution_frequency: frequency,
        p_start_date: selectedStartDate,
        p_end_date: endDate || null,
        p_late_fee_amount: lateFee,
        p_grace_period_days: Number.parseInt(graceDays, 10),
        p_max_loan_multiple: maxLoanMultiple,
        p_default_interest_rate: interestRate,
        p_payout_order_rule: "leader_scheduled",
        p_other_rules: {},
      });
      if (createError || typeof data !== "string") throw createError ?? new Error("Group creation returned no id");
      router.push(`/groups/${data}`);
      router.refresh();
    } catch {
      setError(t.groupCreateFailed);
    } finally {
      setIsSaving(false);
    }
  }

  function changeLanguage(nextLanguage: Language) {
    setLanguage(nextLanguage);
    document.documentElement.lang = nextLanguage;
  }

  return (
    <main className="profile-page">
      <header className="profile-header">
        <a className="brand" href="/dashboard"><span className="brand-mark light">b</span><span>{t.brand}</span></a>
        <div className="nav-right">
          <label className="language-control"><span className="sr-only">{t.language}</span><Globe2 size={15} aria-hidden="true" /><select className="language-select" aria-label={t.language} value={language} onChange={(event) => changeLanguage(event.target.value as Language)}><option value="rw">Kinyarwanda</option><option value="en">English</option><option value="fr">Français</option></select></label>
          <a className="button-outline" href="/dashboard"><ArrowLeft size={16} aria-hidden="true" />{t.dashboard}</a>
          <Link className="button-outline" href="/profile"><UserRound size={16} aria-hidden="true" />{t.profile}</Link>
          <button className="button-outline" type="button" onClick={signOut} disabled={isSigningOut} aria-busy={isSigningOut}><LogOut size={16} aria-hidden="true" />{t.signOut}</button>
        </div>
      </header>
      {accountError && <p className="form-error" role="alert">{accountError}</p>}
      <section className="wizard-main">
        <div className="wizard-heading"><span className="section-topline"><Users size={15} aria-hidden="true" />{t.createGroup}</span><h1>{t.groupWizardTitle}</h1></div>
        <ol className="wizard-progress" aria-label={t.groupWizardTitle}>
          <li aria-current={step === 1 ? "step" : undefined} className={step === 1 ? "active" : "complete"}><span>{step > 1 ? <Check size={16} /> : "1"}</span>{t.wizardBasics}</li>
          <li aria-current={step === 2 ? "step" : undefined} className={step === 2 ? "active" : ""}><span>2</span>{t.wizardRules}</li>
        </ol>
        <form className="wizard-form" onSubmit={createGroup}>
          {step === 1 ? <div className="wizard-fields">
            <label className="profile-field"><span>{t.groupName}</span><input className="text-field" maxLength={80} autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} placeholder={t.groupNamePlaceholder} required /></label>
            <label className="profile-field"><span>{t.groupDescription}</span><textarea className="text-field text-area" rows={3} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={t.groupDescriptionPlaceholder} /></label>
            <div className="wizard-two-fields">
              <label className="profile-field"><span>{t.groupType}</span><select className="text-field" value={groupType} onChange={(event) => setGroupType(event.target.value)}><option value="ROTATING">{t.rotating}</option><option value="SAVINGS_LOANS">{t.savingsLoans}</option><option value="BOTH">{t.both}</option></select></label>
              <label className="profile-field"><span>{t.frequency}</span><select className="text-field" value={frequency} onChange={(event) => setFrequency(event.target.value)}><option value="WEEKLY">{t.weekly}</option><option value="BIWEEKLY">{t.biweekly}</option><option value="MONTHLY">{t.monthly}</option></select></label>
            </div>
            <label className="profile-field"><span>{t.contributionAmount} (RWF)</span><input className="text-field" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="10,000" required /></label>
          </div> : <div className="wizard-fields">
            <div className="wizard-two-fields">
              <label className="profile-field"><span>{t.startDate}</span><input className="text-field" type="date" min={today} value={selectedStartDate} onChange={(event) => setStartDate(event.target.value)} required /></label>
              <label className="profile-field"><span>{t.endDate} <span className="form-hint">({t.optional})</span></span><input className="text-field" type="date" min={selectedStartDate} value={endDate} onChange={(event) => setEndDate(event.target.value)} /></label>
            </div>
            <div className="wizard-two-fields">
              <label className="profile-field"><span>{t.lateFee} (RWF)</span><input className="text-field" inputMode="decimal" value={lateFee} onChange={(event) => setLateFee(event.target.value)} /></label>
              <label className="profile-field"><span>{t.graceDays}</span><input className="text-field" type="number" min="0" max="365" step="1" value={graceDays} onChange={(event) => setGraceDays(event.target.value)} /></label>
            </div>
            <div className="wizard-two-fields">
              <label className="profile-field"><span>{t.maxLoanMultiple}</span><input className="text-field" inputMode="decimal" value={maxLoanMultiple} onChange={(event) => setMaxLoanMultiple(event.target.value)} /></label>
              <label className="profile-field"><span>{t.interestRate}</span><input className="text-field" inputMode="decimal" value={interestRate} onChange={(event) => setInterestRate(event.target.value)} /></label>
            </div>
            <label className="profile-field"><span>{t.payoutRule}</span><select className="text-field" value="leader_scheduled" disabled><option value="leader_scheduled">{t.leaderScheduled}</option></select></label>
          </div>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="wizard-actions">
            {step === 2 && <button className="button-outline" type="button" onClick={() => { setStep(1); setError(""); }}><ArrowLeft size={16} aria-hidden="true" />{t.backStep}</button>}
            {step === 1 ? <button className="button-primary" type="button" onClick={continueToRules}>{t.next}<ArrowRight size={16} aria-hidden="true" /></button> : <button className="button-primary" type="submit" disabled={isSaving}>{isSaving ? t.creatingGroup : t.submitCreateGroup}<ArrowRight size={16} aria-hidden="true" /></button>}
          </div>
        </form>
      </section>
    </main>
  );
}