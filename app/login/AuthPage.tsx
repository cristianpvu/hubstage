import { AuthForm } from "./AuthForm";
import { Waves } from "./Waves";

export function AuthPage({ mode, next }: { mode: "login" | "signup"; next?: string }) {
  return (
    <div className="login">
      <section className="side">
        <span className="logo">HUB<span className="st">STAGE</span></span>
        <AuthForm mode={mode} next={next} />
      </section>
      <section className="stage" aria-hidden="true"><Waves /></section>
    </div>
  );
}
