/**
 * The business categories offered in the command bar (plus a free keyword).
 * `osm` lists OpenStreetMap key=value tags (used by the Overpass adapter).
 * Provider-specific codes for Geoapify/Foursquare/Google live in each adapter.
 */

export type CategoryKey =
  | "restaurant" | "cafe" | "bakery" | "bar" | "hotel" | "gym" | "salon" | "spa"
  | "real_estate" | "accounting" | "law" | "insurance" | "dentist" | "clinic"
  | "pharmacy" | "vet" | "tuition" | "school" | "car" | "clothing" | "furniture"
  | "electronics" | "jewellery" | "travel" | "events" | "construction"
  | "photographer" | "florist" | "it" | "supermarket" | "hardware" | "optician"
  | "bookshop" | "gift" | "pet_shop" | "car_rental" | "printing" | "interior"
  | "laundry" | "tailor" | "ayurveda" | "wedding" | "bike";

export type Category = {
  key: CategoryKey;
  label: string;
  /** Categories where Nine Digits has past wins — gives a scoring bonus. */
  pastWin: boolean;
  osm: ReadonlyArray<readonly [key: string, value: string]>;
};

export const CATEGORIES: readonly Category[] = [
  { key: "restaurant", label: "Restaurants", pastWin: true, osm: [["amenity", "restaurant"], ["amenity", "fast_food"]] },
  { key: "cafe", label: "Cafés", pastWin: true, osm: [["amenity", "cafe"]] },
  { key: "bakery", label: "Bakeries", pastWin: false, osm: [["shop", "bakery"], ["shop", "pastry"]] },
  { key: "bar", label: "Bars & pubs", pastWin: false, osm: [["amenity", "bar"], ["amenity", "pub"]] },
  { key: "hotel", label: "Hotels", pastWin: false, osm: [["tourism", "hotel"], ["tourism", "guest_house"], ["tourism", "hostel"]] },
  { key: "gym", label: "Gyms", pastWin: true, osm: [["leisure", "fitness_centre"]] },
  { key: "salon", label: "Salons", pastWin: true, osm: [["shop", "hairdresser"], ["shop", "beauty"]] },
  { key: "spa", label: "Spas & skincare", pastWin: true, osm: [["shop", "massage"], ["shop", "cosmetics"], ["leisure", "spa"]] },
  { key: "real_estate", label: "Real estate", pastWin: true, osm: [["office", "estate_agent"], ["shop", "estate_agent"]] },
  { key: "accounting", label: "Audit & accounting", pastWin: true, osm: [["office", "accountant"], ["office", "tax_advisor"]] },
  { key: "law", label: "Law firms", pastWin: false, osm: [["office", "lawyer"]] },
  { key: "insurance", label: "Insurance", pastWin: false, osm: [["office", "insurance"]] },
  { key: "dentist", label: "Dentists", pastWin: false, osm: [["amenity", "dentist"], ["healthcare", "dentist"]] },
  { key: "clinic", label: "Clinics", pastWin: false, osm: [["amenity", "clinic"], ["amenity", "doctors"]] },
  { key: "pharmacy", label: "Pharmacies", pastWin: false, osm: [["amenity", "pharmacy"]] },
  { key: "vet", label: "Vets", pastWin: false, osm: [["amenity", "veterinary"]] },
  { key: "tuition", label: "Tuition & training", pastWin: true, osm: [["amenity", "language_school"], ["amenity", "music_school"], ["amenity", "driving_school"], ["amenity", "training"], ["amenity", "prep_school"]] },
  { key: "school", label: "Schools", pastWin: true, osm: [["amenity", "school"], ["amenity", "college"]] },
  { key: "car", label: "Car dealers & garages", pastWin: false, osm: [["shop", "car"], ["shop", "car_repair"]] },
  { key: "clothing", label: "Clothing", pastWin: false, osm: [["shop", "clothes"], ["shop", "boutique"]] },
  { key: "furniture", label: "Furniture", pastWin: false, osm: [["shop", "furniture"]] },
  { key: "electronics", label: "Electronics", pastWin: false, osm: [["shop", "electronics"], ["shop", "mobile_phone"], ["shop", "computer"]] },
  { key: "jewellery", label: "Gems & jewellery", pastWin: false, osm: [["shop", "jewelry"], ["craft", "jeweller"]] },
  { key: "travel", label: "Travel agencies", pastWin: false, osm: [["shop", "travel_agency"], ["office", "travel_agent"]] },
  { key: "events", label: "Event venues", pastWin: false, osm: [["amenity", "events_venue"], ["amenity", "conference_centre"]] },
  { key: "construction", label: "Construction & architects", pastWin: false, osm: [["office", "architect"], ["craft", "builder"], ["office", "construction_company"]] },
  { key: "photographer", label: "Photographers", pastWin: false, osm: [["craft", "photographer"], ["shop", "photo"]] },
  { key: "florist", label: "Florists", pastWin: false, osm: [["shop", "florist"]] },
  { key: "it", label: "IT companies", pastWin: false, osm: [["office", "it"], ["office", "software"]] },
  { key: "supermarket", label: "Supermarkets & groceries", pastWin: false, osm: [["shop", "supermarket"], ["shop", "convenience"]] },
  { key: "hardware", label: "Hardware & building supplies", pastWin: false, osm: [["shop", "hardware"], ["shop", "doityourself"]] },
  { key: "optician", label: "Opticians", pastWin: false, osm: [["shop", "optician"]] },
  { key: "bookshop", label: "Bookshops & stationery", pastWin: false, osm: [["shop", "books"], ["shop", "stationery"]] },
  { key: "gift", label: "Gift & souvenir shops", pastWin: false, osm: [["shop", "gift"]] },
  { key: "pet_shop", label: "Pet shops", pastWin: false, osm: [["shop", "pet"]] },
  { key: "car_rental", label: "Car rental", pastWin: false, osm: [["amenity", "car_rental"]] },
  { key: "printing", label: "Printing & copy shops", pastWin: false, osm: [["shop", "copyshop"], ["craft", "printer"]] },
  { key: "interior", label: "Interior design", pastWin: false, osm: [["shop", "interior_decoration"]] },
  { key: "laundry", label: "Laundry & dry cleaning", pastWin: false, osm: [["shop", "laundry"], ["shop", "dry_cleaning"]] },
  { key: "tailor", label: "Tailors", pastWin: false, osm: [["craft", "tailor"], ["shop", "tailor"]] },
  { key: "ayurveda", label: "Ayurveda & herbal", pastWin: false, osm: [["healthcare", "alternative"], ["shop", "herbalist"]] },
  { key: "wedding", label: "Wedding & bridal", pastWin: false, osm: [["shop", "wedding"]] },
  { key: "bike", label: "Bicycle & motorbike shops", pastWin: false, osm: [["shop", "bicycle"], ["shop", "motorcycle"]] },
];

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key) as [CategoryKey, ...CategoryKey[]];

const byKey = new Map(CATEGORIES.map((c) => [c.key, c]));
export function getCategory(key: string): Category | undefined {
  return byKey.get(key as CategoryKey);
}
export function categoryLabel(key: string): string {
  return getCategory(key)?.label ?? key;
}
