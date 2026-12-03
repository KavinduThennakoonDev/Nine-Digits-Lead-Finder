/** Lightweight CSS-only space backdrop (used where the 3D globe isn't loaded). */
export function OrbitBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 hairline-grid [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" />
      <div className="absolute left-1/2 top-1/2 size-[min(120vw,1100px)] -translate-x-1/2 -translate-y-1/2">
        <div className="absolute inset-0 rounded-full border border-white/[0.06]" />
        <div className="absolute inset-[12%] rounded-full border border-white/[0.05]" />
        <div className="absolute inset-[26%] rounded-full border border-signal/15 shadow-[0_0_120px_-20px_rgb(0_168_98/0.35)_inset]" />
        <div className="absolute inset-0 animate-orbit">
          <span className="absolute left-1/2 top-0 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-signal-bright shadow-[0_0_16px_4px_rgb(46_229_157/0.6)]" />
        </div>
        <div className="absolute inset-[12%] animate-orbit [animation-direction:reverse] [animation-duration:60s]">
          <span className="absolute bottom-[14%] right-[10%] size-1.5 rounded-full bg-amber shadow-[0_0_12px_3px_rgb(245_165_36/0.55)]" />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-space to-transparent" />
    </div>
  );
}
