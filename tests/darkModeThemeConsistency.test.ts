import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CategorySelector } from '../src/components/CategorySelector';
import { DEFAULT_CATEGORY_STYLES, getCategoryStyle } from '../src/utils/calendarUtils';
import { getNextTheme, THEME_STORAGE_KEY } from '../src/hooks/useTheme';

function walkSrc(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSrc(full));
    } else if (/\.(tsx?|css)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

test('src/index.css defines all custom Tailwind v4 @theme stone/emerald shades and native select dark styling', () => {
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');

  assert.match(css, /@custom-variant dark \(&:where\(\.dark, \.dark \*\)\);/);
  assert.match(css, /@theme\s*\{[\s\S]*--color-stone-150:/);
  assert.match(css, /@theme\s*\{[\s\S]*--color-stone-250:/);
  assert.match(css, /@theme\s*\{[\s\S]*--color-stone-750:/);
  assert.match(css, /@theme\s*\{[\s\S]*--color-stone-850:/);
  assert.match(css, /@theme\s*\{[\s\S]*--color-emerald-850:/);

  // Native select/option dark and light rules
  assert.match(css, /html\.dark\s+select\s+option/);
  assert.match(css, /select\s+option/);
  assert.match(css, /color-scheme:\s*dark/);
});

test('No source file uses broken dynamic dark:${...} Tailwind class interpolation or undefined half-step shades', () => {
  const srcFiles = walkSrc(path.resolve(process.cwd(), 'src'));
  const definedCustomShades = new Set([
    'stone-150',
    'stone-250',
    'stone-750',
    'stone-850',
    'emerald-850',
  ]);
  const halfStepRegex =
    /\b(?:bg|text|border|from|to|via|ring|divide|outline|fill|stroke|shadow|placeholder|decoration|accent|caret)-((?:stone|slate|gray|zinc|neutral|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:25|75|150|250|350|450|550|650|750|850|925|975))\b/g;

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file);

    assert.doesNotMatch(
      content,
      /dark:\$\{/,
      `${rel} must not use dynamic dark:\${...} class interpolation (Tailwind cannot scan it)`
    );

    let match: RegExpExecArray | null;
    while ((match = halfStepRegex.exec(content)) !== null) {
      const shade = match[1];
      assert.ok(
        definedCustomShades.has(shade),
        `${rel} references undefined Tailwind shade "${shade}" not present in src/index.css @theme`
      );
    }
  }
});

test('Category styles define statically scannable dark: classes on every darkBadge token', () => {
  for (const [name, style] of Object.entries(DEFAULT_CATEGORY_STYLES)) {
    assert.match(style.darkBadge, /\bdark:bg-/, `Category "${name}" darkBadge missing dark:bg-`);
    assert.match(style.darkBadge, /\bdark:text-/, `Category "${name}" darkBadge missing dark:text-`);
    assert.match(style.darkBadge, /\bdark:border-/, `Category "${name}" darkBadge missing dark:border-`);
  }

  const customStyle = getCategoryStyle('Custom Subject');
  assert.match(customStyle.darkBadge, /\bdark:bg-/);
  assert.match(customStyle.darkBadge, /\bdark:text-/);
  assert.match(customStyle.darkBadge, /\bdark:border-/);
});

test('CategorySelector renders complete Light and Dark mode utility classes', () => {
  const html = renderToStaticMarkup(
    React.createElement(CategorySelector, {
      value: 'SSC CGL',
      onChange: () => {},
    })
  );

  assert.match(html, /bg-white dark:bg-stone-850/);
  assert.match(html, /text-stone-900 dark:text-stone-100/);
  assert.match(html, /border-stone-300 dark:border-stone-700/);
});

test('ProductivityDashboard weekly cards and storageService grade badges include dark-mode classes', () => {
  const dashboardSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ProductivityDashboard.tsx'),
    'utf8'
  );
  // Ensure Weekly Summary cards and Subject-Wise Study Time card have dark surfaces
  assert.doesNotMatch(
    dashboardSrc,
    /className="bg-white rounded-xl p-4 border border-stone-200 shadow-xs flex flex-col justify-between"/
  );
  assert.doesNotMatch(
    dashboardSrc,
    /className="bg-white rounded-2xl border border-indigo-200/
  );
  assert.match(
    dashboardSrc,
    /bg-white dark:bg-stone-900 rounded-2xl border border-indigo-200 dark:border-indigo-900\/60/
  );

  const storageSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/storageService.ts'),
    'utf8'
  );
  assert.match(storageSrc, /gradeColor = 'text-emerald-800 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-950\/60/);
  assert.match(storageSrc, /gradeColor = 'text-stone-700 dark:text-stone-300 bg-stone-100 dark:bg-stone-800/);
});

test('Theme toggle helpers cycle cleanly between light and dark with stable storage key', () => {
  assert.equal(THEME_STORAGE_KEY, 'app_theme');
  assert.equal(getNextTheme('light'), 'dark');
  assert.equal(getNextTheme('dark'), 'light');
});
