// Writing results: JSON documents, usage errors, refusals, and the home folder as ~ everywhere.
import { scrubHome } from '@mac-cleaner/core';
import type { ScanProblem } from '@mac-cleaner/core';

import type { CliEnv } from './env.ts';
import { EXIT } from './env.ts';
import { USAGE } from './usage.ts';

/**
 * The message for exit 5 (Mac Cleaner itself failed), with the home folder as ~. Only the whole
 * folder is replaced: with the home /Users/al, /Users/alice stays as it is.
 */
export function internalErrorMessage(error: unknown, home: string): string {
  return scrubHome(error instanceof Error ? error.message : String(error), home);
}

/**
 * What exit 5 prints: with --json, the `mac-cleaner.error` document for stdout; always the message
 * for stderr. Agents read exit 1 as "the report is still valid", so a failure is never exit 1.
 */
export function internalErrorOutput(
  error: unknown,
  home: string,
  asJson: boolean,
): { stdout: string | null; stderr: string } {
  const message = internalErrorMessage(error, home);
  return {
    stdout: asJson ? jsonText({ schema: 'mac-cleaner.error', schemaVersion: 1, error: message }) : null,
    stderr: `Mac Cleaner stopped: ${printableLine(message)}`,
  };
}

// Titles, paths and reasons come from file names (and plan files) on this Mac. In text output their
// control characters could move the cursor or rewrite earlier lines, for example of the plan the
// user approves, and a line break could add a line that is not there. JSON escapes all of them.
// eslint-disable-next-line no-control-regex -- matching control characters is the point.
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]/g;
// eslint-disable-next-line no-control-regex -- the same, without the line break.
const CONTROL_CHARACTERS_BUT_LINE_BREAK = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/g;

/** One line of text from data: every control character, line breaks included, is shown as ?. */
export function printableLine(text: string): string {
  return text.replace(CONTROL_CHARACTERS, '?');
}

/**
 * Whole text output, the last line of defence (runCli applies it to everything): every control
 * character but the line break, which the output itself uses, is shown as ?.
 */
export function printable(text: string): string {
  return text.replace(CONTROL_CHARACTERS_BUT_LINE_BREAK, '?');
}

/** Every string of a JSON-safe value as printableLine shows it, for the text formatters. */
export function printableDeep<T>(value: T): T {
  return mapStrings(value, printableLine) as T;
}

/**
 * Writes a JSON document. JSON.stringify escapes the C0 control characters but leaves DEL and the
 * C1 ones as they are; they are escaped too, so the document is the same data and passes printable.
 */
function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2)
    .replace(/[\u007F-\u009F]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function json(env: CliEnv, value: unknown): void {
  env.out(jsonText(value));
}

export function usageError(env: CliEnv, message: string): number {
  env.err(`${printableLine(message)}\n\n${USAGE}`);
  return EXIT.usage;
}

/**
 * Replaces the home folder with ~ in every string of a JSON-safe value, keys included. Each string
 * is scrubbed on its own, so a home followed by a quote, newline or tab is replaced too (inside
 * serialized JSON those would be escape sequences that scrubHome does not recognise).
 */
export function scrubDeep<T>(value: T, home: string): T {
  return mapStrings(value, (text) => scrubHome(text, home)) as T;
}

/** A copy of a JSON-safe value with `map` applied to every string, keys included. */
function mapStrings(value: unknown, map: (text: string) => string): unknown {
  if (typeof value === 'string') {
    return map(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry: unknown) => mapStrings(entry, map));
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [map(key), mapStrings(entry, map)]));
  }
  return value;
}

export function refuse(env: CliEnv, message: string, asJson: boolean): number {
  if (asJson) {
    json(env, { schema: 'mac-cleaner.refusal', schemaVersion: 1, refused: true, reason: message });
  } else {
    env.err(printableLine(message));
  }
  return EXIT.refused;
}

/** Rules that could not check or failed, with the home folder as ~ in their messages. */
export function scrubProblems(list: readonly ScanProblem[], home: string): ScanProblem[] {
  return list.map((p) => ({ ruleId: p.ruleId, message: scrubHome(p.message, home) }));
}

/** A titled list of rules that could not check or failed, after a blank line; nothing when empty. */
export function problemLines(title: string, problems: readonly ScanProblem[]): string[] {
  if (problems.length === 0) {
    return [];
  }
  return ['', `${title}:`, ...problems.map((p) => `  ${pad(printableLine(p.ruleId), 28)} ${printableLine(p.message)}`)];
}

/** Pads to a column width, shortening with … when too long. */
export function pad(text: string, width: number): string {
  return text.length >= width ? `${text.slice(0, width - 1)}…` : text.padEnd(width);
}
