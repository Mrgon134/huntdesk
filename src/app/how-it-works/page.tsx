import type { Metadata } from "next";
import Link from "next/link";
import { HowItWorks } from "@/components/HowItWorks";
import { SiteHeader } from "@/components/SiteHeader";
import { PRODUCT_NAME } from "@/lib/product";

export const metadata: Metadata = {
  title: `How it works · ${PRODUCT_NAME}`,
  description: "Paste a program, authorize once, then scan and report from chat.",
};

export default function HowItWorksPage() {
  return (
    <div className="hd-app hd-doc-page">
      <SiteHeader current="how" />
      <main className="hd-doc">
        <p className="hd-kicker">How it works · Cara kerja</p>
        <h1>One chat. The hunt happens inside it.</h1>
        <p className="hd-doc-lead">
          You paste. HuntDesk reads the program, fills scope, asks once, scans, and writes a report.
          Power tools stay in the menu until you want them.
        </p>
        <HowItWorks />
        <p>
          <Link href="/">Open the chat</Link>
          {" · "}
          <Link href="/docs">Read the docs</Link>
        </p>
      </main>
    </div>
  );
}
