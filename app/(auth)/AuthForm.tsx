"use client";

import Link from "next/link";
import { useActionState } from "react";
import { demoLogin, login, signup, type FormState } from "@/server/actions/auth";

export function AuthForm({ mode, next, demo }: { mode: "login" | "signup"; next?: string; demo?: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(mode === "login" ? login : signup, {});
  const isLogin = mode === "login";
  return (
    <form className="form" action={action} noValidate>
      <h1>{isLogin ? "Intră în cont" : "Creează cont"}</h1>
      <p className="lead">Vânzările, taxele și deconturile tuturor evenimentelor tale, într-un singur loc.</p>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      {!isLogin ? (
        <div className="fld">
          <label htmlFor="nm">Nume</label>
          <input className="in" id="nm" name="name" autoComplete="name" defaultValue={state.values?.name} required />
        </div>
      ) : null}
      <div className="fld">
        <label htmlFor="em">Email</label>
        <input className="in" id="em" name="email" type="email" autoComplete="email" defaultValue={state.values?.email} required />
      </div>
      <div className="fld">
        <label htmlFor="pw">Parolă</label>
        <input className="in" id="pw" name="password" type="password" autoComplete={isLogin ? "current-password" : "new-password"} required minLength={isLogin ? undefined : 8} />
      </div>
      {state.error ? <p className="err" role="alert">{state.error}</p> : null}
      <button className="btn" type="submit" disabled={pending}>
        {pending ? (isLogin ? "Se verifică…" : "Se creează contul…") : isLogin ? "Intră în cont" : "Creează cont"}
      </button>
      {demo ? (
        <>
          <div className="or">sau</div>
          <button className="btn ghost" type="submit" formAction={demoLogin} formNoValidate disabled={pending}>Vezi demo</button>
        </>
      ) : null}
      <p className="sm">
        {isLogin ? <>Nu ai cont? <Link href="/inregistrare">Creează un cont</Link></> : <>Ai deja cont? <Link href="/login">Intră în cont</Link></>}
      </p>
    </form>
  );
}
