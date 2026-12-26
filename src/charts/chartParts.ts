import type { SqlValue } from "sql.js";
import { formatCellAsText } from "../ui/exportHelpers";
import type { ChartSeries } from "./chartData";

export function seriesColor(index: number): string {
  return `var(--sqlite-series-${index + 1})`;
}

export function formatLabel(label: SqlValue): string {
  return formatCellAsText(label) || "(empty)";
}

/** Names the series. A single series is already named by the query. */
export function renderLegend(container: HTMLElement, series: ChartSeries[]): void {
  if (series.length < 2) return;

  const legend = container.createDiv({ cls: "sqlite-chart-legend" });
  series.forEach(({ name }, index) => {
    const item = legend.createDiv({ cls: "sqlite-chart-legend-item" });
    item.createEl("span", { cls: "sqlite-chart-key" }).setCssProps({ "--series": seriesColor(index) });
    item.createEl("span", { text: name });
  });
}
