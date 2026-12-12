import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TodayTasksPage } from '../src/components/TodayTasksPage';
import { Header } from '../src/components/Header';
import { DailySummaryItem } from '../src/types';

describe('Today Tasks Page & Header Today Navigation', () => {
  const dummyItems: DailySummaryItem[] = [
    {
      id: 'task_cgl_math_1',
      title: 'SSC CGL Quantitative Aptitude Mock Sectional',
      category: 'SSC CGL',
      dueDate: '2026-11-01',
      duration: '45 min',
      completed: false,
      isHabit: false,
      isTopPriority: true,
      priorityRank: 1,
      isStudySession: true,
      studySubject: 'Quantitative Aptitude',
      studyTopic: 'Number Systems & Algebra',
    },
    {
      id: 'task_dsa_trees_2',
      title: 'Binary Tree Level Order Traversal & Inversion',
      category: 'Technical',
      dueDate: '2026-11-01',
      duration: '60 min',
      completed: true,
      isHabit: false,
      isTopPriority: false,
    },
    {
      id: 'habit_pranayama_3',
      title: 'Morning Meditation & Box Breathing',
      category: 'Health/Fitness',
      dueDate: '2026-11-01',
      duration: '15 min',
      completed: true,
      isHabit: true,
      habitId: 'hab_box_breath',
    },
  ];

  it('renders TodayTasksPage with clean today tasks, top priorities, and no calendar grid or extra side widgets', () => {
    let addClicked = false;
    let switchedToCalendar = false;

    const html = renderToStaticMarkup(
      React.createElement(TodayTasksPage, {
        todayDate: '2026-11-01',
        items: dummyItems,
        userName: 'Akhilesh',
        focusMinutesToday: 55,
        onToggleTask: () => {},
        onAddTask: () => {
          addClicked = true;
        },
        onEditTask: () => {},
        onDeleteTask: () => {},
        onOpenFocusModal: () => {},
        onSwitchToCalendar: () => {
          switchedToCalendar = true;
        },
      })
    );

    // 1. Must render clean Today's Tasks title & badge
    assert.ok(
      html.includes("Today&#x27;s Tasks") || html.includes("Today's Tasks"),
      'Must display Today’s Tasks header'
    );
    assert.ok(
      html.includes("Today&#x27;s Focused Execution") || html.includes("Today's Focused Execution"),
      'Must display focused execution badge'
    );

    // 2. Must render task titles and categories
    assert.ok(
      html.includes('SSC CGL Quantitative Aptitude Mock Sectional'),
      'Must display first task title'
    );
    assert.ok(
      html.includes('Binary Tree Level Order Traversal'),
      'Must display second task title'
    );
    assert.ok(
      html.includes('Morning Meditation &amp; Box Breathing') || html.includes('Morning Meditation & Box Breathing'),
      'Must display habit title'
    );

    // 3. Must render Top 3 non-negotiables section
    assert.ok(
      html.includes("Today&#x27;s Top 3 Non-Negotiable Priorities") || html.includes("Today's Top 3 Non-Negotiable Priorities"),
      'Must render Top 3 Priorities section'
    );

    // 4. Must render Add Task and Zen Focus buttons
    assert.ok(html.includes('id="today-add-task-btn"'), 'Must have today-add-task-btn');
    assert.ok(html.includes('id="today-zen-focus-btn"'), 'Must have today-zen-focus-btn');

    // 5. Must render Full Calendar switcher button
    assert.ok(html.includes('Full Calendar'), 'Must offer button to switch to Full Calendar');

    // 6. Must NOT contain extra bulky widgets from schedule view (calendar grid, consistency rule, quick notes)
    assert.ok(!html.includes('Consistency Rule'), 'Must NOT contain consistency rule text on clean today page');
    assert.ok(!html.includes('calendar-grid'), 'Must NOT contain calendar-grid ID on clean today page');
    assert.ok(!html.includes('Quick Notes'), 'Must NOT contain quick notes on clean today page');
  });

  it('Header renders Today button in segmented switcher and right controls', () => {
    const dummyUser = {
      id: 'usr_1',
      name: 'Akhilesh',
      email: 'user@example.com',
      createdAt: '2026-01-01',
    };

    const html = renderToStaticMarkup(
      React.createElement(Header, {
        user: dummyUser,
        currentStreak: 7,
        activeTab: 'today',
        onSelectTab: () => {},
        onGoToToday: () => {},
        onOpenHabitManager: () => {},
      })
    );

    // Segmented switcher & horizontal strip use single-source Today navigation without duplicate top-bar Today button
    assert.ok(html.includes('id="nav-tab-today"'), 'Must have nav-tab-today button');
    assert.ok(html.includes('id="nav-tab-schedule"'), 'Must have nav-tab-schedule button');
    assert.ok(html.includes('id="nav-tab-analytics"'), 'Must have nav-tab-analytics button');
    assert.ok(!html.includes('id="jump-today-btn"'), 'Must not duplicate Today button when nav-tab-today is active');
  });
});
