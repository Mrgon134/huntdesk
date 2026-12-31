"use client";

import { Lottie } from "lottie-react";
import { useSyncExternalStore } from "react";

type Props = {
  animation: object;
  size?: number;
  loop?: boolean;
};

function subscribe(onStoreChange: () => void) {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  media.addEventListener("change", onStoreChange);
  return () => media.removeEventListener("change", onStoreChange);
}

function getSnapshot() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getServerSnapshot() {
  return false;
}

export function LottieMark({ animation, size = 72, loop = true }: Props) {
  const reduce = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  if (reduce) {
    return <div className="hd-lottie-fallback" style={{ width: size, height: size }} aria-hidden="true" />;
  }

  return (
    <div className="hd-lottie" style={{ width: size, height: size }} aria-hidden="true">
      <Lottie src={animation} loop={loop} autoplay style={{ width: size, height: size }} />
    </div>
  );
}
