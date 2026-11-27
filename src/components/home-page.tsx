"use client";

import { ArrowDown, ArrowRight, Bot, ChartNoAxesCombined, Check, CircleDollarSign, Globe2, HandCoins, HeartHandshake, LockKeyhole, ShieldCheck, Sparkles, Users } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { type Language, translate } from "@/i18n/translations";
import { createSupabaseBrowserClient, hasSupabaseConfig } from "@/lib/supabase/client";

export function BinaLinkHome() {
  const [language, setLanguage] = useState<Language>("rw");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const t = translate(language);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");

    if (!hasSupabaseConfig()) {
      setError(t.configMissing);
      return;
    }

    if (mode === "signup" && !fullName.trim()) {
      setError(t.validName);
      return;
    }
    if (mode === "signup" && password.length < 8) {
      setError(t.passwordTooShort);
      return;
    }

    setIsLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      if (mode === "signup") {
        const invitationToken = new URLSearchParams(window.location.search).get("invite");
        const redirectPath = invitationToken
          ? `/invite/${encodeURIComponent(invitationToken)}`
          : "/dashboard";
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim().toLowerCase(),
          password,
          options: {
            data: { full_name: fullName.trim() },
            emailRedirectTo: `${window.location.origin}${redirectPath}`,
          },
        });
        if (authError) throw authError;
        if (!data.session) {
          setNotice(t.signupEmailNotice);
          return;
        }
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim().toLowerCase(),
          password,
        });
        if (authError) throw authError;
      }

      const invitationToken = new URLSearchParams(window.location.search).get("invite");
      router.push(invitationToken ? `/invite/${encodeURIComponent(invitationToken)}` : "/dashboard");
      router.refresh();
    } catch (caughtError) {
      console.error("Supabase email/password authentication failed", caughtError);
      const message = caughtError instanceof Error ? caughtError.message.toLowerCase() : "";
      const code =
        typeof caughtError === "object" &&
        caughtError !== null &&
        "code" in caughtError &&
        typeof caughtError.code === "string"
          ? caughtError.code.toLowerCase()
          : "";
      const status =
        typeof caughtError === "object" &&
        caughtError !== null &&
        "status" in caughtError &&
        typeof caughtError.status === "number"
          ? caughtError.status
          : 0;
      if (message.includes("invalid api key") || code === "invalid_api_key") {
        setError(t.authInvalidApiKey);
      } else if (mode === "signup" && (message.includes("user already registered") || code === "user_already_exists")) {
        setMode("signin");
        setError(t.authAccountExists);
      } else if (
        mode === "signup" &&
        (
          message.includes("database error saving new user") ||
          message.includes("verified phone number is required") ||
          code === "unexpected_failure" ||
          status >= 500
        )
      ) {
        setError(t.authDatabaseSetupError);
      } else if (mode === "signup" && (message.includes("signup is disabled") || code === "signup_disabled")) {
        setError(t.authSignupDisabled);
      } else if (mode === "signup" && (message.includes("redirect") || code.includes("redirect"))) {
        setError(t.authRedirectNotAllowed);
      } else if (
        mode === "signup" &&
        (message.includes("rate limit") || code.includes("rate_limit") || status === 429)
      ) {
        setError(t.authRateLimited);
      } else if (
        mode === "signup" &&
        (message.includes("confirmation email") || message.includes("sending email") || code === "email_send_failed")
      ) {
        setError(t.authEmailDeliveryFailed);
      } else if (mode === "signup" && (message.includes("password") || code === "weak_password")) {
        setError(t.authPasswordRejected);
      } else {
        const diagnostic = code || (status ? `HTTP ${status}` : "");
        setError(
          mode === "signup"
            ? diagnostic ? `${t.signUpFailed} (${diagnostic})` : t.signUpFailed
            : t.signInFailed,
        );
      }
    } finally {
      setIsLoading(false);
    }
  }

  function changeLanguage(nextLanguage: Language) {
    setLanguage(nextLanguage);
    document.documentElement.lang = nextLanguage;
  }

  return (
    <main>
      <header className="site-header">
        <a className="brand" href="#home" aria-label={t.brand}><span className="brand-mark">b</span><span>{t.brand}</span></a>
        <nav className="site-nav" aria-label={t.brand}>
          <a href="#how-it-works">{t.navHow}</a><a href="#benefits">{t.navBenefits}</a><a href="#ai">{t.navAi}</a>
        </nav>
        <div className="nav-right">
          <label className="language-control">
            <span className="sr-only">{t.language}</span><Globe2 aria-hidden="true" size={15} />
            <select className="language-select" value={language} onChange={(event) => changeLanguage(event.target.value as Language)}>
              <option value="rw">Kinyarwanda</option><option value="en">English</option><option value="fr">Français</option>
            </select>
          </label>
          <a className="nav-login" href="#sign-in">{t.navLogin}</a>
        </div>
      </header>

      <section className="hero" id="home">
        <div className="hero-copy">
          <div className="eyebrow"><Sparkles size={15} aria-hidden="true" />{t.heroEyebrow}</div>
          <h1>{t.heroLineOne}<br /><span>{t.heroLineTwo}</span></h1>
          <p>{t.heroDescription}</p>
          <div className="hero-actions">
            <a className="button-primary" href="#sign-in">{t.getStarted}<ArrowRight size={17} aria-hidden="true" /></a>
            <a className="button-quiet" href="#how-it-works">{t.seeHow}<ArrowDown size={16} aria-hidden="true" /></a>
          </div>
          <div className="hero-footnote"><ShieldCheck size={17} aria-hidden="true" />{t.protectedBy}</div>
        </div>
        <div className="hero-photo">
          <Image src="https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1100&q=85" alt={t.photoAlt} width={1100} height={733} loading="eager" unoptimized />
          <div className="hero-photo-note"><div className="photo-icon"><HeartHandshake size={20} aria-hidden="true" /></div><div><strong>{t.photoTitle}</strong><span>{t.photoSubtitle}</span></div></div>
        </div>
        <div className="hero-metrics"><span><strong>{t.heroMetricTrusted}</strong>{t.heroMetricTrustedLabel}</span><span><strong>{t.heroMetricSecure}</strong>{t.heroMetricSecureLabel}</span></div>
      </section>

      <div className="trust-strip"><ShieldCheck size={18} aria-hidden="true" />{t.trustLine}</div>

      <section className="content-section" id="how-it-works">
        <div className="section-topline">{t.howEyebrow}</div><h2 className="section-heading">{t.howTitle}</h2><p className="section-lead">{t.howLead}</p>
        <div className="step-grid">
          <article className="step-item"><span className="step-number">01</span><h3>{t.stepOneTitle}</h3><p>{t.stepOneText}</p></article>
          <article className="step-item"><span className="step-number">02</span><h3>{t.stepTwoTitle}</h3><p>{t.stepTwoText}</p></article>
          <article className="step-item"><span className="step-number">03</span><h3>{t.stepThreeTitle}</h3><p>{t.stepThreeText}</p></article>
        </div>
      </section>

      <section className="content-section white" id="benefits">
        <div className="section-topline">{t.benefitsEyebrow}</div><h2 className="section-heading">{t.benefitsTitle}</h2><p className="section-lead">{t.benefitsLead}</p>
        <div className="feature-grid">
          <article className="feature-item"><div className="feature-icon"><CircleDollarSign size={21} aria-hidden="true" /></div><h3>{t.featureSavings}</h3><p>{t.featureSavingsText}</p></article>
          <article className="feature-item"><div className="feature-icon"><HandCoins size={21} aria-hidden="true" /></div><h3>{t.featureLoans}</h3><p>{t.featureLoansText}</p></article>
          <article className="feature-item"><div className="feature-icon"><Users size={21} aria-hidden="true" /></div><h3>{t.featurePayout}</h3><p>{t.featurePayoutText}</p></article>
        </div>
      </section>

      <section className="content-section ai-preview" id="ai">
        <div className="ai-preview-copy">
          <div className="section-topline">{t.aiEyebrow}</div>
          <h2 className="section-heading">{t.aiTitle}</h2>
          <p className="section-lead">{t.aiDescription}</p>
          <div className="ai-preview-actions">
            <a className="button-primary" href="#sign-in">{t.aiGetStarted}<ArrowRight size={16} aria-hidden="true" /></a>
          </div>
        </div>
        <div className="ai-preview-cards" aria-label={t.aiEyebrow}>
          <article><span className="ai-card-icon"><ChartNoAxesCombined size={20} aria-hidden="true" /></span><div><strong>{t.aiInsightTitle}</strong><p>{t.aiInsightText}</p></div></article>
          <article><span className="ai-card-icon"><Bot size={20} aria-hidden="true" /></span><div><strong>{t.aiAssistantTitle}</strong><p>{t.aiAssistantText}</p></div></article>
        </div>
      </section>

      <section className="content-section" id="sign-in">
        <div className="auth-section">
          <div className="auth-copy">
            <div className="section-topline">{t.authEyebrow}</div><h2 className="auth-heading">{t.authTitle}</h2><p>{t.authDescription}</p>
            <div className="auth-points"><span><Check size={17} aria-hidden="true" />{t.authPointOne}</span><span><Check size={17} aria-hidden="true" />{t.authPointTwo}</span><span><Check size={17} aria-hidden="true" />{t.authPointThree}</span></div>
          </div>
          <div className="auth-card">
            <h3>{t.authCardTitle}</h3><p className="auth-subtitle">{t.authCardSubtitle}</p>
            <div className="auth-tabs" role="group" aria-label={t.authCardTitle}>
              <button type="button" aria-pressed={mode === "signin"} onClick={() => { setMode("signin"); setError(""); setNotice(""); }}>{t.signIn}</button>
              <button type="button" aria-pressed={mode === "signup"} onClick={() => { setMode("signup"); setError(""); setNotice(""); }}>{t.signUp}</button>
            </div>
            <form onSubmit={handleSubmit}>
              {mode === "signup" && <><label className="field-label" htmlFor="full-name">{t.nameLabel}</label><input className="text-field" id="full-name" autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder={t.namePlaceholder} required /></>}
              <label className="field-label" htmlFor="auth-email">{t.emailLabel}</label>
              <input className="text-field" id="auth-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={t.emailPlaceholder} required />
              <label className="field-label" htmlFor="auth-password">{t.passwordLabel}</label>
              <input className="text-field" id="auth-password" type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} minLength={mode === "signup" ? 8 : undefined} required />
              {mode === "signup" && <p className="form-hint">{t.passwordHint}</p>}
              <button className="button-primary form-submit" type="submit" disabled={isLoading}>{isLoading ? t.working : mode === "signup" ? t.signUp : t.signIn}<ArrowRight size={16} aria-hidden="true" /></button>
              {error && <p className="form-error" role="alert">{error}</p>}{notice && <p className="form-success" role="status">{notice}</p>}
            </form>
            <div className="privacy-note"><LockKeyhole size={14} aria-hidden="true" />{t.authPasswordNote}</div>
          </div>
        </div>
      </section>

      <footer className="site-footer"><a className="brand" href="#home"><span className="brand-mark">b</span><span>{t.brand}</span></a><span>{t.tagline}</span><span>{t.footerText}</span></footer>
    </main>
  );
}