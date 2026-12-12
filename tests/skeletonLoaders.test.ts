import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatsBanner, StatsBannerSkeleton } from '../src/components/StatsBanner';
import { ActivityGrid, ActivityGridSkeleton } from '../src/components/ActivityGrid';
import { ProductivityStats } from '../src/types';

describe('Dashboard Widget Content Skeleton Loaders', () => {
  const dummyStats: ProductivityStats = {
    completedToday: 5,
    completedThisWeek: 28,
    completedThisMonth: 110,
    overallCompletionPercentage: 85,
    currentStreak: 12,
    longestStreak: 21,
    mostConsistentHabit: {
      id: 'h1',
      name: 'Morning Quant Problem Set',
      completionCount: 18,
      completionRate: 90,
    },
    streakStatus: {
      isAtRisk: false,
      isTodayFrozen: false,
      availableFreezes: 2,
    } as any,
  };

  const dummyDays = [
    {
      date: '2026-10-31',
      dayOfMonth: 31,
      totalItems: 4,
      completedItems: 4,
      percentage: 100,
      level: 'high' as const,
      isCurrentMonth: true,
      hasStudySession: true,
    },
  ];

  it('StatsBannerSkeleton renders 7 card placeholders with aria-busy="true"', () => {
    const html = renderToStaticMarkup(React.createElement(StatsBannerSkeleton));

    assert.ok(html.includes('id="stats-banner-skeleton"'), 'Must have stats-banner-skeleton id');
    assert.ok(html.includes('aria-busy="true"'), 'Must be marked as aria-busy="true"');
    assert.ok(html.includes('grid-cols-2'), 'Must preserve responsive grid');
    assert.ok(html.includes('lg:grid-cols-7'), 'Must match 7-card desktop layout');

    // Counts child card wrappers (should have 7 cards)
    const cardMatches = html.match(/min-h-\[102px\]/g);
    assert.equal(cardMatches?.length, 7, 'Must render exactly 7 metric card skeletons');

    // Verify shimmer animation class is applied
    assert.ok(html.includes('animate-skeleton-shimmer'), 'Must have animate-skeleton-shimmer class');
  });

  it('StatsBanner renders skeleton when isLoading is true, and real metrics when isLoading is false', () => {
    // 1. Loading state
    const loadingHtml = renderToStaticMarkup(
      React.createElement(StatsBanner, {
        stats: dummyStats,
        isLoading: true,
      })
    );
    assert.ok(loadingHtml.includes('id="stats-banner-skeleton"'), 'Loading state must show skeleton');
    assert.ok(!loadingHtml.includes('id="stat-productivity-score"'), 'Loading state must not show real score ID');
    assert.ok(!loadingHtml.includes('stat-current-streak'), 'Loading state must not show real streak ID');

    // 2. Loaded state
    const loadedHtml = renderToStaticMarkup(
      React.createElement(StatsBanner, {
        stats: dummyStats,
        productivityScore: 92,
        productivityGrade: 'A+',
        focusMinutesToday: 135,
        isLoading: false,
      })
    );
    assert.ok(!loadedHtml.includes('id="stats-banner-skeleton"'), 'Loaded state must not show skeleton');
    assert.ok(loadedHtml.includes('id="stat-productivity-score"'), 'Loaded state must show real score ID');
    assert.ok(loadedHtml.includes('id="stat-focus-time"'), 'Loaded state must show real focus time ID');
    assert.ok(loadedHtml.includes('id="stat-current-streak"'), 'Loaded state must show real current streak ID');
    assert.ok(loadedHtml.includes('92%'), 'Loaded state must display actual productivity score');
    assert.ok(loadedHtml.includes('2h 15m'), 'Loaded state must format focus hours');
  });

  it('ActivityGridSkeleton renders calendar header, weekdays, 35 day cells, and legend', () => {
    const html = renderToStaticMarkup(React.createElement(ActivityGridSkeleton));

    assert.ok(html.includes('id="activity-grid-skeleton"'), 'Must have activity-grid-skeleton id');
    assert.ok(html.includes('aria-busy="true"'), 'Must be marked as aria-busy="true"');

    // Check weekday labels
    assert.ok(html.includes('Mon'), 'Must include Mon column');
    assert.ok(html.includes('Sun'), 'Must include Sun column');

    // Check 35 cell placeholders (5 weeks x 7 days)
    const cellMatches = html.match(/h-12 sm:h-16 lg:h-18/g);
    assert.equal(cellMatches?.length, 35, 'Must render exactly 35 calendar cell skeletons');

    // Check legend items
    const legendMatches = html.match(/w-2\.5 h-2\.5 rounded/g);
    assert.ok(legendMatches && legendMatches.length >= 5, 'Must render 5 intensity level indicators in legend');

    // Verify shimmer animation class
    assert.ok(html.includes('animate-skeleton-shimmer'), 'Must have animate-skeleton-shimmer class');
  });

  it('ActivityGrid renders skeleton when isLoading is true, and real grid when isLoading is false', () => {
    // 1. Loading state
    const loadingHtml = renderToStaticMarkup(
      React.createElement(ActivityGrid, {
        monthName: 'October',
        year: 2026,
        days: dummyDays,
        selectedDate: '2026-10-31',
        todayDate: '2026-10-31',
        onSelectDate: () => {},
        onPrevMonth: () => {},
        onNextMonth: () => {},
        onCurrentMonth: () => {},
        isLoading: true,
      })
    );
    assert.ok(loadingHtml.includes('id="activity-grid-skeleton"'), 'Loading state must show calendar skeleton');
    assert.ok(!loadingHtml.includes('id="prev-month-btn"'), 'Loading state must not show active prev button ID');
    assert.ok(!loadingHtml.includes('id="cell-2026-10-31"'), 'Loading state must not show active cell ID');

    // 2. Loaded state
    const loadedHtml = renderToStaticMarkup(
      React.createElement(ActivityGrid, {
        monthName: 'October',
        year: 2026,
        days: dummyDays,
        selectedDate: '2026-10-31',
        todayDate: '2026-10-31',
        onSelectDate: () => {},
        onPrevMonth: () => {},
        onNextMonth: () => {},
        onCurrentMonth: () => {},
        isLoading: false,
      })
    );
    assert.ok(!loadedHtml.includes('id="activity-grid-skeleton"'), 'Loaded state must not show skeleton');
    assert.ok(loadedHtml.includes('id="prev-month-btn"'), 'Loaded state must show real prev button');
    assert.ok(loadedHtml.includes('id="today-month-btn"'), 'Loaded state must show real today button');
    assert.ok(loadedHtml.includes('id="next-month-btn"'), 'Loaded state must show real next button');
    assert.ok(loadedHtml.includes('id="cell-2026-10-31"'), 'Loaded state must show real day cell ID');
    assert.ok(loadedHtml.includes('October 2026'), 'Loaded state must show actual month name');
  });
});
