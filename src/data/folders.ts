import type { Folder } from '../types';

export const FOLDER_COLORS = [
  '#2c9a6f', '#d8694c', '#c98a1f', '#4a82cc', '#7d6bd0', '#b04e63', '#2b979b', '#5fa34f', '#c65b91', '#8a857b',
];

/**
 * The folders a new ledger starts with. They live in the code and are only saved once they are
 * edited, so nothing here can overwrite a change made on another device.
 */
export const STARTER_FOLDERS: readonly Folder[] = [
  { id: 'f_groceries', name: 'Groceries', kind: 'expense', color: '#2c9a6f', icon: 'shopping-basket', monthlyBudget: 0, order: 0 },
  { id: 'f_restaurants', name: 'Restaurants', kind: 'expense', color: '#d8694c', icon: 'utensils', monthlyBudget: 0, order: 1 },
  { id: 'f_gas', name: 'Gas', kind: 'expense', color: '#c98a1f', icon: 'fuel', monthlyBudget: 0, order: 2 },
  { id: 'f_services', name: 'Subscriptions', kind: 'expense', color: '#4a82cc', icon: 'repeat', monthlyBudget: 0, order: 3 },
  { id: 'f_housing', name: 'Rent and utilities', kind: 'expense', color: '#7d6bd0', icon: 'home', monthlyBudget: 0, order: 4 },
  { id: 'f_school', name: 'School', kind: 'expense', color: '#b04e63', icon: 'graduation-cap', monthlyBudget: 0, order: 5 },
  { id: 'f_travel', name: 'Travel and rides', kind: 'expense', color: '#2b979b', icon: 'car', monthlyBudget: 0, order: 6 },
  { id: 'f_health', name: 'Health and gym', kind: 'expense', color: '#5fa34f', icon: 'dumbbell', monthlyBudget: 0, order: 7 },
  { id: 'f_sports', name: 'Sports and fun', kind: 'expense', color: '#c65b91', icon: 'trophy', monthlyBudget: 0, order: 8 },
  { id: 'f_shopping', name: 'Shopping and other', kind: 'expense', color: '#8a857b', icon: 'package', monthlyBudget: 0, order: 9 },
  { id: 'i_assistantship', name: 'Assistantship', kind: 'income', color: '#2c9a6f', icon: 'briefcase', monthlyBudget: 0, order: 10 },
  { id: 'i_internship', name: 'Job or internship', kind: 'income', color: '#4a82cc', icon: 'laptop', monthlyBudget: 0, order: 11 },
  { id: 'i_studies', name: 'Paid studies', kind: 'income', color: '#c98a1f', icon: 'flask-conical', monthlyBudget: 0, order: 12 },
  { id: 'i_scholarships', name: 'Scholarships and aid', kind: 'income', color: '#7d6bd0', icon: 'award', monthlyBudget: 0, order: 13 },
  { id: 'i_cashback', name: 'Refunds and cash back', kind: 'income', color: '#2b979b', icon: 'percent', monthlyBudget: 0, order: 14 },
  { id: 'i_other', name: 'Other income', kind: 'income', color: '#8a857b', icon: 'plus-circle', monthlyBudget: 0, order: 15 },
];
