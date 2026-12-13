import { expect, it } from 'vitest';
import { createDashboard } from '@moonshot-ai/app-core/api';
import { arrangeDashboardCards, overlaps, placeDashboardCard } from '../src/dashboard/dashboardLayout';

it('moves a card to the requested grid cell, pushes collisions down, and preserves free geometry', () => {
  const board = createDashboard('Test', true);
  const selected = board.placements[1]!;
  const placed = placeDashboardCard(board.placements, selected.id, { x: 4, y: 3, w: 4, h: 7 });
  expect(placed.find(item => item.id === selected.id)?.grid).toEqual({ x: 4, y: 3, w: 4, h: 7 });
  for (let index = 0; index < placed.length; index++) {
    for (const other of placed.slice(index + 1)) expect(overlaps(placed[index]!.grid, other.grid)).toBe(false);
  }
  expect(placed.map(item => item.free)).toEqual(board.placements.map(item => item.free));
  expect(board.placements[1]?.grid.x).toBe(0);
});

it('keeps resized cards within twelve columns and arranges without overwriting free layout', () => {
  const board = createDashboard('Test', true);
  const selected = board.placements[1]!;
  const resized = placeDashboardCard(board.placements, selected.id, { x: 11, y: 3, w: 6, h: 9 });
  expect(resized[1]?.grid).toEqual({ x: 6, y: 3, w: 6, h: 9 });
  const arranged = arrangeDashboardCards(resized);
  expect(arranged.map(item => item.free)).toEqual(board.placements.map(item => item.free));
  expect(arranged.every(item => item.grid.x + item.grid.w <= 12)).toBe(true);
});
