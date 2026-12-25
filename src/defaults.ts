import type {
  Folder,
  LedgerMeta,
  PriceBookItem,
  RecurringItem,
  SplitGroup,
  Transaction,
} from './types';

export const DEFAULT_META: LedgerMeta = {
  id: 'settings',
  theme: 'dark',
  defaultCurrency: 'USD',
  gasBenchmarkKey: 'gas_gulf',
  monthlyIncomeGoal: 2400,
  monthlyExpenseCap: 1600,
};

export const DEFAULT_FOLDERS: Folder[] = [
  { id: 'f_groceries', name: 'Groceries', kind: 'expense', color: '#2ea072', icon: 'shopping-basket', monthlyBudget: 320, order: 0 },
  { id: 'f_restaurants', name: 'Restaurants', kind: 'expense', color: '#e07a5f', icon: 'utensils', monthlyBudget: 180, order: 1 },
  { id: 'f_gas', name: 'Gas & Fuel', kind: 'expense', color: '#d89a3c', icon: 'fuel', monthlyBudget: 140, order: 2 },
  { id: 'f_services', name: 'Services & Subs', kind: 'expense', color: '#5c8fd6', icon: 'repeat', monthlyBudget: 90, order: 3 },
  { id: 'f_housing', name: 'Rent & Utilities', kind: 'expense', color: '#8f7ae5', icon: 'home', monthlyBudget: 750, order: 4 },
  { id: 'f_school', name: 'Campus & School', kind: 'expense', color: '#a84a56', icon: 'graduation-cap', monthlyBudget: 80, order: 5 },
  { id: 'f_travel', name: 'Travel & Rides', kind: 'expense', color: '#39a3a8', icon: 'car', monthlyBudget: 120, order: 6 },
  { id: 'f_health', name: 'Health & Gym', kind: 'expense', color: '#6cb86c', icon: 'dumbbell', monthlyBudget: 70, order: 7 },
  { id: 'f_sports', name: 'Sports & Fun', kind: 'expense', color: '#d46b9e', icon: 'trophy', monthlyBudget: 80, order: 8 },
  { id: 'f_shopping', name: 'Shopping & Other', kind: 'expense', color: '#9c9588', icon: 'package', monthlyBudget: 100, order: 9 },

  { id: 'i_assistantship', name: 'Assistantship', kind: 'income', color: '#2ea072', icon: 'briefcase', monthlyBudget: 2000, order: 10 },
  { id: 'i_internship', name: 'Internship / Work', kind: 'income', color: '#4f8fd9', icon: 'laptop', monthlyBudget: 0, order: 11 },
  { id: 'i_studies', name: 'Paid Studies', kind: 'income', color: '#e6b94e', icon: 'flask-conical', monthlyBudget: 120, order: 12 },
  { id: 'i_scholarships', name: 'Scholarships & Aid', kind: 'income', color: '#8f7ae5', icon: 'award', monthlyBudget: 0, order: 13 },
  { id: 'i_cashback', name: 'Refunds & Cashback', kind: 'income', color: '#39a3a8', icon: 'percent', monthlyBudget: 40, order: 14 },
  { id: 'i_other', name: 'Other Income', kind: 'income', color: '#9c9588', icon: 'plus-circle', monthlyBudget: 0, order: 15 },
];

export const STORE_PRESETS = [
  'H-E-B',
  'Costco',
  "Trader Joe's",
  'Target',
  'Kroger',
  'Walmart',
  'Indian Grocery',
  'Local Market',
];

export function buildDemoDataset(todayIso: string): {
  transactions: Transaction[];
  priceBook: PriceBookItem[];
  recurring: RecurringItem[];
  splits: SplitGroup[];
} {
  const d = new Date(`${todayIso}T12:00:00`);
  const shiftMonthDay = (monthsBack: number, day: number): string => {
    const dt = new Date(d.getFullYear(), d.getMonth() - monthsBack, Math.min(day, 28));
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${dd}`;
  };
  const now = Date.now();

  const transactions: Transaction[] = [
    { id: 'demo_t1', date: shiftMonthDay(0, 1), kind: 'income', amount: 1850, currency: 'USD', amountUsd: 1850, folderId: 'i_assistantship', merchant: 'Monthly Stipend (DEMO)', note: 'Sample entry', paymentMethod: 'ach', tags: ['stipend'], isDemo: true, createdAtMs: now },
    { id: 'demo_t2', date: shiftMonthDay(0, 8), kind: 'income', amount: 75, currency: 'USD', amountUsd: 75, folderId: 'i_studies', merchant: 'Research Study (DEMO)', note: 'Sample entry', paymentMethod: 'other', tags: ['study'], isDemo: true, createdAtMs: now },
    { id: 'demo_t3', date: shiftMonthDay(0, 12), kind: 'income', amount: 34.2, currency: 'USD', amountUsd: 34.2, folderId: 'i_cashback', merchant: 'Card Cashback (DEMO)', note: 'Sample entry', paymentMethod: 'card', tags: ['cashback'], isDemo: true, createdAtMs: now },
    { id: 'demo_t4', date: shiftMonthDay(0, 2), kind: 'expense', amount: 685, currency: 'USD', amountUsd: 685, folderId: 'f_housing', merchant: 'Apartment Rent (DEMO)', note: 'Sample entry', paymentMethod: 'ach', tags: ['rent'], isDemo: true, createdAtMs: now },
    { id: 'demo_t5', date: shiftMonthDay(0, 3), kind: 'expense', amount: 78.42, currency: 'USD', amountUsd: 78.42, folderId: 'f_groceries', merchant: 'H-E-B (DEMO)', note: 'Eggs, Greek yogurt, spinach, rice, milk', paymentMethod: 'card', tags: ['weekly'], isDemo: true, createdAtMs: now },
    { id: 'demo_t6', date: shiftMonthDay(0, 10), kind: 'expense', amount: 64.18, currency: 'USD', amountUsd: 64.18, folderId: 'f_groceries', merchant: "Trader Joe's (DEMO)", note: 'Paneer, tofu, pasta, frozen veg', paymentMethod: 'card', tags: ['weekly'], isDemo: true, createdAtMs: now },
    { id: 'demo_t7', date: shiftMonthDay(0, 17), kind: 'expense', amount: 89.65, currency: 'USD', amountUsd: 89.65, folderId: 'f_groceries', merchant: 'Indian Grocery (DEMO)', note: 'Basmati rice, dal, spices, ghee', paymentMethod: 'card', tags: ['pantry'], isDemo: true, createdAtMs: now },
    { id: 'demo_t8', date: shiftMonthDay(0, 5), kind: 'expense', amount: 38.76, currency: 'USD', amountUsd: 38.76, folderId: 'f_gas', merchant: 'Costco Gas (DEMO)', note: '13.2 gal @ $2.94/gal', paymentMethod: 'card', tags: ['fuel'], gallons: 13.2, odometer: 41280, isDemo: true, createdAtMs: now },
    { id: 'demo_t9', date: shiftMonthDay(0, 19), kind: 'expense', amount: 39.84, currency: 'USD', amountUsd: 39.84, folderId: 'f_gas', merchant: 'Shell (DEMO)', note: '12.6 gal @ $3.16/gal', paymentMethod: 'card', tags: ['fuel'], gallons: 12.6, odometer: 41664, isDemo: true, createdAtMs: now },
    { id: 'demo_t10', date: shiftMonthDay(0, 7), kind: 'expense', amount: 46.5, currency: 'USD', amountUsd: 46.5, folderId: 'f_restaurants', merchant: 'Curry House (DEMO)', note: 'Dinner with friends (veg)', paymentMethod: 'card', tags: ['dinner'], isDemo: true, createdAtMs: now },
    { id: 'demo_t11', date: shiftMonthDay(0, 15), kind: 'expense', amount: 22.8, currency: 'USD', amountUsd: 22.8, folderId: 'f_restaurants', merchant: 'Mediterranean Spot (DEMO)', note: 'Lunch bowl', paymentMethod: 'card', tags: ['lunch'], isDemo: true, createdAtMs: now },
    { id: 'demo_t12', date: shiftMonthDay(0, 4), kind: 'expense', amount: 15.99, currency: 'USD', amountUsd: 15.99, folderId: 'f_services', merchant: 'Cloud Storage (DEMO)', note: 'Monthly plan', paymentMethod: 'card', tags: ['sub'], isDemo: true, createdAtMs: now },
    { id: 'demo_t13', date: shiftMonthDay(0, 6), kind: 'expense', amount: 20, currency: 'USD', amountUsd: 20, folderId: 'f_services', merchant: 'AI Tooling Sub (DEMO)', note: 'Monthly plan', paymentMethod: 'card', tags: ['sub'], isDemo: true, createdAtMs: now },
    { id: 'demo_t14', date: shiftMonthDay(0, 11), kind: 'expense', amount: 61.2, currency: 'USD', amountUsd: 61.2, folderId: 'f_housing', merchant: 'Electric Utility (DEMO)', note: 'Monthly bill', paymentMethod: 'ach', tags: ['utilities'], isDemo: true, createdAtMs: now },
    { id: 'demo_t15', date: shiftMonthDay(0, 14), kind: 'expense', amount: 34.0, currency: 'USD', amountUsd: 34.0, folderId: 'f_health', merchant: 'Whey / Protein Bars (DEMO)', note: 'Bulk box', paymentMethod: 'card', tags: ['protein'], isDemo: true, createdAtMs: now },
    { id: 'demo_t16', date: shiftMonthDay(0, 18), kind: 'expense', amount: 28.0, currency: 'USD', amountUsd: 28.0, folderId: 'f_sports', merchant: 'Badminton Shuttles (DEMO)', note: 'Tube of feather shuttles', paymentMethod: 'venmo', tags: ['badminton'], isDemo: true, createdAtMs: now },
    { id: 'demo_t17', date: shiftMonthDay(1, 1), kind: 'income', amount: 1850, currency: 'USD', amountUsd: 1850, folderId: 'i_assistantship', merchant: 'Monthly Stipend (DEMO)', note: 'Sample entry', paymentMethod: 'ach', tags: ['stipend'], isDemo: true, createdAtMs: now },
    { id: 'demo_t18', date: shiftMonthDay(1, 2), kind: 'expense', amount: 685, currency: 'USD', amountUsd: 685, folderId: 'f_housing', merchant: 'Apartment Rent (DEMO)', note: 'Sample entry', paymentMethod: 'ach', tags: ['rent'], isDemo: true, createdAtMs: now },
    { id: 'demo_t19', date: shiftMonthDay(1, 9), kind: 'expense', amount: 245.5, currency: 'USD', amountUsd: 245.5, folderId: 'f_groceries', merchant: 'Monthly Groceries (DEMO)', note: 'Sample entry', paymentMethod: 'card', tags: ['groceries'], isDemo: true, createdAtMs: now },
    { id: 'demo_t20', date: shiftMonthDay(1, 14), kind: 'expense', amount: 112.4, currency: 'USD', amountUsd: 112.4, folderId: 'f_restaurants', merchant: 'Dining Out (DEMO)', note: 'Sample entry', paymentMethod: 'card', tags: ['dining'], isDemo: true, createdAtMs: now },
    { id: 'demo_t21', date: shiftMonthDay(1, 19), kind: 'expense', amount: 74.3, currency: 'USD', amountUsd: 74.3, folderId: 'f_gas', merchant: 'Gas Fill-Ups (DEMO)', note: 'Sample entry', paymentMethod: 'card', tags: ['fuel'], isDemo: true, createdAtMs: now },
    { id: 'demo_t22', date: shiftMonthDay(2, 1), kind: 'income', amount: 1850, currency: 'USD', amountUsd: 1850, folderId: 'i_assistantship', merchant: 'Monthly Stipend (DEMO)', note: 'Sample entry', paymentMethod: 'ach', tags: ['stipend'], isDemo: true, createdAtMs: now },
    { id: 'demo_t23', date: shiftMonthDay(2, 15), kind: 'income', amount: 200, currency: 'USD', amountUsd: 200, folderId: 'i_studies', merchant: 'Research Studies (DEMO)', note: 'Sample entry', paymentMethod: 'other', tags: ['study'], isDemo: true, createdAtMs: now },
    { id: 'demo_t24', date: shiftMonthDay(2, 3), kind: 'expense', amount: 685, currency: 'USD', amountUsd: 685, folderId: 'f_housing', merchant: 'Apartment Rent (DEMO)', note: 'Sample entry', paymentMethod: 'ach', tags: ['rent'], isDemo: true, createdAtMs: now },
    { id: 'demo_t25', date: shiftMonthDay(2, 12), kind: 'expense', amount: 288.2, currency: 'USD', amountUsd: 288.2, folderId: 'f_groceries', merchant: 'Monthly Groceries (DEMO)', note: 'Sample entry', paymentMethod: 'card', tags: ['groceries'], isDemo: true, createdAtMs: now },
    { id: 'demo_t26', date: shiftMonthDay(2, 20), kind: 'expense', amount: 94.0, currency: 'USD', amountUsd: 94.0, folderId: 'f_restaurants', merchant: 'Dining Out (DEMO)', note: 'Sample entry', paymentMethod: 'card', tags: ['dining'], isDemo: true, createdAtMs: now },
  ];

  const priceBook: PriceBookItem[] = [
    {
      id: 'demo_pb_eggs',
      name: 'Large Eggs (DEMO)',
      brand: 'Store Brand',
      category: 'Dairy & Eggs',
      benchmarkKey: 'eggs',
      compareUnit: 'doz',
      isDemo: true,
      observations: [
        { id: 'demo_o1', date: shiftMonthDay(0, 3), store: 'H-E-B', price: 2.48, quantity: 1, unit: 'doz', unitPrice: 2.48 },
        { id: 'demo_o2', date: shiftMonthDay(0, 10), store: 'Costco', price: 4.39, quantity: 2, unit: 'doz', unitPrice: 2.195 },
        { id: 'demo_o3', date: shiftMonthDay(0, 16), store: 'Target', price: 2.99, quantity: 1, unit: 'doz', unitPrice: 2.99 },
      ],
    },
    {
      id: 'demo_pb_milk',
      name: 'Whole Milk (DEMO)',
      brand: 'Store Brand',
      category: 'Dairy & Eggs',
      benchmarkKey: 'milk',
      compareUnit: 'gal',
      isDemo: true,
      observations: [
        { id: 'demo_o4', date: shiftMonthDay(0, 3), store: 'H-E-B', price: 3.79, quantity: 1, unit: 'gal', unitPrice: 3.79 },
        { id: 'demo_o5', date: shiftMonthDay(0, 12), store: 'Walmart', price: 3.48, quantity: 1, unit: 'gal', unitPrice: 3.48 },
      ],
    },
    {
      id: 'demo_pb_rice',
      name: 'Long-Grain White Rice (DEMO)',
      brand: 'Pantry',
      category: 'Grains & Dal',
      benchmarkKey: 'rice',
      compareUnit: 'lb',
      isDemo: true,
      observations: [
        { id: 'demo_o6', date: shiftMonthDay(0, 17), store: 'Indian Grocery', price: 18.99, quantity: 20, unit: 'lb', unitPrice: 0.9495 },
        { id: 'demo_o7', date: shiftMonthDay(0, 4), store: 'H-E-B', price: 5.99, quantity: 5, unit: 'lb', unitPrice: 1.198 },
      ],
    },
    {
      id: 'demo_pb_cheese',
      name: 'Cheddar Block (DEMO)',
      brand: 'Store Brand',
      category: 'Dairy & Eggs',
      benchmarkKey: 'cheese',
      compareUnit: 'lb',
      isDemo: true,
      observations: [
        { id: 'demo_o8', date: shiftMonthDay(0, 10), store: 'Costco', price: 9.79, quantity: 2, unit: 'lb', unitPrice: 4.895 },
        { id: 'demo_o9', date: shiftMonthDay(0, 3), store: 'H-E-B', price: 2.88, quantity: 0.5, unit: 'lb', unitPrice: 5.76 },
      ],
    },
  ];

  const recurring: RecurringItem[] = [
    { id: 'demo_r1', name: 'Apartment Rent (DEMO)', kind: 'expense', folderId: 'f_housing', amount: 685, cadence: 'monthly', nextDueDate: shiftMonthDay(-1, 1), active: true, isDemo: true },
    { id: 'demo_r2', name: 'Phone Plan (DEMO)', kind: 'expense', folderId: 'f_services', amount: 25, cadence: 'monthly', nextDueDate: shiftMonthDay(-1, 12), active: true, isDemo: true },
    { id: 'demo_r3', name: 'AI Tooling Sub (DEMO)', kind: 'expense', folderId: 'f_services', amount: 20, cadence: 'monthly', nextDueDate: shiftMonthDay(-1, 6), active: true, isDemo: true },
    { id: 'demo_r4', name: 'Cloud Storage (DEMO)', kind: 'expense', folderId: 'f_services', amount: 15.99, cadence: 'monthly', nextDueDate: shiftMonthDay(-1, 4), active: true, isDemo: true },
    { id: 'demo_r5', name: 'Monthly Stipend (DEMO)', kind: 'income', folderId: 'i_assistantship', amount: 1850, cadence: 'monthly', nextDueDate: shiftMonthDay(-1, 1), active: true, isDemo: true },
  ];

  const splits: SplitGroup[] = [
    {
      id: 'demo_sp1',
      name: 'Weekend Road Trip (DEMO)',
      members: ['Me', 'Sam', 'Maya'],
      isDemo: true,
      expenses: [
        { id: 'demo_se1', date: shiftMonthDay(0, 14), description: 'Hotel (2 nights)', amount: 240, paidBy: 'Me', participants: ['Me', 'Sam', 'Maya'] },
        { id: 'demo_se2', date: shiftMonthDay(0, 14), description: 'Gas', amount: 66, paidBy: 'Sam', participants: ['Me', 'Sam', 'Maya'] },
        { id: 'demo_se3', date: shiftMonthDay(0, 15), description: 'Dinner', amount: 78, paidBy: 'Maya', participants: ['Me', 'Sam', 'Maya'] },
      ],
    },
  ];

  return { transactions, priceBook, recurring, splits };
}
