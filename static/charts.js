function createTooltip(container) {
  let tip = container.querySelector(".chart-tooltip");
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "chart-tooltip hidden";
    container.appendChild(tip);
  }
  return tip;
}

function attachHover(container, targets) {
  const tip = createTooltip(container);
  targets.forEach((el) => {
    el.addEventListener("mouseenter", () => {
      tip.innerHTML = el.dataset.tip || "";
      tip.classList.remove("hidden");
    });
    el.addEventListener("mousemove", (e) => {
      const rect = container.getBoundingClientRect();
      const x = Math.min(rect.width - 150, Math.max(8, e.clientX - rect.left + 12));
      const y = Math.max(8, e.clientY - rect.top - 42);
      tip.style.left = `${x}px`;
      tip.style.top = `${y}px`;
    });
    el.addEventListener("mouseleave", () => tip.classList.add("hidden"));
  });
}

export function renderLineChart(
  container,
  points,
  {
    labelKey = "date",
    valueKey = "max_e1rm",
    unit = "kg",
    color = "#10b981",
    emptyText = "Log at least 1 session to see progression",
  } = {}
) {
  if (!points || points.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>${emptyText}</p></div>`;
    return;
  }

  const w = 520;
  const h = 215;
  const pad = { top: 20, right: 20, bottom: 34, left: 46 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const vals = points.map((p) => Number(p[valueKey] || 0));
  const minVal = Math.min(...vals);
  const maxVal = Math.max(...vals);
  const yMin = minVal === maxVal ? Math.max(0, minVal * 0.8) : Math.max(0, minVal - (maxVal - minVal) * 0.15);
  const yMax = minVal === maxVal ? (maxVal === 0 ? 10 : maxVal * 1.2) : maxVal + (maxVal - minVal) * 0.15;

  const xAt = (i) => pad.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW);
  const yAt = (v) => pad.top + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;

  const gridLines = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const val = yMin + (1 - t) * (yMax - yMin);
      const y = pad.top + t * plotH;
      return `
        <line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3" />
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10.5">${Math.round(val * 10) / 10}</text>
      `;
    })
    .join("");

  const coords = points.map((p, i) => ({ x: xAt(i), y: yAt(Number(p[valueKey] || 0)), p }));
  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");
  const areaPath =
    points.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${pad.top + plotH} L ${coords[0].x} ${pad.top + plotH} Z`
      : "";

  const xLabels = coords
    .map((c, i) => {
      if (points.length > 7 && i % Math.ceil(points.length / 6) !== 0 && i !== points.length - 1) return "";
      const txt = String(c.p[labelKey]).slice(5);
      return `<text x="${c.x}" y="${h - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${txt}</text>`;
    })
    .join("");

  const dots = coords
    .map((c) => {
      const val = Number(c.p[valueKey] || 0);
      const tip = `<strong>${c.p[labelKey]}</strong><br/>${val} ${unit}`;
      return `
        <circle cx="${c.x}" cy="${c.y}" r="5" fill="${color}" stroke="var(--surface)" stroke-width="2" class="hover-pt" data-tip="${tip.replace(/"/g, "&quot;")}" style="cursor:pointer" />
      `;
    })
    .join("");

  const gradId = "grad_" + Math.random().toString(36).slice(2, 8);
  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="215" style="overflow:visible">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${color}" stop-opacity="0.28" />
          <stop offset="100%" stop-color="${color}" stop-opacity="0.01" />
        </linearGradient>
      </defs>
      ${gridLines}
      ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ""}
      ${points.length > 1 ? `<path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />` : ""}
      ${xLabels}
      ${dots}
    </svg>
  `;
  attachHover(container, container.querySelectorAll(".hover-pt"));
}

export function renderStackedKcalChart(container, sessions) {
  if (!sessions || sessions.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>No sessions in this period.</p></div>`;
    return;
  }

  const w = 520;
  const h = 215;
  const pad = { top: 18, right: 16, bottom: 34, left: 46 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxTotal = Math.max(50, ...sessions.map((s) => Number(s.total_kcal || 0))) * 1.15;
  const barSlot = plotW / sessions.length;
  const barW = Math.min(44, Math.max(12, barSlot * 0.56));

  const grid = [0, 0.25, 0.5, 0.75, 1]
    .map((t) => {
      const v = Math.round((1 - t) * maxTotal);
      const y = pad.top + t * plotH;
      return `
        <line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3" />
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10.5">${v}</text>
      `;
    })
    .join("");

  const bars = sessions
    .map((s, i) => {
      const cx = pad.left + barSlot * i + barSlot / 2;
      const x = cx - barW / 2;
      const hActive = (s.active_kcal / maxTotal) * plotH;
      const hRest = (s.rest_kcal / maxTotal) * plotH;
      const hEpoc = (s.epoc_kcal / maxTotal) * plotH;
      const yActive = pad.top + plotH - hActive;
      const yRest = yActive - hRest;
      const yEpoc = yRest - hEpoc;
      const tip = `<strong>${s.date}</strong> · ${s.title}<br/>Total: <b>${s.total_kcal} kcal</b><br/>Active: ${s.active_kcal} · Rest: ${s.rest_kcal} · EPOC: ${s.epoc_kcal}`;
      const label = String(s.date).slice(5);
      return `
        <g class="hover-bar" data-tip="${tip.replace(/"/g, "&quot;")}" style="cursor:pointer">
          <rect x="${x}" y="${yActive}" width="${barW}" height="${Math.max(0, hActive)}" rx="2" fill="#3b82f6" />
          <rect x="${x}" y="${yRest}" width="${barW}" height="${Math.max(0, hRest)}" rx="2" fill="#6366f1" />
          <rect x="${x}" y="${yEpoc}" width="${barW}" height="${Math.max(0, hEpoc)}" rx="3" fill="#10b981" />
        </g>
        <text x="${cx}" y="${h - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${label}</text>
      `;
    })
    .join("");

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="215">
      ${grid}
      ${bars}
    </svg>
    <div class="chart-legend">
      <span><i class="legend-dot" style="background:#3b82f6"></i>Active Work</span>
      <span><i class="legend-dot" style="background:#6366f1"></i>Rest</span>
      <span><i class="legend-dot" style="background:#10b981"></i>EPOC</span>
    </div>
  `;
  attachHover(container, container.querySelectorAll(".hover-bar"));
}

export function renderBarChart(
  container,
  items,
  { labelKey = "week_start", valueKey = "effective_sets", unit = "effective sets", color = "#10b981" } = {}
) {
  if (!items || items.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>No data in this period.</p></div>`;
    return;
  }

  const w = 520;
  const h = 205;
  const pad = { top: 18, right: 16, bottom: 34, left: 46 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const maxV = Math.max(10, ...items.map((x) => Number(x[valueKey] || 0))) * 1.15;
  const slot = plotW / items.length;
  const barW = Math.min(46, Math.max(14, slot * 0.55));

  const grid = [0, 0.5, 1]
    .map((t) => {
      const v = Math.round((1 - t) * maxV);
      const y = pad.top + t * plotH;
      return `
        <line x1="${pad.left}" y1="${y}" x2="${w - pad.right}" y2="${y}" stroke="var(--border)" stroke-dasharray="3,3" />
        <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="var(--text-muted)" font-size="10.5">${v}</text>
      `;
    })
    .join("");

  const bars = items
    .map((item, i) => {
      const v = Number(item[valueKey] || 0);
      const cx = pad.left + slot * i + slot / 2;
      const bh = (v / maxV) * plotH;
      const y = pad.top + plotH - bh;
      const sessLabel = item.sessions === 1 ? "session" : "sessions";
      const tip = `<strong>Week of ${item[labelKey]}</strong><br/>${v} ${unit} (${item.sessions || 0} ${sessLabel})`;
      return `
        <rect x="${cx - barW / 2}" y="${y}" width="${barW}" height="${Math.max(2, bh)}" rx="5" fill="${color}" class="hover-bar" data-tip="${tip.replace(/"/g, "&quot;")}" style="cursor:pointer" />
        <text x="${cx}" y="${h - 10}" text-anchor="middle" fill="var(--text-muted)" font-size="10.5">${String(item[labelKey]).slice(5)}</text>
      `;
    })
    .join("");

  container.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="205">${grid}${bars}</svg>`;
  attachHover(container, container.querySelectorAll(".hover-bar"));
}
