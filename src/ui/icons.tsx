import {
  Award, Baby, Bike, BookOpen, Briefcase, Bus, Car, CirclePlus, Coffee, Dumbbell, Film, FlaskConical, Folder as FolderIcon, Fuel, Gamepad2, Gift,
  GraduationCap, HeartPulse, Home, Landmark, Laptop, Music, Package, PawPrint, Percent, PiggyBank, Pill, Plane, Repeat, Scissors, Shirt, ShoppingBasket,
  Smartphone, TrainFront, Trophy, Tv, Utensils, Wallet, Wrench, type LucideIcon,
} from 'lucide-react';
import type { Folder } from '../types';

/** The names are saved with each folder, so they can't change. */
export const FOLDER_ICONS: Record<string, LucideIcon> = {
  'shopping-basket': ShoppingBasket, utensils: Utensils, coffee: Coffee, fuel: Fuel, car: Car, bus: Bus, 'train-front': TrainFront, bike: Bike, plane: Plane,
  home: Home, wrench: Wrench, repeat: Repeat, smartphone: Smartphone, tv: Tv, music: Music, film: Film, 'gamepad-2': Gamepad2, trophy: Trophy, dumbbell: Dumbbell,
  'heart-pulse': HeartPulse, pill: Pill, scissors: Scissors, shirt: Shirt, package: Package, gift: Gift, 'paw-print': PawPrint, baby: Baby, 'book-open': BookOpen,
  'graduation-cap': GraduationCap, briefcase: Briefcase, laptop: Laptop, 'flask-conical': FlaskConical, award: Award, percent: Percent, landmark: Landmark,
  'piggy-bank': PiggyBank, wallet: Wallet, 'plus-circle': CirclePlus, folder: FolderIcon,
};

export function FolderMark({ folder, small }: { folder: Folder; small?: boolean }) {
  const Icon = FOLDER_ICONS[folder.icon] ?? FolderIcon;
  return (
    <span className={small ? 'mark mark-small' : 'mark'} style={{ '--tone': folder.color } as React.CSSProperties} aria-hidden="true">
      <Icon size={small ? 14 : 18} />
    </span>
  );
}
