import Link from "next/link";
import "../styles/login.css";
import { Waves } from "./Waves";

// TODO(auth): autentificarea reală. Până atunci formularul duce direct la evenimente.
export default function Login() {
  return (
    <div className="login">
      <section className="side">
        <Link href="/evenimente" className="logo">HUB<span className="st">STAGE</span></Link>
        <form className="form" action="/evenimente">
          <h1>Intră în cont</h1>
          <p className="lead">Vânzările, taxele și deconturile tuturor evenimentelor tale, într-un singur loc.</p>
          <div className="fld"><label htmlFor="em">Email</label><input className="in" id="em" type="email" autoComplete="email" /></div>
          <div className="fld"><label htmlFor="pw">Parolă</label><input className="in" id="pw" type="password" autoComplete="current-password" /></div>
          <button className="btn" type="submit">Intră în cont</button>
          <div className="or">sau</div>
          <Link className="btn ghost" href="/evenimente"><span className="g" />Continuă cu Google</Link>
          <p className="sm" style={{ marginTop: 6 }}>Organizezi primul eveniment? <Link href="/evenimente/nou">Creează un cont</Link></p>
        </form>
      </section>
      <section className="stage" aria-hidden="true"><Waves /></section>
    </div>
  );
}
