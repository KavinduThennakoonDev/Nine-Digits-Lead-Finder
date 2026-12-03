import {
  Calculator, Camera, Car, Coffee, Cpu, Croissant, Dumbbell, Flower2, Gem, GraduationCap, HardHat,
  Hotel, House, Laptop, PartyPopper, PawPrint, Pill, Plane, Scale, School, Scissors, Shirt,
  ShieldCheck, Smile, Sofa, Sparkles, Stethoscope, Store, UtensilsCrossed, Wine, type LucideIcon,
} from "lucide-react";
import type { CategoryKey } from "@/lib/categories";

export const CATEGORY_ICONS: Record<CategoryKey, LucideIcon> = {
  restaurant: UtensilsCrossed,
  cafe: Coffee,
  bakery: Croissant,
  bar: Wine,
  hotel: Hotel,
  gym: Dumbbell,
  salon: Scissors,
  spa: Sparkles,
  real_estate: House,
  accounting: Calculator,
  law: Scale,
  insurance: ShieldCheck,
  dentist: Smile,
  clinic: Stethoscope,
  pharmacy: Pill,
  vet: PawPrint,
  tuition: GraduationCap,
  school: School,
  car: Car,
  clothing: Shirt,
  furniture: Sofa,
  electronics: Laptop,
  jewellery: Gem,
  travel: Plane,
  events: PartyPopper,
  construction: HardHat,
  photographer: Camera,
  florist: Flower2,
  it: Cpu,
};

export function CategoryIcon({ categoryKey, className }: { categoryKey: string; className?: string }) {
  const Icon = CATEGORY_ICONS[categoryKey as CategoryKey] ?? Store;
  return <Icon className={className} aria-hidden />;
}
