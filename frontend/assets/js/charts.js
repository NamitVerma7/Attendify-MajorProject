/* Shared Chart.js palette adhering strictly to the Natural Green & Off-White system */
export const CHART_PALETTE = Object.freeze({
  forest: '#294B32',
  primary: '#52734D',
  sage: '#A3B18A',
  sageSoft: '#DCE4D1',
  success: '#548B50',
  warning: '#D49A43',
  danger: '#C45C50',
  grid: '#E4E8DE',
  text: '#777D72',
});

export function createGreenChart(canvas, config) {
  if (!window.Chart || !canvas) return null;
  const ctx = canvas.getContext('2d');
  return new window.Chart(ctx, {
    ...config,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: { color: CHART_PALETTE.text, font: { family: 'Inter, sans-serif', size: 12 } },
        },
        ...(config.options?.plugins || {}),
      },
      scales: config.options?.scales || {
        x: {
          grid: { color: CHART_PALETTE.grid, drawBorder: false },
          ticks: { color: CHART_PALETTE.text },
        },
        y: {
          grid: { color: CHART_PALETTE.grid, drawBorder: false },
          ticks: { color: CHART_PALETTE.text },
        },
      },
    },
  });
}

