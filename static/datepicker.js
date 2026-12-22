const MONTHS_EN = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS_HDR = ["M", "T", "W", "T", "F", "S", "S"];

export function toISO(d) {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${da}`;
}

export function formatFriendlyDate(iso) {
  if (!iso) return "Select date";
  const parts = String(iso).split("-").map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return iso;
  const [y, m, d] = parts;
  return `${MONTHS_SHORT[m - 1] || m} ${d}, ${y}`;
}

export function openCalendarModal({ value, highlightedDates = [], title = "Select Date", onSelect }) {
  const today = new Date();
  const todayISO = toISO(today);
  const hlSet = new Set(highlightedDates || []);

  let selectedISO = value || todayISO;
  const initParts = selectedISO.split("-").map(Number);
  let viewYear = initParts[0] || today.getFullYear();
  let viewMonth = (initParts[1] || today.getMonth() + 1) - 1;

  const overlay = document.createElement("div");
  overlay.className = "cal-backdrop";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  document.body.appendChild(overlay);

  const close = () => overlay.remove();

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  const pick = (iso) => {
    selectedISO = iso;
    close();
    if (onSelect) onSelect(iso);
  };

  const render = () => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const twoDaysAgo = new Date(today);
    twoDaysAgo.setDate(today.getDate() - 2);

    let cells = "";
    for (let i = 0; i < startOffset; i++) {
      cells += `<div class="cal-cell empty"></div>`;
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const isSelected = iso === selectedISO;
      const isToday = iso === todayISO;
      const hasSession = hlSet.has(iso);
      cells += `
        <button type="button" class="cal-cell ${isSelected ? "selected" : ""} ${isToday ? "today" : ""}" data-iso="${iso}">
          <span class="num">${day}</span>
          ${hasSession ? `<i class="cal-dot"></i>` : ""}
        </button>
      `;
    }

    overlay.innerHTML = `
      <div class="cal-sheet">
        <div class="cal-top">
          <div>
            <div class="cal-title">${title}</div>
            <div class="cal-selected-preview">${formatFriendlyDate(selectedISO)}</div>
          </div>
          <button type="button" class="icon-btn" id="calClose">✕</button>
        </div>

        <div class="cal-quick-row">
          <button type="button" class="btn btn-secondary btn-xs" data-quick="${todayISO}">Today</button>
          <button type="button" class="btn btn-secondary btn-xs" data-quick="${toISO(yesterday)}">Yesterday</button>
          <button type="button" class="btn btn-secondary btn-xs" data-quick="${toISO(twoDaysAgo)}">2 days ago</button>
        </div>

        <div class="cal-nav">
          <button type="button" class="icon-btn" id="calPrev" aria-label="Previous month">‹</button>
          <div class="cal-month-label">${MONTHS_EN[viewMonth]} ${viewYear}</div>
          <button type="button" class="icon-btn" id="calNext" aria-label="Next month">›</button>
        </div>

        <div class="cal-weekdays">
          ${DAYS_HDR.map((d) => `<div>${d}</div>`).join("")}
        </div>

        <div class="cal-grid">${cells}</div>

        ${hlSet.size > 0 ? `<div class="cal-legend"><i class="cal-dot inline"></i> Logged workout day</div>` : ""}
      </div>
    `;

    overlay.querySelector("#calClose").onclick = close;
    overlay.querySelector("#calPrev").onclick = () => {
      viewMonth -= 1;
      if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
      render();
    };
    overlay.querySelector("#calNext").onclick = () => {
      viewMonth += 1;
      if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
      render();
    };
    overlay.querySelectorAll("[data-quick]").forEach((btn) => {
      btn.onclick = () => pick(btn.dataset.quick);
    });
    overlay.querySelectorAll("[data-iso]").forEach((btn) => {
      btn.onclick = () => pick(btn.dataset.iso);
    });
  };

  render();
}
