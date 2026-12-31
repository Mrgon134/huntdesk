import Link from "next/link";
import { PRODUCT_NAME } from "@/lib/product";
import { Mark } from "./Mark";

export function SiteHeader({ current }: { current: "docs" | "how" }) {
  return (
    <header className="hd-topbar hd-glass">
      <Link className="hd-brand" href="/">
        <Mark />
        {PRODUCT_NAME}
      </Link>
      <nav className="hd-top-center hd-site-links" aria-label="Site">
        <Link href="/docs" data-active={current === "docs"}>
          Docs
        </Link>
        <Link href="/how-it-works" data-active={current === "how"}>
          How it works
        </Link>
      </nav>
      <div className="hd-top-actions">
        <Link className="hd-btn hd-btn-primary" href="/">
          Open chat
        </Link>
      </div>
    </header>
  );
}
