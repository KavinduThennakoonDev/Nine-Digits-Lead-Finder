"use client";

import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast: "bg-midnight/95! border! border-line-strong! text-ink! backdrop-blur-xl! rounded-xl!",
          description: "text-ink-dim!",
          success: "[&_[data-icon]]:text-signal-bright!",
          error: "[&_[data-icon]]:text-danger!",
        },
      }}
    />
  );
}
