import {
  chooseLabelledRows,
  chooseTicks,
  formatChartNumber,
  positionLabels,
  shortenTimeLabels,
  splitAtGaps,
  type ChartData
} from "./chartData";
import { formatLabel, renderLegend, seriesColor } from "./chartParts";

// Everything is placed in percentages, so the chart follows the width of the
// note without measuring it. Only the lines are SVG, stretched to fit.
const VIEW_BOX_SIZE = 1000;

/** Draws one line per series, with a readout that follows the pointer or arrow keys. */
export function renderLineChart(container: HTMLElement, data: ChartData): void {
  renderLegend(container, data.series);

  const layout = positionLabels(data.labels);
  const { order, positions } = layout;
  const ticks = chooseTicks(data.series.flatMap((series) => series.values.filter((value) => value !== null)));
  const lowest = ticks[0];
  const highest = ticks[ticks.length - 1];
  const toX = (row: number): number => positions[row] * 100;
  const toY = (value: number): number => (1 - (value - lowest) / (highest - lowest)) * 100;

  const plot = container.createDiv({ cls: "sqlite-chart-plot" });
  plot.tabIndex = 0;
  plot.setAttr("role", "img");
  plot.setAttr(
    "aria-roledescription",
    `Line chart of ${data.series.map(({ name }) => name).join(", ")} by ${data.labelName}. Use arrow keys to read values.`
  );

  const isCompact = Math.max(Math.abs(lowest), Math.abs(highest)) >= 10_000;
  for (const tick of ticks) {
    const line = plot.createDiv({ cls: "sqlite-chart-gridline" });
    line.toggleClass("is-baseline", tick === 0);
    line.setCssProps({ "--y": `${toY(tick)}%` });
    line.createEl("span", { text: formatChartNumber(tick, isCompact), cls: "sqlite-chart-y-label" });
  }

  renderXLabels(plot, data, layout, toX);

  const svg = plot.createSvg("svg", {
    cls: "sqlite-chart-lines",
    attr: { viewBox: `0 0 ${VIEW_BOX_SIZE} ${VIEW_BOX_SIZE}`, preserveAspectRatio: "none", "aria-hidden": "true" }
  });

  data.series.forEach(({ values }, index) => {
    const runs = splitAtGaps(order, values);
    runs.forEach((run, runIndex) => {
      const points = run.map((row) => ({ x: toX(row), y: toY(values[row] ?? 0) }));
      const scale = VIEW_BOX_SIZE / 100;
      const path = svg.createSvg("path", {
        attr: { d: `M${points.map(({ x, y }) => `${(x * scale).toFixed(2)},${(y * scale).toFixed(2)}`).join("L")}` }
      });
      path.style.setProperty("--series", seriesColor(index));

      // A value between two gaps has no line, so it needs a dot to be visible.
      if (run.length === 1 || runIndex === runs.length - 1) {
        const { x, y } = points[points.length - 1];
        renderDot(plot, x, y, index);
      }
    });
  });

  addReadout(plot, data, order, toX, toY);
}

function renderDot(container: HTMLElement, x: number, y: number, seriesIndex: number): void {
  container
    .createDiv({ cls: "sqlite-chart-dot" })
    .setCssProps({ "--x": `${x}%`, "--y": `${y}%`, "--series": seriesColor(seriesIndex) });
}

function renderXLabels(
  plot: HTMLElement,
  data: ChartData,
  layout: ReturnType<typeof positionLabels>,
  toX: (row: number) => number
): void {
  const rows = chooseLabelledRows(layout);
  const fullLabels = rows.map((row) => formatLabel(data.labels[row]));
  const labels = layout.isTime ? shortenTimeLabels(fullLabels) : fullLabels;
  labels.forEach((label, index) => {
    // Two timestamps on the same day would repeat the same date.
    if (label === labels[index - 1]) return;
    const element = plot.createEl("span", { text: label, cls: "sqlite-chart-x-label" });
    element.setCssProps({ "--x": `${toX(rows[index])}%` });
    // Hidden in narrow notes, where there is no room for every label.
    element.toggleClass("is-optional", index % 2 === 1 && index < labels.length - 1);
  });
}

function addReadout(
  plot: HTMLElement,
  data: ChartData,
  order: number[],
  toX: (row: number) => number,
  toY: (value: number) => number
): void {
  const readout = plot.createDiv({ cls: "sqlite-chart-readout" });
  let activeIndex: number | null = null;

  const hide = (): void => {
    activeIndex = null;
    readout.empty();
  };

  const show = (index: number): void => {
    if (index === activeIndex) return;
    activeIndex = index;
    const row = order[index];
    const x = toX(row);

    readout.empty();
    readout.createDiv({ cls: "sqlite-chart-crosshair" }).setCssProps({ "--x": `${x}%` });
    data.series.forEach(({ values }, seriesIndex) => {
      const value = values[row];
      if (value !== null) renderDot(readout, x, toY(value), seriesIndex);
    });

    const tooltip = readout.createDiv({ cls: "sqlite-chart-tooltip", attr: { role: "status" } });
    tooltip.toggleClass("is-left", x > 50);
    tooltip.setCssProps({ "--x": `${x}%` });
    tooltip.createDiv({ text: formatLabel(data.labels[row]), cls: "sqlite-chart-tooltip-title" });
    data.series.forEach(({ name, values }, seriesIndex) => {
      const value = values[row];
      const line = tooltip.createDiv({ cls: "sqlite-chart-tooltip-row" });
      line.createEl("span", { cls: "sqlite-chart-line-key" }).setCssProps({ "--series": seriesColor(seriesIndex) });
      line.createEl("strong", { text: value === null ? "–" : formatChartNumber(value) });
      line.createEl("span", { text: name });
    });
  };

  const showNearest = (event: PointerEvent): void => {
    const bounds = plot.getBoundingClientRect();
    const pointer = ((event.clientX - bounds.left) / bounds.width) * 100;
    let nearest = 0;
    order.forEach((row, index) => {
      if (Math.abs(toX(row) - pointer) < Math.abs(toX(order[nearest]) - pointer)) nearest = index;
    });
    show(nearest);
  };
  plot.onpointermove = showNearest;
  plot.onpointerdown = showNearest;
  plot.onpointerleave = (event) => {
    // A finger leaves as soon as it is lifted, so keep the values readable
    // until another part of the note is tapped.
    if (event.pointerType !== "touch") hide();
  };
  plot.onblur = hide;
  plot.onkeydown = (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const start = activeIndex ?? (step > 0 ? -1 : order.length);
    show(Math.min(Math.max(start + step, 0), order.length - 1));
  };
}
