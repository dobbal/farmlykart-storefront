import {
  Carrot, Apple, Fish, Milk, Beef, Wheat, Cookie, Drumstick, Leaf,
  Citrus, Cherry, Flower2, Soup, Egg, Coffee, IceCream, Croissant,
  Package, Sprout, Grape, Droplet, FlaskConical, ShowerHead,
  type LucideIcon,
} from 'lucide-react';

const CATEGORY_MAP: Record<string, LucideIcon> = {
  vegetables: Carrot,
  vegetable: Carrot,
  veggies: Carrot,
  fruits: Apple,
  fruit: Apple,
  dairy: Milk,
  milk: Milk,
  paneer: Milk,
  cheese: Milk,
  dairy_products: Milk,
  meat: Beef,
  chicken: Drumstick,
  poultry: Drumstick,
  eggs: Egg,
  egg: Egg,
  bakery: Croissant,
  bread: Croissant,
  grains: Wheat,
  grain: Wheat,
  rice: Wheat,
  atta: Wheat,
  flour: Wheat,
  snacks: Cookie,
  biscuit: Cookie,
  cookies: Cookie,
  sweets: Cookie,
  beverages: Coffee,
  drinks: Coffee,
  juice: Citrus,
  tea: Coffee,
  coffee: Coffee,
  frozen: IceCream,
  ice_cream: IceCream,
  greens: Leaf,
  leafy: Leaf,
  herbs: Sprout,
  organic: Sprout,
  spices: Soup,
  masala: Soup,
  cooking: Soup,
  flowers: Flower2,
  floral: Flower2,
  seafood: Fish,
  fish: Fish,
  citrus: Citrus,
  berries: Cherry,
  grapes: Grape,
  oil: Droplet,
  ghee: FlaskConical,
  honey: FlaskConical,
  pickle: FlaskConical,
  sauce: FlaskConical,
  personal_care: ShowerHead,
  hygiene: ShowerHead,
};

const FALLBACK = Package;

export function getCategoryIcon(category: string): LucideIcon {
  const key = category.toLowerCase().trim();
  if (CATEGORY_MAP[key]) return CATEGORY_MAP[key];
  for (const [mapKey, icon] of Object.entries(CATEGORY_MAP)) {
    if (key.includes(mapKey) || mapKey.includes(key)) return icon;
  }
  return FALLBACK;
}

export function getCategoryColor(category: string): string {
  const key = category.toLowerCase().trim();
  const colorMap: Record<string, string> = {
    vegetables: 'bg-emerald-100 text-emerald-700',
    fruits: 'bg-orange-100 text-orange-700',
    dairy: 'bg-blue-100 text-blue-700',
    milk: 'bg-blue-100 text-blue-700',
    meat: 'bg-rose-100 text-rose-700',
    chicken: 'bg-rose-100 text-rose-700',
    eggs: 'bg-amber-100 text-amber-700',
    bakery: 'bg-yellow-100 text-yellow-700',
    grains: 'bg-amber-100 text-amber-700',
    snacks: 'bg-pink-100 text-pink-700',
    beverages: 'bg-cyan-100 text-cyan-700',
    organic: 'bg-green-100 text-green-700',
  };
  if (colorMap[key]) return colorMap[key];
  for (const [mapKey, color] of Object.entries(colorMap)) {
    if (key.includes(mapKey)) return color;
  }
  return 'bg-gray-100 text-gray-600';
}
