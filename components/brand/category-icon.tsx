import {
  Bike, BookOpen, Calculator, Camera, Car, CarFront, Coffee, Cpu, Croissant, Dog, Dumbbell, Flower2, Gem,
  Gift, Glasses, GraduationCap, Hammer, HardHat, Heart, Hotel, House, Lamp, Laptop, Leaf, PartyPopper,
  PawPrint, Pill, Plane, Printer, Ruler, Scale, School, Scissors, ShieldCheck, Shirt, ShoppingCart, Smile,
  Sofa, Sparkles, Stethoscope, Store, UtensilsCrossed, WashingMachine, Wine, type LucideIcon,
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
  supermarket: ShoppingCart,
  hardware: Hammer,
  optician: Glasses,
  bookshop: BookOpen,
  gift: Gift,
  pet_shop: Dog,
  car_rental: CarFront,
  printing: Printer,
  interior: Lamp,
  laundry: WashingMachine,
  tailor: Ruler,
  ayurveda: Leaf,
  wedding: Heart,
  bike: Bike,
};

export function CategoryIcon({ categoryKey, className }: { categoryKey: string; className?: string }) {
  const Icon = CATEGORY_ICONS[categoryKey as CategoryKey] ?? Store;
  return <Icon className={className} aria-hidden />;
}
