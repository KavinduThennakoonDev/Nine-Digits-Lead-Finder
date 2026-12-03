import type { SearchProvider } from "@/lib/search/types";
import { cn } from "@/lib/utils";

const link = "underline hover:text-ink";

/**
 * Data attribution. OpenStreetMap (ODbL) is always shown; Geoapify's free plan
 * requires "Powered by Geoapify"; Foursquare and Google are credited when their
 * data is on screen.
 */
export function Attribution({ providers, className }: { providers: Set<SearchProvider>; className?: string }) {
  return (
    <p className={cn("text-[10px] text-ink-mute", className)}>
      Map data ©{" "}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className={link}>
        OpenStreetMap contributors
      </a>{" "}
      (ODbL)
      {providers.has("geoapify") && (
        <>
          {" · "}Powered by{" "}
          <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer" className={link}>
            Geoapify
          </a>
        </>
      )}
      {providers.has("foursquare") && (
        <>
          {" · "}Places data by{" "}
          <a href="https://foursquare.com/" target="_blank" rel="noopener noreferrer" className={link}>
            Foursquare
          </a>
        </>
      )}
      {providers.has("google") && <> · Places data © Google Maps</>}
      {" · "}Geocoding by Nominatim &amp; Photon
    </p>
  );
}
