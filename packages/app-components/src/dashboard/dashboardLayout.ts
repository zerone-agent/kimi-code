import type { DashboardGridRect, DashboardPlacement } from '@moonshot-ai/app-core/api';

export const DASHBOARD_ROW_HEIGHT = 48;
export const DASHBOARD_GAP = 14;

export function overlaps(a: DashboardGridRect, b: DashboardGridRect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function placeDashboardCard(placements: DashboardPlacement[], id: string, rectangle: DashboardGridRect): DashboardPlacement[] {
  const result = structuredClone(placements);
  const selected = result.find(item => item.id === id);
  if (!selected) return result;
  selected.grid = {
    x: Math.max(0, Math.min(12 - rectangle.w, rectangle.x)),
    y: Math.max(0, Math.min(1000, rectangle.y)),
    w: Math.max(2, Math.min(12, rectangle.w)),
    h: Math.max(2, Math.min(40, rectangle.h)),
  };
  const settled = [selected];
  const others = result.filter(item => item.id !== id).toSorted((a, b) => a.grid.y - b.grid.y || a.grid.x - b.grid.x);
  for (const item of others) {
    let blockers = settled.filter(other => overlaps(item.grid, other.grid));
    while (blockers.length) {
      item.grid.y = Math.max(...blockers.map(other => other.grid.y + other.grid.h));
      blockers = settled.filter(other => overlaps(item.grid, other.grid));
    }
    if (item.grid.y > 1000) throw new Error('看板已达到布局高度上限，请先移除部分卡片。');
    settled.push(item);
  }
  return result;
}

export function arrangeDashboardCards(placements: DashboardPlacement[]): DashboardPlacement[] {
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  return placements.map(placement => {
    if (x + placement.grid.w > 12) {
      x = 0;
      y += rowHeight;
      rowHeight = 0;
    }
    const result = { ...placement, grid: { ...placement.grid, x, y } };
    x += placement.grid.w;
    rowHeight = Math.max(rowHeight, placement.grid.h);
    return result;
  });
}
