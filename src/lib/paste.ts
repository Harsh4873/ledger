import type { Kind } from '../types';
import { addDays, makeDate } from './dates';
import { round2 } from './money';

export interface PastedLine {
  line: number;
  raw: string;
  date: string;
  name: string;
  kind: Kind;
  amount: number;
  tags: string[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Whole words only, so "Market 10" isn't March 10. */
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const NAMED = new RegExp(`\\b${MONTH}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?![\\d.,])`, 'i');
const NAMED_AFTER = new RegExp(`(?<![\\d.,/])(\\d{1,2})\\s+${MONTH}\\b\\.?(?:,?\\s+(\\d{4})\\b)?`, 'i');

/** Without a year it means the last time that date came around, so "Dec 30" typed on January 2 is last year. */
function recent(month: number, day: number, now: string): string | null {
  const year = Number(now.slice(0, 4));
  const guess = makeDate(year, month, day);
  return guess && guess > addDays(now, 31) ? makeDate(year - 1, month, day) : guess;
}

const monthNumber = (word: string) => MONTHS.indexOf(word.slice(0, 3).toLowerCase()) + 1;

function takeDate(text: string, now: string): { date: string; rest: string } | null {
  const attempts: Array<[RegExp, (match: RegExpMatchArray) => string | null]> = [
    [/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/, (match) => makeDate(Number(match[1]), Number(match[2]), Number(match[3]))],
    [/(?<![\d/])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\d/])/, (match) =>
      makeDate(match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]), Number(match[1]), Number(match[2]))],
    // "1/2 gallon" and "1/2 off" are amounts, not January 2.
    [/(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])(?!\s*(?:gal(?:lon)?|lb|pound|oz|ounce|cup|pint|quart|dozen|off|price)s?\b)/i, (match) => recent(Number(match[1]), Number(match[2]), now)],
    [NAMED, (match) => (match[3]
      ? makeDate(Number(match[3]), monthNumber(match[1]), Number(match[2]))
      : recent(monthNumber(match[1]), Number(match[2]), now))],
    [NAMED_AFTER, (match) => (match[3]
      ? makeDate(Number(match[3]), monthNumber(match[2]), Number(match[1]))
      : recent(monthNumber(match[2]), Number(match[1]), now))],
    [/\btoday\b/i, () => now],
    [/\byesterday\b/i, () => addDays(now, -1)],
  ];
  for (const [pattern, read] of attempts) {
    const match = text.match(pattern);
    const date = match ? read(match) : null;
    if (match && date) return { date, rest: `${text.slice(0, match.index)} ${text.slice(match.index! + match[0].length)}` };
  }
  return null;
}

/** A number standing on its own, so the 7 in "7-Eleven" and the 3 in "3-pack" don't count. */
const NUMBER = /(?<![\w.,#-])([+\u2212-]?)\s*(\$?)\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?|\.\d{1,2})(?![\w%]|[.,-]\w)/g;

function takeAmount(text: string): { amount: number; kind: Kind; rest: string } | null {
  const found = [...text.matchAll(NUMBER)].map((match) => ({
    match,
    value: Number(match[3].replace(/,/g, '')),
    // A dollar sign settles it, then cents, then the last number on the line.
    weight: (match[2] ? 4 : 0) + (match[3].includes('.') ? 2 : 0),
  })).filter((item) => item.value > 0);
  if (found.length === 0) return null;
  const best = found.reduce((top, item) => (item.weight >= top.weight ? item : top));
  const { match, value } = best;
  return {
    amount: round2(value),
    kind: match[1] === '+' ? 'income' : 'expense',
    rest: `${text.slice(0, match.index)} ${text.slice(match.index! + match[0].length)}`,
  };
}

/**
 * Read a list such as "Corner Market 64.25", "+1850 Paycheck Dec 1" or "Tacos $12 #trip". A line
 * with only a date sets the date for the lines under it.
 */
export function readPaste(text: string, now: string): { found: PastedLine[]; missed: string[] } {
  const found: PastedLine[] = [];
  const missed: string[] = [];
  let heading = now;
  text.split(/\r\n|\n|\r/).forEach((source, index) => {
    let rest = source.replace(/^\s*(?:[-*•–]|\[[ x]?\]|\d+[.)])\s+/i, '').trim();
    if (!rest) return;
    const tags = [...rest.matchAll(/(?:^|\s)#([a-z][\w-]*|\d{4})\b/gi)].map((match) => match[1].toLowerCase());
    rest = rest.replace(/(^|\s)#(?:[a-z][\w-]*|\d{4})\b/gi, '$1');
    const dated = takeDate(rest, now);
    if (dated && !/[a-z0-9]/i.test(dated.rest)) {
      heading = dated.date;
      return;
    }
    const taken = takeAmount(dated?.rest ?? rest);
    if (!taken) {
      missed.push(source.trim());
      return;
    }
    const name = taken.rest.replace(/\s+/g, ' ').replace(/^[\s:,;–-]+|[\s:,;–-]+$/g, '').replace(/\s+([:,;])/g, '$1');
    found.push({
      line: index + 1, raw: source.trim(), date: dated?.date ?? heading, name: name || 'No name', kind: taken.kind, amount: taken.amount, tags,
    });
  });
  return { found, missed };
}
