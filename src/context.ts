import { createContext, useContext } from 'react';
import type { Change, View } from './data/vault';
import type { FolderGuesser } from './lib/folders';
import type { Averages, Entry, Folder, Kind, StoreName } from './types';

export const PAGES = ['month', 'entries', 'bills', 'shopping', 'gas', 'trends', 'split', 'settings'] as const;
export type Page = (typeof PAGES)[number];

export const PAGE_NAMES: Record<Page, string> = {
  month: 'Month', entries: 'Entries', bills: 'Bills', shopping: 'Shopping', gas: 'Gas', trends: 'Trends', split: 'Split', settings: 'Settings',
};

/** Links people may have saved from the first version. */
const OLD_LINKS: Record<string, Page> = { overview: 'month', folders: 'entries', groceries: 'shopping', recurring: 'bills', analytics: 'trends' };

export interface Route {
  page: Page;
  params: URLSearchParams;
}

export function readRoute(hash: string): Route {
  const clean = hash.replace(/^#\/?/, '');
  const sep = clean.indexOf('?');
  const name = sep >= 0 ? clean.slice(0, sep) : clean;
  const query = sep >= 0 ? clean.slice(sep + 1) : '';
  const page = PAGES.find((known) => known === name) ?? OLD_LINKS[name] ?? 'month';
  return { page, params: new URLSearchParams(query) };
}

export function linkTo(page: Page, params: Record<string, string | undefined> = {}): string {
  const kept = Object.entries(params).filter((pair): pair is [string, string] => Boolean(pair[1]));
  return kept.length ? `#${page}?${new URLSearchParams(kept)}` : `#${page}`;
}

/** What a new entry starts with. */
export interface EntryStart {
  kind?: Kind;
  folderId?: string;
  date?: string;
  amount?: number;
  name?: string;
  tags?: string[];
}

export interface AppState {
  view: View;
  /** Today, as YYYY-MM-DD. It moves on at midnight. */
  now: string;
  averages: Averages | null;
  /** True while looking around the example, which isn't saved. */
  example: boolean;
  guess: FolderGuesser;
  folderOf: (id: string, kind: Kind) => Folder;
  /** Save changes and say what happened, with a way to undo it. */
  save: (changes: readonly Change[], message?: string) => void;
  addEntry: (start?: EntryStart) => void;
  editEntry: (entry: Entry) => void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const app = useContext(AppContext);
  if (!app) throw new Error('useApp needs the app around it');
  return app;
}

export const put = <T extends { id: string }>(store: StoreName, record: T): Change => ({ store, id: record.id, data: { ...record } });
export const drop = (store: StoreName, id: string): Change => ({ store, id, data: null });

let made = 0;
export function newId(prefix: string): string {
  made += 1;
  return `${prefix}_${Date.now().toString(36)}_${made.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
