"use client";

import dynamic from "next/dynamic";
import { useElementSize } from "@/hooks/use-hotkey";
import { cn } from "@/lib/utils";
import type { GlobeCanvasProps } from "./globe-canvas";

const GlobeCanvas = dynamic(() => import("./globe-canvas"), {
  ssr: false,
  loading: () => <GlobePlaceholder />,
});

function GlobePlaceholder() {
  return (
    <div className="absolute inset-0 grid place-items-center" aria-hidden>
      <div className="relative aspect-square w-[min(70vw,62vh)]">
        <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_30%,#13254a,#060b18_70%)] shadow-[0_0_120px_10px_rgb(56_217_150/0.18)]" />
        <div className="absolute inset-0 animate-pulse rounded-full border border-signal/20" />
      </div>
    </div>
  );
}

export function GlobeView({ className, ...props }: Omit<GlobeCanvasProps, "width" | "height"> & { className?: string }) {
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  return (
    <div ref={ref} className={cn("relative overflow-hidden", className)} role="img" aria-label="Interactive 3D globe showing search results">
      {width > 0 && height > 0 ? <GlobeCanvas width={width} height={height} {...props} /> : <GlobePlaceholder />}
    </div>
  );
}
