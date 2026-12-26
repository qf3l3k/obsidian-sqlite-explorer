import type { SqlValue } from "sql.js";
import type { CellLinks } from "../ui/QueryResultRenderer";
import { formatChartNumber, type ChartData } from "./chartData";
import { formatLabel, renderLegend, seriesColor } from "./chartParts";

// Labels of this size and up are shortened. The tooltip has the full number.
const COMPACT_FROM = 1_000_000;

/** Draws horizontal bars, one row per label, in query order. */
export function renderBarChart(container: HTMLElement, data: ChartData, links: CellLinks): void {
  renderLegend(container, data.series);

  const values = data.series.flatMap((series) => series.values.filter((value) => value !== null));
  const low = values.reduce((a, b) => Math.min(a, b), 0);
  const high = values.reduce((a, b) => Math.max(a, b), 0);
  const toPercent = (value: number): number => (high > low ? ((value - low) / (high - low)) * 100 : 0);

  const chart = container.createDiv({ cls: "sqlite-chart-bars" });
  chart.toggleClass("has-negative-values", low < 0);

  data.labels.forEach((label, row) => {
    renderLabel(chart, label, links);
    const track = chart.createDiv({ cls: "sqlite-chart-track" });
    const plot = track.createDiv({ cls: "sqlite-chart-track-plot" });
    plot.setCssProps({ "--zero": `${toPercent(0)}%` });

    data.series.forEach((series, index) => {
      const value = series.values[row];
      const lane = plot.createDiv({ cls: "sqlite-chart-lane" });
      const description = value === null ? "no value" : formatChartNumber(value);
      // Obsidian shows aria-label as a tooltip.
      lane.setAttr("aria-label", `${formatLabel(label)}\n${series.name}: ${description}`);

      const start = Math.min(toPercent(0), toPercent(value ?? 0));
      const end = Math.max(toPercent(0), toPercent(value ?? 0));
      const isNegative = value !== null && value < 0;
      lane.setCssProps({ "--start": `${start}%`, "--end": `${end}%`, "--series": seriesColor(index) });
      lane.toggleClass("is-negative", isNegative);
      if (value !== null) lane.createDiv({ cls: "sqlite-chart-bar" });
      lane.createEl("span", {
        text: value === null ? "–" : formatChartNumber(value, Math.abs(value) >= COMPACT_FROM),
        cls: "sqlite-chart-bar-value"
      });
    });
  });
}

function renderLabel(chart: HTMLElement, label: SqlValue, links: CellLinks): void {
  const cell = chart.createDiv({ cls: "sqlite-chart-bar-label" });
  if (!links.renderLink(cell, label, 0)) cell.setText(formatLabel(label));
}
