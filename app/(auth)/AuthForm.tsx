"use client";

import Link from "next/link";
import { useActionState, useTransition } from "react";
import { demoLogin, login, signup, type FormState } from "@/server/actions/auth";
import { t } from "@/i18n";

export function AuthForm({ mode, next, demo }: { mode: "login" | "signup"; next?: string; demo?: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(mode === "login" ? login : signup, {});
  const [demoBusy, startDemo] = useTransition();
  const busy = pending || demoBusy;
  const isLogin = mode === "login";
  return (
    <form className="form" action={action} noValidate>
      <h1>{isLogin ? t("Intră în cont", "Sign in") : t("Creează cont", "Create account")}</h1>
      <p className="lead">{t("Vânzările, taxele și deconturile tuturor evenimentelor tale, într-un singur loc.", "Sales, taxes and settlements for all your events, in one place.")}</p>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {!isLogin ? (
        <div className="fld">
          <label htmlFor="nm">{t("Nume", "Name")}</label>
          <input className="in" id="nm" name="name" autoComplete="name" defaultValue={state.values?.name} required />
        </div>
      ) : null}
      <div className="fld">
        <label htmlFor="em">Email</label>
        <input className="in" id="em" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} required />
      </div>
      <div className="fld">
        <label htmlFor="pw">{t("Parolă", "Password")}</label>
        <input className="in" id="pw" name="password" type="password" autoComplete={isLogin ? "current-password" : "new-password"} required minLength={isLogin ? undefined : 8} />
      </div>
      {state.error ? <p className="err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={busy} aria-busy={pending}>
        {pending ? <span className="spin" aria-hidden="true" /> : null}
        {pending ? (isLogin ? t("Se verifică…", "Signing in…") : t("Se creează contul…", "Creating account…"))
          : isLogin ? t("Intră în cont", "Sign in") : t("Creează cont", "Create account")}
      </button>
      {demo ? (
        <>
          <div className="or">{t("sau", "or")}</div>
          <button className="btn ghost" type="button" disabled={busy} aria-busy={demoBusy} onClick={() => startDemo(async () => { await demoLogin(); })}>
            {demoBusy ? <><span className="spin" aria-hidden="true" />{t("Se încarcă demo-ul…", "Loading the demo…")}</> : t("Vezi demo", "View demo")}
          </button>
        </>
      ) : null}
      <p className="sm">
        {isLogin
          ? <>{t("Nu ai cont?", "No account yet?")} <Link href="/inregistrare">{t("Creează un cont", "Create one")}</Link></>
          : <>{t("Ai deja cont?", "Already have an account?")} <Link href="/login">{t("Intră în cont", "Sign in")}</Link></>}
      </p>
    </form>
  );
}
