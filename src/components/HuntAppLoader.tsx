"use client";

import dynamic from "next/dynamic";

const HuntApp = dynamic(() => import("./HuntApp").then((mod) => mod.HuntApp), {
  ssr: false,
  loading: () => <div className="hd-app" />,
});

export function HuntAppLoader() {
  return <HuntApp />;
}
