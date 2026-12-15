import { getCategory, type CategoryKey } from "@/lib/categories";

/**
 * Search phrases for providers that take free text (Google Text Search,
 * Foursquare `query`). Foursquare's category ids are opaque BSON ids, so we
 * search by name instead of hard-coding ids we can't verify.
 */
const TERMS: Record<CategoryKey, { google: string; fsq: string }> = {
  restaurant: { google: "restaurants", fsq: "restaurant" },
  cafe: { google: "cafes", fsq: "cafe" },
  bakery: { google: "bakeries", fsq: "bakery" },
  bar: { google: "bars and pubs", fsq: "bar" },
  hotel: { google: "hotels and guest houses", fsq: "hotel" },
  gym: { google: "gyms and fitness centres", fsq: "gym" },
  salon: { google: "hair and beauty salons", fsq: "salon" },
  spa: { google: "spas and skincare clinics", fsq: "spa" },
  real_estate: { google: "real estate agencies", fsq: "real estate" },
  accounting: { google: "accounting and audit firms", fsq: "accountant" },
  law: { google: "law firms", fsq: "lawyer" },
  insurance: { google: "insurance agencies", fsq: "insurance" },
  dentist: { google: "dentists", fsq: "dentist" },
  clinic: { google: "medical clinics", fsq: "medical clinic" },
  pharmacy: { google: "pharmacies", fsq: "pharmacy" },
  vet: { google: "veterinary clinics", fsq: "veterinarian" },
  tuition: { google: "tuition and training institutes", fsq: "tutoring" },
  school: { google: "schools and colleges", fsq: "school" },
  car: { google: "car dealers and car repair garages", fsq: "car dealership" },
  clothing: { google: "clothing stores", fsq: "clothing store" },
  furniture: { google: "furniture stores", fsq: "furniture store" },
  electronics: { google: "electronics and mobile phone shops", fsq: "electronics store" },
  jewellery: { google: "gem and jewellery shops", fsq: "jewelry store" },
  travel: { google: "travel agencies", fsq: "travel agency" },
  events: { google: "event venues and banquet halls", fsq: "event space" },
  construction: { google: "construction companies and architects", fsq: "construction" },
  photographer: { google: "photographers and photo studios", fsq: "photographer" },
  florist: { google: "florists", fsq: "florist" },
  it: { google: "IT and software companies", fsq: "software company" },
  supermarket: { google: "supermarkets and grocery stores", fsq: "supermarket" },
  hardware: { google: "hardware stores and building supplies", fsq: "hardware store" },
  optician: { google: "opticians", fsq: "optical shop" },
  bookshop: { google: "bookshops and stationery shops", fsq: "bookstore" },
  gift: { google: "gift and souvenir shops", fsq: "gift shop" },
  pet_shop: { google: "pet shops", fsq: "pet store" },
  car_rental: { google: "car rental services", fsq: "car rental" },
  printing: { google: "printing and copy shops", fsq: "print shop" },
  interior: { google: "interior designers", fsq: "interior designer" },
  laundry: { google: "laundries and dry cleaners", fsq: "laundry" },
  tailor: { google: "tailors", fsq: "tailor" },
  ayurveda: { google: "ayurveda centres and herbal shops", fsq: "ayurveda" },
  wedding: { google: "wedding planners and bridal shops", fsq: "bridal shop" },
  bike: { google: "bicycle and motorbike shops", fsq: "bike shop" },
};

export type TextQuery = { categoryKey: CategoryKey | null; text: string };

/**
 * One query per category (keyword prepended when both are given), or a
 * single keyword-only query.
 */
export function textQueries(input: { categories: CategoryKey[]; keyword: string }, provider: "google" | "fsq"): TextQuery[] {
  const kw = input.keyword.trim();
  if (!input.categories.length) return kw ? [{ categoryKey: null, text: kw }] : [];
  return input.categories
    .filter((k) => getCategory(k))
    .map((k) => ({ categoryKey: k, text: kw ? `${kw} ${TERMS[k][provider]}` : TERMS[k][provider] }));
}
