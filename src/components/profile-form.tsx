"use client";

import { ArrowLeft, Check, Save } from "lucide-react";
import { type FormEvent, useState } from "react";
import { type Language, translate } from "@/i18n/translations";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type ProfileFormProps = {
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  isActive: boolean;
};

export function ProfileForm({ userId, fullName: initialName, email: initialEmail, phone, role, isActive }: ProfileFormProps) {
  const [language, setLanguage] = useState<Language>("rw");
  const [fullName, setFullName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const t = translate(language);

  function roleName() {
    if (role === "ADMIN") return t.roleAdmin;
    if (role === "GROUP_LEADER") return t.roleLeader;
    return t.roleMember;
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (!fullName.trim()) {
      setError(t.validName);
      return;
    }

    setIsSaving(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const normalizedEmail = email.trim().toLowerCase();
      const previousEmail = initialEmail.trim().toLowerCase();
      let verificationRequested = false;
      if (normalizedEmail !== previousEmail) {
        if (!normalizedEmail) {
          setError(t.emailCannotClear);
          return;
        }
        const { error: emailError } = await supabase.auth.updateUser({ email: normalizedEmail });
        if (emailError) {
          setError(t.saveFailed);
          return;
        }
        verificationRequested = true;
      }

      const { error: updateError } = await supabase.from("users").update({ full_name: fullName.trim() }).eq("id", userId);
      if (updateError) setError(t.saveFailed);
      else setSuccess(verificationRequested ? t.emailVerificationSent : t.saveSuccess);
    } catch {
      setError(t.saveFailed);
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
          <label className="language-control"><span className="sr-only">{t.language}</span><select className="language-select" aria-label={t.language} value={language} onChange={(event) => changeLanguage(event.target.value as Language)}><option value="rw">Kinyarwanda</option><option value="en">English</option><option value="fr">Français</option></select></label>
          <a className="button-outline" href="/dashboard"><ArrowLeft size={16} aria-hidden="true" />{t.dashboard}</a>
        </div>
      </header>
      <section className="profile-main">
        <h1>{t.profileTitle}</h1><p>{t.profileDescription}</p>
        <form className="profile-form" onSubmit={saveProfile}>
          <label className="profile-field"><span>{t.nameLabel}</span><input className="text-field" autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label>
          <label className="profile-field"><span>{t.emailLabel} <span className="form-hint">({t.emailOptional})</span></span><input className="text-field" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <div className="profile-field"><span>{t.phoneLabel}</span><div className="read-only-field"><span>{phone}</span><span className="profile-role">{t.secureNote}</span></div></div>
          <div className="profile-field"><span>{t.globalRole}</span><div className="read-only-field"><span>{roleName()}</span></div></div>
          <div className="profile-field"><span>{t.accountStatus}</span><div className="read-only-field"><span className={`status-badge${isActive ? " active" : " late"}`}>{isActive ? t.active : t.suspended}</span></div></div>
          <button className="button-primary profile-submit" type="submit" disabled={isSaving}>{isSaving ? t.saving : t.saveProfile}<Save size={16} aria-hidden="true" /></button>
          {error && <p className="form-error" role="alert">{error}</p>}
          {success && <p className="form-success" role="status"><Check size={15} aria-hidden="true" />{success}</p>}
        </form>
      </section>
    </main>
  );
}