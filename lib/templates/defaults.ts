/** The four starter message templates, inserted the first time the templates collection is empty. */
export const DEFAULT_TEMPLATES = [
  {
    name: "WhatsApp · no website",
    channel: "whatsapp" as const,
    variant: "no_website" as const,
    subject: null,
    body: "Hi {business} team! I'm {my_name} from {company}. I came across your {category} in {city} and noticed you don't have a website yet. We build fast, mobile-friendly sites that bring in bookings and calls — happy to show you a free mock-up. Interested?",
  },
  {
    name: "WhatsApp · has website",
    channel: "whatsapp" as const,
    variant: "has_website" as const,
    subject: null,
    body: "Hi {business} team, {my_name} from {company} here. I had a quick look at your website and spotted a few easy wins that could bring you more customers in {city}. Would a 10-minute call this week work?",
  },
  {
    name: "Email · no website",
    channel: "email" as const,
    variant: "no_website" as const,
    subject: "A website for {business}?",
    body: "Hi {business} team,\n\nI'm {my_name} from {company}. We help {category} businesses in {city} get found online — a fast, mobile-friendly website plus Google and social setup.\n\nI noticed {business} doesn't have a website yet. Could I send you a free mock-up?\n\nBest,\n{my_name}\n{company}\n\nIf you'd prefer not to hear from us, just reply \"no thanks\" and we won't contact you again.",
  },
  {
    name: "Email · has website",
    channel: "email" as const,
    variant: "has_website" as const,
    subject: "Quick ideas to grow {business}",
    body: "Hi {business} team,\n\nI'm {my_name} from {company}. I took a look at your website and noticed a few improvements that could turn more visitors into customers — plus ads and SEO ideas specific to {category} in {city}.\n\nWould you be open to a short call?\n\nBest,\n{my_name}\n{company}\n\nIf you'd prefer not to hear from us, just reply \"no thanks\" and we won't contact you again.",
  },
];
