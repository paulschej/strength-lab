function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getMuscleVisual(info, isMultiWeek) {
  if (!info || info.effective_sets <= 0) {
    return { fill: "var(--muscle-idle)", opacity: 0.92, cls: "none", glow: false };
  }
  const val = isMultiWeek ? info.weekly_sets : info.effective_sets;
  if (info.status === "Optimal") {
    return { fill: "var(--emerald)", opacity: Math.min(1, 0.78 + (val - 10) / 40), cls: "optimal", glow: true };
  }
  if (info.status === "High (>20)") {
    return { fill: "var(--rose)", opacity: 0.95, cls: "high", glow: true };
  }
  return { fill: "var(--amber)", opacity: Math.min(0.96, 0.52 + (val / 10) * 0.42), cls: "low", glow: true };
}

// Smooth organic right-half silhouette mirrored around x=110 (viewBox 0 0 220 440)
const BODY_SILHOUETTE_HALF = `
  M 110 14
  C 122 14, 129 24, 128 38
  C 127 50, 121 57, 119 62
  C 119 68, 125 72, 138 76
  C 152 80, 163 87, 167 101
  C 171 118, 174 137, 177 155
  C 181 174, 186 195, 189 211
  C 193 221, 194 233, 188 239
  C 183 242, 178 238, 176 230
  C 174 224, 174 218, 172 212
  C 167 194, 162 174, 159 156
  C 156 144, 152 132, 148 122
  C 146 138, 142 158, 139 178
  C 138 188, 143 199, 147 213
  C 152 234, 153 262, 147 290
  C 145 300, 143 308, 143 318
  C 147 336, 146 360, 139 384
  C 137 394, 136 403, 138 411
  C 142 417, 144 423, 138 426
  C 130 428, 121 424, 120 416
  C 120 406, 121 394, 120 382
  C 117 360, 116 336, 118 314
  C 118 304, 117 296, 118 286
  C 118 264, 116 242, 112 224
  C 111 221, 110 220, 110 220
  Z
`;

// Muscle paths defined on the right half (x >= 110), mirrored cleanly onto left half
const FRONT_MUSCLES = [
  {
    muscle: "Upper Chest",
    paths: ["M 111.5 82 C 123 81, 138 83, 146 89 C 143 96, 132 97, 111.5 96 Z"],
  },
  {
    muscle: "Mid/Lower Chest",
    paths: ["M 111.5 98 C 128 98, 142 97, 147 93 C 148 106, 144 120, 132 123 C 121 125, 113 121, 111.5 116 Z"],
  },
  {
    muscle: "Front Delts",
    paths: ["M 147 84 C 155 86, 160 93, 159 107 C 154 114, 149 115, 147 109 C 146 99, 146 91, 147 84 Z"],
  },
  {
    muscle: "Side Delts",
    paths: ["M 157 86 C 165 92, 168 104, 166 118 C 161 117, 158 113, 159 105 C 160 97, 159 90, 157 86 Z"],
  },
  {
    muscle: "Biceps",
    paths: ["M 152 117 C 159 118, 165 123, 168 136 C 170 146, 169 156, 163 160 C 157 157, 154 146, 151 132 C 150 125, 150 120, 152 117 Z"],
  },
  {
    muscle: "Forearms / Brachialis",
    paths: ["M 164 162 C 171 161, 176 168, 180 185 C 183 196, 185 206, 181 210 C 176 211, 172 203, 168 190 C 164 178, 161 168, 164 162 Z"],
  },
  {
    muscle: "Abs / Core",
    paths: [
      "M 112 126 C 118 126, 125 127, 126 132 L 125 144 C 121 146, 115 146, 112 144 Z",
      "M 112 148 C 118 148, 124 148, 125 152 L 124 165 C 120 167, 115 167, 112 165 Z",
      "M 112 169 C 118 169, 123 170, 124 174 L 121 194 C 117 198, 113 197, 112 192 Z",
      "M 129 128 C 136 127, 141 134, 141 148 C 141 164, 138 179, 134 190 C 130 188, 127 176, 127 160 C 127 146, 128 135, 129 128 Z",
    ],
  },
  {
    muscle: "Quads",
    paths: ["M 134 205 C 144 214, 149 236, 147 264 C 145 282, 140 296, 132 301 C 124 301, 120 290, 121 272 C 122 248, 126 224, 134 205 Z"],
  },
  {
    muscle: "Adductors",
    paths: ["M 114 221 C 121 220, 126 226, 124 246 C 122 266, 120 282, 117 288 C 114 272, 113 246, 114 221 Z"],
  },
];

const BACK_MUSCLES = [
  {
    muscle: "Upper Back / Traps",
    paths: ["M 111.5 66 C 117 68, 124 74, 138 80 C 142 85, 143 97, 139 112 C 132 124, 120 132, 111.5 136 Z"],
  },
  {
    muscle: "Rear Delts",
    paths: ["M 143 83 C 154 84, 163 92, 164 108 C 161 116, 152 117, 146 111 C 143 102, 142 91, 143 83 Z"],
  },
  {
    muscle: "Triceps",
    paths: ["M 152 117 C 160 117, 167 124, 169 139 C 171 150, 169 159, 162 162 C 156 158, 152 146, 150 132 C 149 124, 150 120, 152 117 Z"],
  },
  {
    muscle: "Forearms / Brachialis",
    paths: ["M 164 162 C 171 161, 176 168, 180 185 C 183 196, 185 206, 181 210 C 176 211, 172 203, 168 190 C 164 178, 161 168, 164 162 Z"],
  },
  {
    muscle: "Lats",
    paths: ["M 142 114 C 147 122, 147 142, 141 164 C 138 173, 132 178, 127 174 C 126 158, 129 138, 137 122 Z"],
  },
  {
    muscle: "Lower Back / Erectors",
    paths: ["M 111.5 139 C 119 138, 125 142, 126 156 C 127 170, 126 184, 122 190 C 117 192, 113 190, 111.5 186 Z"],
  },
  {
    muscle: "Glutes",
    paths: ["M 112 192 C 124 190, 139 195, 145 210 C 148 224, 144 240, 131 244 C 120 247, 113 241, 112 232 Z"],
  },
  {
    muscle: "Hamstrings",
    paths: ["M 117 246 C 127 248, 140 245, 145 239 C 147 262, 145 286, 139 304 C 132 308, 123 306, 119 298 C 116 282, 115 262, 117 246 Z"],
  },
  {
    muscle: "Calves",
    paths: ["M 122 320 C 130 317, 139 322, 142 338 C 144 354, 140 372, 133 386 C 128 389, 124 385, 122 374 C 119 356, 118 334, 122 320 Z"],
  },
];

function renderSymmetricGroup(musclesSpec, byName, isMultiWeek) {
  const buildHalf = (mirrored) => {
    const inner = musclesSpec
      .map(({ muscle, paths }) => {
        const info = byName[muscle];
        const vis = getMuscleVisual(info, isMultiWeek);
        const cls = `bm-region ${vis.glow ? "bm-active-fill" : ""} bm-status-${vis.cls}`;
        return paths
          .map(
            (d) =>
              `<path class="${cls}" data-muscle="${esc(muscle)}" d="${d}" fill="${vis.fill}" fill-opacity="${vis.opacity}" />`
          )
          .join("");
      })
      .join("");
    return mirrored ? `<g transform="translate(220,0) scale(-1,1)">${inner}</g>` : `<g>${inner}</g>`;
  };
  return buildHalf(false) + buildHalf(true);
}

function buildMiniViewHTML(info, isMultiWeek) {
  if (!info) {
    return `<div class="bm-empty-mini">Hover or tap any muscle to inspect exercises worked.</div>`;
  }
  const val = isMultiWeek ? info.weekly_sets : info.effective_sets;
  const unit = isMultiWeek ? "sets/wk" : "eff. sets";
  const cls =
    info.status === "Optimal" ? "optimal" : info.status === "High (>20)" ? "high" : info.status === "Low (<10)" ? "low" : "none";
  const exList = info.exercises || [];

  const rowsHtml =
    exList.length > 0
      ? `
        <div class="bm-ex-list">
          ${exList
            .map(
              (ex) => `
            <div class="bm-ex-item">
              <div class="bm-ex-left">
                <span class="bm-ex-name">${esc(ex.exercise_name)}</span>
                <span class="badge ${ex.role === "Primary" ? "badge-info" : "badge-none"}" style="font-size:10px;padding:1px 6px">${esc(ex.role)}</span>
              </div>
              <div class="bm-ex-right num">
                <span class="bm-ex-math">${ex.raw_sets} × ${ex.volume_factor} = <strong>${ex.fractional_sets}</strong></span>
              </div>
            </div>
          `
            )
            .join("")}
        </div>
      `
      : `<div class="bm-empty-mini">No effective exercises logged for this muscle in the selected period.</div>`;

  return `
    <div class="bm-mini-head">
      <div>
        <strong>${esc(info.isolated_muscle)}</strong>
        <span class="bm-mini-group">${esc(info.muscle_group)}</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px">
        <span class="num" style="font-weight:750;font-size:12.5px">${val} ${unit}</span>
        <span class="badge badge-${cls}">${esc(info.status)}</span>
      </div>
    </div>
    ${rowsHtml}
  `;
}

export function renderBodyHeatmap(container, muscleVolume, { isMultiWeek = false, onSelectMuscle = null } = {}) {
  const byName = Object.fromEntries((muscleVolume || []).map((m) => [m.isolated_muscle, m]));
  const worked = (muscleVolume || []).filter((m) => m.effective_sets > 0).sort((a, b) => b.effective_sets - a.effective_sets);
  const initialMuscle = worked[0]?.isolated_muscle || null;

  container.innerHTML = `
    <div class="bodymap-wrap">
      <div class="bodymap-figures" id="bmFiguresArea">
        <div class="bm-col">
          <div class="bm-view-label">Anterior</div>
          <svg viewBox="0 0 220 440" class="bm-svg" aria-label="Anterior muscle map">
            <g class="bm-silhouette">
              <path d="${BODY_SILHOUETTE_HALF}" />
              <path d="${BODY_SILHOUETTE_HALF}" transform="translate(220,0) scale(-1,1)" />
            </g>
            ${renderSymmetricGroup(FRONT_MUSCLES, byName, isMultiWeek)}
          </svg>
        </div>

        <div class="bm-col">
          <div class="bm-view-label">Posterior</div>
          <svg viewBox="0 0 220 440" class="bm-svg" aria-label="Posterior muscle map">
            <g class="bm-silhouette">
              <path d="${BODY_SILHOUETTE_HALF}" />
              <path d="${BODY_SILHOUETTE_HALF}" transform="translate(220,0) scale(-1,1)" />
            </g>
            ${renderSymmetricGroup(BACK_MUSCLES, byName, isMultiWeek)}
          </svg>
        </div>

        <div id="bmHoverCard" class="bm-popover hidden"></div>
      </div>

      <div class="bm-miniview-card" id="bmMiniView">
        ${buildMiniViewHTML(initialMuscle ? byName[initialMuscle] : null, isMultiWeek)}
      </div>

      <div class="bm-legend">
        <span><i class="legend-dot" style="background:var(--muscle-idle)"></i>No stimulus</span>
        <span><i class="legend-dot" style="background:var(--amber)"></i>Low (&lt;10/wk)</span>
        <span><i class="legend-dot" style="background:var(--emerald)"></i>Optimal (10–20/wk)</span>
        <span><i class="legend-dot" style="background:var(--rose)"></i>High (&gt;20/wk)</span>
      </div>
    </div>
  `;

  const figuresArea = container.querySelector("#bmFiguresArea");
  const popover = container.querySelector("#bmHoverCard");
  const miniView = container.querySelector("#bmMiniView");
  const regions = container.querySelectorAll(".bm-region");

  const selectMuscle = (muscleName, notify = true) => {
    regions.forEach((r) => r.classList.toggle("active", r.dataset.muscle === muscleName));
    const info = byName[muscleName];
    miniView.innerHTML = buildMiniViewHTML(info, isMultiWeek);
    if (notify && onSelectMuscle) onSelectMuscle(muscleName);
  };

  if (initialMuscle) {
    selectMuscle(initialMuscle, false);
  }

  regions.forEach((el) => {
    el.addEventListener("mouseenter", () => {
      const m = el.dataset.muscle;
      selectMuscle(m, true);
      popover.innerHTML = buildMiniViewHTML(byName[m], isMultiWeek);
      popover.classList.remove("hidden");
    });

    el.addEventListener("mousemove", (e) => {
      const rect = figuresArea.getBoundingClientRect();
      const cardW = 248;
      let x = e.clientX - rect.left + 16;
      if (x + cardW > rect.width) {
        x = Math.max(8, e.clientX - rect.left - cardW - 14);
      }
      const y = Math.min(rect.height - 90, Math.max(8, e.clientY - rect.top - 24));
      popover.style.left = `${x}px`;
      popover.style.top = `${y}px`;
    });

    el.addEventListener("mouseleave", () => {
      popover.classList.add("hidden");
    });

    el.addEventListener("click", () => {
      selectMuscle(el.dataset.muscle, true);
    });
  });

  return {
    highlightExternal(muscleName) {
      selectMuscle(muscleName, false);
    },
  };
}
