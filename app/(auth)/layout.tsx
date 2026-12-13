import "../styles/login.css";
import { Waves } from "./Waves";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="login">
      <section className="side">
        <div className="top">
          <span className="logo">HUB<span className="st">STAGE</span></span>
        </div>
        {children}
      </section>
      <section className="stage" aria-hidden="true"><Waves /></section>
    </div>
  );
}
