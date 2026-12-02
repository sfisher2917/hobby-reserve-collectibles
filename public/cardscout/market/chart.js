import { dayNumber } from "./analytics.js";

const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC", month: "short", day: "numeric",
});

export function priceChart(canvas, currency, { daily = false } = {}) {
  let points = [];
  const format = new Intl.NumberFormat("en-US", {
    style: "currency", currency, maximumFractionDigits: 2,
  });

  function draw() {
    if (canvas.hidden) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const priced = points.filter(point => point.price !== null);
    if (!width || !height || !priced.length) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.font = "11px system-ui";
    ctx.textBaseline = "middle";

    let min = priced[0].price;
    let max = min;
    for (const point of priced) {
      min = Math.min(min, point.price);
      max = Math.max(max, point.price);
    }
    const pad = Math.max((max - min) * 0.12, max * 0.025, 0.025);
    const floor = Math.max(0, min - pad);
    const ceiling = max + pad;
    const left = Math.max(52, ctx.measureText(format.format(ceiling)).width + 14);
    const right = width - 14;
    const top = 12;
    const bottom = height - 28;
    const first = dayNumber(points[0].date);
    const last = dayNumber(points.at(-1).date);
    const x = day => first === last ? (left + right) / 2 : left + (day - first) / (last - first) * (right - left);
    const y = price => bottom - (price - floor) / (ceiling - floor) * (bottom - top);

    ctx.strokeStyle = "#35352f";
    ctx.fillStyle = "#c0bcb0";
    ctx.textAlign = "right";
    for (let step = 0; step <= 4; step++) {
      const price = floor + (ceiling - floor) * step / 4;
      const lineY = y(price);
      ctx.beginPath();
      ctx.moveTo(left, lineY);
      ctx.lineTo(right, lineY);
      ctx.stroke();
      ctx.fillText(format.format(price), left - 8, lineY);
    }

    const tickCount = Math.min(Math.max(2, Math.floor((right - left) / 82)), last - first + 1, 5);
    for (let i = 0; i < tickCount; i++) {
      const tick = tickCount === 1 ? first : Math.round(first + (last - first) * i / (tickCount - 1));
      ctx.textAlign = tickCount === 1 ? "center" : i === 0 ? "left" : i === tickCount - 1 ? "right" : "center";
      ctx.fillText(shortDate.format(new Date(tick * 86_400_000)), x(tick), bottom + 16);
    }

    ctx.lineWidth = 2;
    ctx.strokeStyle = "#d5b574";
    ctx.beginPath();
    let previous = null;
    for (const point of points) {
      const day = dayNumber(point.date);
      if (point.price === null) {
        previous = null;
        continue;
      }
      if (previous === null || (daily && day - previous > 1)) ctx.moveTo(x(day), y(point.price));
      else ctx.lineTo(x(day), y(point.price));
      previous = day;
    }
    ctx.stroke();

    ctx.fillStyle = "#efd193";
    for (const point of priced) {
      ctx.beginPath();
      ctx.arc(x(dayNumber(point.date)), y(point.price), priced.length === 1 ? 5 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const observer = new ResizeObserver(draw);
  observer.observe(canvas.parentElement);
  return next => {
    points = next;
    draw();
  };
}
