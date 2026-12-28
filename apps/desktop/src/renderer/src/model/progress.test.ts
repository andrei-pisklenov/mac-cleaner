import { describe, expect, it } from 'vitest';

import { elapsedText, largeProgressText, progressText, timeLeftText, waitingText } from './progress.ts';

describe('timeLeftText', () => {
  it('says the time left in words', () => {
    expect(timeLeftText(300)).toBe('about 5 minutes left');
    expect(timeLeftText(120)).toBe('about 2 minutes left');
    expect(timeLeftText(60)).toBe('about a minute left');
    expect(timeLeftText(45)).toBe('about 45 seconds left');
    expect(timeLeftText(10)).toBe('about 10 seconds left');
    expect(timeLeftText(5)).toBe('a few seconds left');
    expect(timeLeftText('almost')).toBe('almost done');
  });
});

describe('elapsedText', () => {
  it('shows minutes and seconds', () => {
    expect(elapsedText(0)).toBe('0:00');
    expect(elapsedText(42_900)).toBe('0:42');
    expect(elapsedText(725_000)).toBe('12:05');
  });
});

describe('largeProgressText', () => {
  const base = { files: 1200, folders: 30, bytes: 5_000_000, elapsedMs: 80_000, waitingFor: null };

  it('shows the time so far on a first walk, the time left once known, and only counts before that', () => {
    expect(largeProgressText(null)).toBe('Measuring…');
    const first = largeProgressText({ ...base, fraction: null, timeLeft: null });
    expect(first).toMatch(/^Measuring… 1,?200 files · .+ · 1:20 so far$/);
    expect(largeProgressText({ ...base, fraction: 0.4, timeLeft: 180 })).toMatch(/ · about 3 minutes left$/);
    expect(largeProgressText({ ...base, fraction: 0.01, timeLeft: null })).toMatch(/^Measuring… 1,?200 files · [^·]+$/);
  });
});

describe('progressText', () => {
  it('says what the scan is at', () => {
    expect(progressText(null)).toBe('Preparing');
    expect(progressText({ phase: 'rules', done: 2, total: 40, current: 'npm', waitingFor: null })).toBe('Rule 3 of 40');
    expect(progressText({ phase: 'apps', done: 5, total: 5, current: 'Apps', waitingFor: null })).toBe('App 5 of 5');
  });
});

describe('waitingText', () => {
  it('names the folder and what happens next', () => {
    expect(waitingText('~/Library/CloudStorage/Drive')).toBe(
      'Waiting for macOS to answer for ~/Library/CloudStorage/Drive. If it does not, this folder is skipped. '
      + 'If macOS asks for permission, answer it first.',
    );
  });
});
