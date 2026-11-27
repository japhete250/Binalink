"use client";

import { ArrowLeft, ArrowRight, Check, Globe2, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { type Language, translate } from "@/i18n/translations";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function InviteAcceptance({ token, groupName, groupDescription, expiresAt, status, isAlreadyMember }: {
  token: string;
  groupName: string;
  groupDescription: string;
  expiresAt?: string;
  status: "PENDING" | "ACCEPTED" | "EXPIRED" | "UNAVAILABLE";
  isAlreadyMember: boolean;
}) {
  const [language, setLanguage] = useState<Language>("rw");
  const [error, setError] = useState("");
  const [isAccepting, setIsAccepting] = useState(false);
  const [resolvedStatus, setResolvedStatus] = useState(status);
  const router = useRouter();
  const t = translate(language);
  const expired = resolvedStatus === "EXPIRED";
  const unavailable = resolvedStatus === "UNAVAILABLE";
  const accepted = resolvedStatus === "ACCEPTED";

  useEffect(() => {
    if (status !== "PENDING" || !expiresAt) return;

    const expiresIn = Date.parse(expiresAt) - Date.now();
    const timeout = window.setTimeout(() => setResolvedStatus("EXPIRED"), Math.max(0, expiresIn));
    return () => window.clearTimeout(timeout);
  }, [expiresAt, status]);

  async function acceptInvitation() {
    setError("");
    setIsAccepting(true);
    try {
      const { error: acceptError } = await createSupabaseBrowserClient().rpc("accept_group_invitation", { p_token: token });
      if (acceptError) {
        console.error("Group invitation acceptance failed", acceptError);
        const message = acceptError.message.toLowerCase();
        if (message.includes("belongs to another account")) {
          setError(t.invitationWrongAccount);
        } else if (message.includes("membership request or membership already exists")) {
          setResolvedStatus("ACCEPTED");
          setError(t.invitationAlreadyRequested);
        } else if (message.includes("unavailable or has expired")) {
          setResolvedStatus("EXPIRED");
          setError(t.invitationExpired);
        } else {
          setError(t.invitationAcceptFailed);
        }
        return;
      }
      setResolvedStatus("ACCEPTED");
      router.refresh();
    } catch (caughtError) {
      console.error("Group invitation acceptance failed", caughtError);
      setError(t.invitationAcceptFailed);
    } finally {
      setIsAccepting(false);
    }
  }

  function changeLanguage(nextLanguage: Language) {
    setLanguage(nextLanguage);
    document.documentElement.lang = nextLanguage;
  }

  return (
    <main className="profile-page">
      <header className="profile-header">
        <Link className="brand" href="/"><span className="brand-mark light">b</span><span>{t.brand}</span></Link>
        <div className="nav-right"><label className="language-control"><span className="sr-only">{t.language}</span><Globe2 size={15} aria-hidden="true" /><select className="language-select" aria-label={t.language} value={language} onChange={(event) => changeLanguage(event.target.value as Language)}><option value="rw">Kinyarwanda</option><option value="en">English</option><option value="fr">Français</option></select></label></div>
      </header>
      <section className="invite-page-main">
        <div className="invite-page-mark"><Users size={27} aria-hidden="true" /></div>
        <div className="section-topline">{t.brand}</div>
        <h1>{unavailable ? t.invitationUnavailable : expired ? t.invitationExpired : accepted ? t.invitationAccepted : t.invitePageTitle}</h1>
        {!unavailable && !expired && <>
          <div className="invite-group-name">{groupName}</div>
          {groupDescription && <p className="invite-group-description">{groupDescription}</p>}
          {accepted ? <p className="invite-pending-message"><Check size={17} aria-hidden="true" />{isAlreadyMember ? t.invitationAlreadyMember : t.invitationPending}</p> : <p>{t.invitePageDescription}</p>}
          {!accepted && <p className="invite-group-description">{t.invitationIdentityHint}</p>}
        </>}
        {expired && <p>{t.invitationExpired}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {resolvedStatus === "PENDING" && <button className="button-primary invite-accept-button" type="button" disabled={isAccepting} onClick={acceptInvitation}>{isAccepting ? t.acceptingInvitation : t.acceptInvitation}<ArrowRight size={17} aria-hidden="true" /></button>}
        <Link className="invite-back-link" href="/dashboard"><ArrowLeft size={15} aria-hidden="true" />{t.dashboard}</Link>
      </section>
    </main>
  );
}