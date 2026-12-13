import Link from "next/link";
import { t } from "@/i18n";

export function pageItems(page: number, pages: number): (number | "gap")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1].filter((x) => x >= 1 && x <= pages));
  if (page <= 3) [2, 3, 4].forEach((x) => x <= pages && keep.add(x));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((x) => x >= 1 && keep.add(x));
  const sorted = [...keep].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  sorted.forEach((x, i) => {
    const prev = sorted[i - 1];
    if (prev !== undefined && x - prev === 2) out.push(prev + 1);
    else if (prev !== undefined && x - prev > 2) out.push("gap");
    out.push(x);
  });
  return out;
}

export function Pager({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav className="pg" aria-label={t("Paginare", "Pagination")}>
      {page > 1 ? <Link href={href(page - 1)} scroll={false} aria-label={t("Pagina anterioară", "Previous page")}>‹</Link> : <span className="off" aria-hidden="true">‹</span>}
      {pageItems(page, pages).map((x, i) =>
        x === "gap" ? (
          <span key={`g${i}`} className="gap" aria-hidden="true">…</span>
        ) : (
          <Link key={x} href={href(x)} scroll={false} className={x === page ? "on" : undefined} aria-current={x === page ? "page" : undefined}>{x}</Link>
        ),
      )}
      {page < pages ? <Link href={href(page + 1)} scroll={false} aria-label={t("Pagina următoare", "Next page")}>›</Link> : <span className="off" aria-hidden="true">›</span>}
    </nav>
  );
}
