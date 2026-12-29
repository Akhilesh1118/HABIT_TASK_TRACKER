import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ANALYTICS_FILES = [
  'src/components/ProductivityDashboard.tsx',
  'src/components/PeakHourAnalyticsCard.tsx',
  'src/components/StudyTrendReportsPanel.tsx',
  'src/components/TaskVsStudyBarChart.tsx',
  'src/components/WeeklyReviewSummaryCard.tsx',
  'src/components/AICoachCard.tsx',
];

function readSource(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

test('Analytics modules use only valid Tailwind color stops and spacing utilities', () => {
  for (const file of ANALYTICS_FILES) {
    const src = readSource(file);
    assert.doesNotMatch(src, /\bstone-850\b/, `${file} must not use invalid stone-850`);
    assert.doesNotMatch(src, /\bstone-750\b/, `${file} must not use invalid stone-750`);
    assert.doesNotMatch(src, /\bemerald-850\b/, `${file} must not use invalid emerald-850`);
    assert.doesNotMatch(src, /\bpy-0\.2\b/, `${file} must not use invalid py-0.2`);
    assert.doesNotMatch(src, /\bslate-\d{2,3}\b/, `${file} should use stone-* palette instead of slate-*`);
  }
});

test('Analytics charts use dual-theme grid strokes and accessible chart wrappers', () => {
  for (const file of ANALYTICS_FILES.slice(0, 4)) {
    const src = readSource(file);
    assert.doesNotMatch(src, /stroke="#e7e5e4"/, `${file} must avoid light-only #e7e5e4 grid strokes`);
    assert.doesNotMatch(src, /stroke="#e2e8f0"/, `${file} must avoid light-only #e2e8f0 grid strokes`);
    assert.match(src, /role="img"/, `${file} should expose accessible role="img" chart summaries`);
  }
});

test('ProductivityDashboard exposes tablist semantics, stepper labels, formula aria-expanded, and zero-bar safety', () => {
  const src = readSource('src/components/ProductivityDashboard.tsx');
  assert.match(src, /role="tablist"/);
  assert.match(src, /id="analytics-daily-toggle-btn"[\s\S]{0,120}aria-selected=/);
  assert.match(src, /id="analytics-weekly-toggle-btn"[\s\S]{0,120}aria-selected=/);
  assert.match(src, /id="analytics-monthly-toggle-btn"[\s\S]{0,120}aria-selected=/);
  assert.match(src, /id="toggle-transparent-formula-btn"[\s\S]{0,120}aria-expanded=/);
  assert.match(src, /aria-label="Previous day"/);
  assert.match(src, /aria-label="Next day"/);
  assert.match(src, /aria-label="Previous week"/);
  assert.match(src, /aria-label="Next week"/);
  assert.match(src, /aria-label="Previous month"/);
  assert.match(src, /aria-label="Next month"/);
  assert.match(src, /storageService\.getDailyStudyTargetHours\(selectedDate\)/);
  assert.doesNotMatch(src, /width: `\$\{Math\.min\(100, Math\.max\(5, catPct\)\)\}%`/);
  assert.doesNotMatch(src, /width: `\$\{Math\.max\(8, pct\)\}%`/);
});

test('PeakHourAnalyticsCard exposes aria-pressed range controls and focus-visible rings', () => {
  const src = readSource('src/components/PeakHourAnalyticsCard.tsx');
  assert.match(src, /aria-pressed=\{isActive\}/);
  assert.match(src, /focus-visible:ring-2/);
  assert.match(src, /period\.sharePercent > 0 \? Math\.max\(4, period\.sharePercent\) : 0/);
});

test('TaskVsStudyBarChart exposes aria-pressed toggles, zero-ratio split safety, and mobile-scrollable 7-day strip', () => {
  const src = readSource('src/components/TaskVsStudyBarChart.tsx');
  assert.match(src, /id="chart-mode-grouped-btn"[\s\S]{0,100}aria-pressed=/);
  assert.match(src, /id="chart-mode-stacked-btn"[\s\S]{0,100}aria-pressed=/);
  assert.match(src, /id="chart-scope-completed-btn"[\s\S]{0,100}aria-pressed=/);
  assert.match(src, /id="chart-scope-all-btn"[\s\S]{0,100}aria-pressed=/);
  assert.match(src, /id="chart-window-trailing-btn"[\s\S]{0,100}aria-pressed=/);
  assert.match(src, /id="chart-window-calendar-btn"[\s\S]{0,100}aria-pressed=/);
  assert.match(src, /aria-pressed=\{day\.isSelected\}/);
  assert.match(src, /flex overflow-x-auto pb-1 sm:pb-0 sm:grid sm:grid-cols-7/);
  assert.doesNotMatch(src, /Math\.max\(5, totals\.studyRatio\)/);
  assert.doesNotMatch(src, /Math\.max\(5, totals\.taskRatio\)/);
});

test('StudyTrendReportsPanel includes inline legend and live copy announcement', () => {
  const src = readSource('src/components/StudyTrendReportsPanel.tsx');
  assert.match(src, /aria-live="polite"/);
  assert.match(src, /Goal met/);
  assert.match(src, /Below goal/);
  assert.match(src, /Daily target/);
});

test('WeeklyReviewSummaryCard and AICoachCard remove raw emojis and expose accessible controls', () => {
  const weekly = readSource('src/components/WeeklyReviewSummaryCard.tsx');
  assert.doesNotMatch(weekly, /[\u{1F3AF}\u{26A1}]/u, 'WeeklyReviewSummaryCard should not use raw emojis');
  assert.match(weekly, /role="tablist"/);
  assert.match(weekly, /role="tab"/);
  assert.match(weekly, /aria-selected=/);
  assert.match(weekly, /aria-live="polite"/);

  const coach = readSource('src/components/AICoachCard.tsx');
  assert.match(coach, /id="btn-coach-view-card"[\s\S]{0,100}aria-pressed=/);
  assert.match(coach, /id="btn-coach-view-raw"[\s\S]{0,100}aria-pressed=/);
  assert.match(coach, /aria-live="polite"/);
});
