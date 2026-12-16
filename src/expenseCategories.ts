import { EXPENSE_CATEGORIES, type ExpenseCategory } from '@shared/types';
import {
  ArrowLeftRight,
  Baby,
  Banknote,
  Droplet,
  Flame,
  Fuel,
  Gift,
  HeartPulse,
  type LucideIcon,
  Plane,
  Receipt,
  Repeat,
  Shapes,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Zap,
} from 'lucide-react';

/** One place for how each expense category looks and reads, used by forms, lists, charts and the statement importer. */
export const CATEGORY_META: Record<ExpenseCategory, { icon: LucideIcon; label: string; color: string }> = {
  Food: { icon: ShoppingBasket, label: 'food', color: '#16A34A' },
  Shopping: { icon: ShoppingBag, label: 'shopping', color: '#7C3AED' },
  Clothes: { icon: Shirt, label: 'clothes', color: '#DB2777' },
  Toys: { icon: Gift, label: 'toys', color: '#F59E0B' },
  Childcare: { icon: Baby, label: 'childcare', color: '#C1502E' },
  Medical: { icon: HeartPulse, label: 'medical', color: '#E11D48' },
  Travel: { icon: Plane, label: 'travel', color: '#0284C7' },
  // Gas is cooking gas (LPG, ហ្គាស) with its refill tracking; Fuel is gasoline for the car or motorbike (សាំង).
  Gas: { icon: Flame, label: 'gas', color: '#EA580C' },
  Fuel: { icon: Fuel, label: 'fuel', color: '#0F766E' },
  Bills: { icon: Receipt, label: 'bills', color: '#475569' },
  Subscription: { icon: Repeat, label: 'subscription', color: '#9333EA' },
  Electricity: { icon: Zap, label: 'electricity', color: '#CA8A04' },
  Water: { icon: Droplet, label: 'water', color: '#0891B2' },
  Transfer: { icon: ArrowLeftRight, label: 'transfer', color: '#64748B' },
  Cash: { icon: Banknote, label: 'cash', color: '#57705A' },
  Other: { icon: Shapes, label: 'other', color: '#94A3B8' },
};

export { EXPENSE_CATEGORIES };
