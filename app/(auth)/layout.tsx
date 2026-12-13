import "../styles/login.css";
import { Waves } from "./Waves";
import { LangSwitch } from "@/components/LangSwitch";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="login">
      <section className="side">
        <div className="top">
          <span className="logo">HUB<span className="st">STAGE</span></span>
          <LangSwitch />
        </div>
        {children}
      </section>
      <section className="stage" aria-hidden="true"><Waves /></section>
    </div>
  );
}
