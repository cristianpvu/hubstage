import Link from "next/link";
import "../styles/login.css";
import { Logo } from "@/components/Header";

// TODO(auth): autentificarea reală. Animația cu valuri din design/design/login.html se portează ca componentă client.
export default function Login() {
  return (
    <div className="wrap" style={{ maxWidth: 420, paddingTop: 80 }}>
      <Logo />
      <h1 style={{ fontFamily: "var(--disp)", fontWeight: 900, fontSize: 56, margin: "30px 0 10px" }}>Intră în cont</h1>
      <p className="sub" style={{ marginBottom: 24 }}>Autentificarea nu e încă implementată.</p>
      <Link className="btn" href="/evenimente">Continuă</Link>
    </div>
  );
}
