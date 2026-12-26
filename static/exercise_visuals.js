// Crisp biomechanical SVG illustrations (64x64) + movement cues + search aliases for all 101+ exercises

const POSES = {
  squat: `
    <circle cx="32" cy="14" r="4.5" fill="currentColor"/>
    <line x1="12" y1="20" x2="52" y2="20" stroke="var(--primary)" stroke-width="2.8" stroke-linecap="round"/>
    <rect x="10" y="15" width="4" height="10" rx="1.5" fill="var(--primary)"/>
    <rect x="50" y="15" width="4" height="10" rx="1.5" fill="var(--primary)"/>
    <path d="M32 19 L30 35 L22 44 L24 56 M30 35 L40 44 L38 56" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M32 22 L23 20 M32 22 L41 20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M56 32 V48 M52 44 L56 49 L60 44" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  leg_press: `
    <path d="M10 46 L26 46 L16 32" fill="none" stroke="var(--border-strong)" stroke-width="2.5" stroke-linecap="round"/>
    <line x1="34" y1="34" x2="54" y2="14" stroke="var(--border-strong)" stroke-width="2" stroke-dasharray="3,2"/>
    <line x1="46" y1="12" x2="56" y2="22" stroke="var(--primary)" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="17" cy="28" r="4" fill="currentColor"/>
    <path d="M19 32 L26 43 L38 34 L49 19" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M40 16 L48 10 M43 10 L48 10 L48 15" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  lunge: `
    <circle cx="30" cy="13" r="4.5" fill="currentColor"/>
    <path d="M30 18 L30 35 L42 40 L43 56 M30 35 L20 46 L13 54" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M30 22 L24 34 M30 22 L36 34" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="20" y="34" width="7" height="3.2" rx="1.5" fill="var(--primary)"/>
    <rect x="33" y="34" width="7" height="3.2" rx="1.5" fill="var(--primary)"/>
    <path d="M54 24 V42 M50 38 L54 43 L58 38" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  leg_extension: `
    <path d="M14 24 V44 H32" fill="none" stroke="var(--border-strong)" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="20" cy="16" r="4.2" fill="currentColor"/>
    <path d="M20 21 L20 39 L34 39 L48 34" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="50" cy="34" r="3.5" fill="var(--primary)"/>
    <path d="M40 50 Q50 47 53 39 M49 41 L53 38 L55 43" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  leg_curl: `
    <line x1="10" y1="42" x2="50" y2="42" stroke="var(--border-strong)" stroke-width="3" stroke-linecap="round"/>
    <circle cx="16" cy="33" r="4" fill="currentColor"/>
    <path d="M20 36 L38 38 L46 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="48" cy="22" r="3.5" fill="var(--primary)"/>
    <path d="M54 36 Q55 26 48 18 M47 23 L48 18 L53 20" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  deadlift: `
    <circle cx="42" cy="20" r="4.2" fill="currentColor"/>
    <path d="M39 24 L25 32 L28 45 L26 56 M25 32 L21 45 L19 56" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M36 27 L38 46" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="38" cy="51" r="6" fill="none" stroke="var(--primary)" stroke-width="2.8"/>
    <path d="M52 44 V26 M48 30 L52 25 L56 30" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  hip_thrust: `
    <rect x="8" y="34" width="14" height="18" rx="2.5" fill="none" stroke="var(--border-strong)" stroke-width="2.2"/>
    <circle cx="15" cy="25" r="4" fill="currentColor"/>
    <path d="M19 30 L36 30 L45 38 L46 54" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="35" cy="27" r="5" fill="none" stroke="var(--primary)" stroke-width="2.6"/>
    <path d="M35 19 V10 M31 14 L35 9 L39 14" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  back_extension: `
    <path d="M18 54 L34 38 M26 46 L42 54" fill="none" stroke="var(--border-strong)" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="46" cy="22" r="4" fill="currentColor"/>
    <path d="M43 26 L32 37 L20 50" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M48 34 Q54 24 48 14 M46 19 L48 14 L53 17" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  hip_machine: `
    <circle cx="32" cy="14" r="4.2" fill="currentColor"/>
    <path d="M32 19 V34 M32 34 L21 44 L21 55 M32 34 L43 44 L43 55" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M14 44 H8 M11 40 L7 44 L11 48 M50 44 H56 M53 40 L57 44 L53 48" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  calf_raise: `
    <rect x="20" y="51" width="24" height="6" rx="2" fill="var(--border-strong)"/>
    <circle cx="32" cy="13" r="4.2" fill="currentColor"/>
    <path d="M32 18 V34 M28 34 L28 50 M36 34 L36 50" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <path d="M50 48 V32 M46 36 L50 31 L54 36" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  bench_flat: `
    <line x1="12" y1="44" x2="52" y2="44" stroke="var(--border-strong)" stroke-width="3" stroke-linecap="round"/>
    <line x1="18" y1="44" x2="18" y2="54" stroke="var(--border-strong)" stroke-width="2.4"/>
    <line x1="46" y1="44" x2="46" y2="54" stroke="var(--border-strong)" stroke-width="2.4"/>
    <circle cx="17" cy="37" r="4" fill="currentColor"/>
    <path d="M22 39 H44 L50 52" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M28 38 V22" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <line x1="18" y1="21" x2="38" y2="21" stroke="var(--primary)" stroke-width="3" stroke-linecap="round"/>
    <path d="M28 16 V8 M24 12 L28 7 L32 12" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  bench_incline: `
    <path d="M12 48 L36 30 M36 48 H50" fill="none" stroke="var(--border-strong)" stroke-width="3" stroke-linecap="round"/>
    <circle cx="21" cy="29" r="4" fill="currentColor"/>
    <path d="M24 33 L38 43 L48 53" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M28 35 L33 19" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <line x1="25" y1="18" x2="41" y2="18" stroke="var(--primary)" stroke-width="3" stroke-linecap="round"/>
    <path d="M33 14 V7 M29 10 L33 6 L37 10" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  chest_fly: `
    <circle cx="32" cy="14" r="4.2" fill="currentColor"/>
    <path d="M32 19 V38 M32 38 L26 55 M32 38 L38 55" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <path d="M32 24 Q20 22 14 28 M32 24 Q44 22 50 28" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="13" cy="29" r="3" fill="var(--primary)"/>
    <circle cx="51" cy="29" r="3" fill="var(--primary)"/>
    <path d="M16 36 Q24 39 28 33 M48 36 Q40 39 36 33" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round"/>
  `,
  push_up: `
    <line x1="8" y1="50" x2="56" y2="50" stroke="var(--border-strong)" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="46" cy="28" r="4" fill="currentColor"/>
    <path d="M42 32 L14 48 M40 34 L40 49" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M30 16 V28 M26 20 L30 15 L34 20" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  dip: `
    <path d="M16 54 V28 H24 M48 54 V28 H40" fill="none" stroke="var(--border-strong)" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="32" cy="14" r="4.2" fill="currentColor"/>
    <path d="M32 19 V36 L29 48 M32 36 L35 48 M32 22 L22 28 M32 22 L42 28" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <path d="M55 24 V12 M51 16 L55 11 L59 16" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  pulldown: `
    <line x1="14" y1="12" x2="50" y2="12" stroke="var(--primary)" stroke-width="3" stroke-linecap="round"/>
    <line x1="32" y1="5" x2="32" y2="12" stroke="var(--border-strong)" stroke-width="2"/>
    <circle cx="32" cy="24" r="4.2" fill="currentColor"/>
    <path d="M32 29 V46 H42 V56 M32 31 L18 14 M32 31 L46 14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M54 16 V32 M50 28 L54 33 L58 28" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  pull_up: `
    <line x1="12" y1="10" x2="52" y2="10" stroke="var(--primary)" stroke-width="3.2" stroke-linecap="round"/>
    <circle cx="32" cy="20" r="4.2" fill="currentColor"/>
    <path d="M32 25 V42 L28 54 M32 42 L36 54 M32 27 L20 11 M32 27 L44 11" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <path d="M55 34 V18 M51 22 L55 17 L59 22" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  row_bent: `
    <circle cx="44" cy="20" r="4.2" fill="currentColor"/>
    <path d="M40 24 L23 32 L26 44 L24 56 M23 32 L18 44 L16 56" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M36 27 L34 40" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <line x1="27" y1="42" x2="42" y2="42" stroke="var(--primary)" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M50 44 V28 M46 32 L50 27 L54 32" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  row_seated: `
    <line x1="10" y1="48" x2="52" y2="48" stroke="var(--border-strong)" stroke-width="2.6" stroke-linecap="round"/>
    <line x1="48" y1="28" x2="58" y2="28" stroke="var(--primary)" stroke-width="2.2" stroke-dasharray="3,2"/>
    <circle cx="24" cy="20" r="4.2" fill="currentColor"/>
    <path d="M24 25 V43 L44 43 M24 29 L40 29" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="41" y="25" width="4" height="8" rx="1.5" fill="var(--primary)"/>
    <path d="M44 18 H28 M32 14 L27 18 L32 22" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  overhead_press: `
    <circle cx="32" cy="22" r="4.2" fill="currentColor"/>
    <line x1="14" y1="12" x2="50" y2="12" stroke="var(--primary)" stroke-width="3" stroke-linecap="round"/>
    <path d="M32 27 V44 L27 56 M32 44 L37 56 M32 29 L21 22 L21 12 M32 29 L43 22 L43 12" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M56 26 V10 M52 14 L56 9 L60 14" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  lateral_raise: `
    <circle cx="32" cy="14" r="4.2" fill="currentColor"/>
    <path d="M32 19 V39 L27 56 M32 39 L37 56 M14 25 H50" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <circle cx="12" cy="25" r="3.2" fill="var(--primary)"/>
    <circle cx="52" cy="25" r="3.2" fill="var(--primary)"/>
    <path d="M12 36 Q10 29 14 19 M52 36 Q54 29 50 19" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round"/>
  `,
  rear_delt: `
    <circle cx="24" cy="20" r="4.2" fill="currentColor"/>
    <path d="M24 25 V42 L20 55 M24 42 L28 55 M24 27 L38 22 M24 27 L38 30" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>
    <line x1="40" y1="26" x2="56" y2="26" stroke="var(--primary)" stroke-width="2.4" stroke-dasharray="3,2"/>
    <path d="M44 16 H28 M32 12 L27 16 L32 20" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  bicep_curl: `
    <circle cx="28" cy="14" r="4.2" fill="currentColor"/>
    <path d="M28 19 V39 L24 56 M28 39 L33 56 M28 24 L30 35 L43 28" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="45" cy="27" r="3.8" fill="var(--primary)"/>
    <path d="M48 40 Q53 33 47 22 M45 26 L47 21 L52 24" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  tricep_pushdown: `
    <line x1="44" y1="8" x2="44" y2="28" stroke="var(--primary)" stroke-width="2.4" stroke-dasharray="3,2"/>
    <circle cx="24" cy="15" r="4.2" fill="currentColor"/>
    <path d="M24 20 V39 L21 56 M24 39 L28 56 M24 24 L28 33 L42 38" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <rect x="40" y="36" width="8" height="3.5" rx="1.5" fill="var(--primary)"/>
    <path d="M52 28 V44 M48 40 L52 45 L56 40" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  tricep_overhead: `
    <circle cx="28" cy="22" r="4.2" fill="currentColor"/>
    <path d="M28 27 V43 L24 56 M28 43 L32 56 M28 28 L30 14 L42 12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="45" cy="12" r="3.5" fill="var(--primary)"/>
    <path d="M40 20 Q48 16 49 9 M45 11 L49 8 L52 13" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  shrug: `
    <circle cx="32" cy="14" r="4.2" fill="currentColor"/>
    <path d="M32 19 V40 L27 56 M32 40 L37 56 M24 23 L22 40 M40 23 L42 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <rect x="17" y="40" width="9" height="4" rx="1.5" fill="var(--primary)"/>
    <rect x="38" y="40" width="9" height="4" rx="1.5" fill="var(--primary)"/>
    <path d="M18 24 V14 M15 18 L18 13 L21 18 M46 24 V14 M43 18 L46 13 L49 18" fill="none" stroke="var(--emerald)" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  core: `
    <line x1="12" y1="10" x2="40" y2="10" stroke="var(--border-strong)" stroke-width="2.8" stroke-linecap="round"/>
    <circle cx="26" cy="21" r="4" fill="currentColor"/>
    <path d="M26 26 V39 L44 35 M26 27 L20 11 M26 27 L32 11" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M44 48 Q51 42 49 32 M45 36 L49 31 L53 36" fill="none" stroke="var(--emerald)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `,
};

const SPANISH_HINTS = {
  Quads: "cuadriceps pierna muslo",
  Hamstrings: "isquiotibiales femoral isquio pierna",
  Glutes: "gluteo gluteos cadera",
  Adductors: "aductores entrepierna",
  Calves: "pantorrilla pantorrillas gemelo gemelos",
  "Upper Chest": "pecho superior inclinado pectoral",
  "Mid/Lower Chest": "pecho banca pectoral press",
  Lats: "dorsal dorsales espalda jalon dominada",
  "Upper Back / Traps": "espalda alta trapecio remo",
  "Lower Back / Erectors": "lumbar lumbares espalda baja",
  "Front Delts": "hombro anterior militar press",
  "Side Delts": "hombro lateral vuelos elevacion",
  "Rear Delts": "hombro posterior deltoide",
  Biceps: "biceps brazo curl",
  Triceps: "triceps brazo extension fondos",
  "Forearms / Brachialis": "antebrazo braquial martillo muneca",
  "Abs / Core": "abdomen abdominales core plancha",
};

export function getExerciseMeta(ex) {
  const id = (ex.id || "").toUpperCase();
  const name = (ex.name || "").toLowerCase();

  let pose = "squat";
  let cue = "Controlled eccentric, full range of motion";
  let aliases = "";

  if (id.includes("LEG_PRESS") || id === "SINGLE_LEG_SQ_PRESS") {
    pose = "leg_press";
    cue = id.includes("SINGLE") ? "Unilateral sled press — drive through mid-foot" : "Seated sled press — push platform without locking knees";
    aliases = "prensa pierna sled";
  } else if (id.includes("LUNGE") || id.includes("SPLIT_SQ") || id.includes("STEP_UP")) {
    pose = "lunge";
    cue = id.includes("BULGARIAN") ? "Rear foot elevated split squat — drop vertical" : "Single-leg stride — control knee over toes";
    aliases = "zancada desplante bulgara estocada subida cajon";
  } else if (id.includes("SQUAT")) {
    pose = "squat";
    cue = id.includes("FRONT") ? "Bar racked on front delts — upright torso"
      : id.includes("HACK") ? "Back on sled pads — deep knee flexion"
      : id.includes("PENDULUM") ? "Arc-path squat machine — deep quad stretch"
      : id.includes("GOBLET") ? "Hold dumbbell at chest — sit between hips"
      : id.includes("SISSY") ? "Lean back keeping hips extended — pure quad stretch"
      : "Break at hips & knees together — drive up through mid-foot";
    aliases = "sentadilla squat pierna";
  } else if (id.includes("LEG_EXTENSION")) {
    pose = "leg_extension";
    cue = "Seated — extend knees smoothly to full quad squeeze";
    aliases = "extension cuadriceps maquina pierna";
  } else if (id.includes("LEG_CURL") || id.includes("NORDIC")) {
    pose = "leg_curl";
    cue = id.includes("SEATED") ? "Seated pad locked over thighs — curl heels under seat"
      : id.includes("NORDIC") ? "Kneeling — lower torso slowly resisting with hamstrings"
      : "Lying prone — curl pad toward glutes without lifting hips";
    aliases = "curl femoral isquio maquina pierna acostado sentado";
  } else if (id.includes("HIP_THRUST")) {
    pose = "hip_thrust";
    cue = "Upper back on bench — drive bar upward with glutes";
    aliases = "empuje cadera puente gluteo hip thrust";
  } else if (id.includes("BACK_EXTENSION")) {
    pose = "back_extension";
    cue = "45° Roman chair — hinge at hips & extend to neutral spine";
    aliases = "hiperextension lumbares espalda baja banco romano";
  } else if (id.includes("HIP_ABDUCTION") || id.includes("HIP_ADDUCTION")) {
    pose = "hip_machine";
    cue = id.includes("ABDUCTION") ? "Seated — press pads outward with outer glutes" : "Seated — squeeze pads inward with inner thighs";
    aliases = "abductor aductor maquina cadera entrepierna";
  } else if (id.includes("CALF")) {
    pose = "calf_raise";
    cue = id.includes("SEATED") ? "Seated knee-bent — pause at bottom stretch & press to toes" : "Straight legs — full ankle stretch & peak calf squeeze";
    aliases = "pantorrilla gemelos talones";
  } else if (id.includes("RDL") || id.includes("DEADLIFT") || id.includes("PULL_THROUGH")) {
    pose = "deadlift";
    cue = id.includes("RDL") || id.includes("STIFF") ? "Soft knees — push hips back feeling deep hamstring stretch"
      : id.includes("SUMO") ? "Wide stance, toes out — vertical torso pull"
      : id.includes("TRAP") ? "Inside hex bar — balanced quad & hip drive"
      : id.includes("PULL_THROUGH") ? "Low cable between legs — snap hips forward with glutes"
      : "Bar over mid-foot — brace core and drive floor away";
    aliases = "peso muerto rumano rdl bisagra cadera";
  } else if (id.includes("INC") && (id.includes("BENCH") || id.includes("PRESS"))) {
    pose = "bench_incline";
    cue = "30–45° incline bench — press up targeting upper chest";
    aliases = "press inclinado pecho superior mancuerna barra";
  } else if (id.includes("BENCH") || id.includes("CHEST_PRESS") || id.includes("FLAT_PRESS")) {
    pose = "bench_flat";
    cue = id.includes("CLOSE_GRIP") ? "Narrow grip, elbows tucked — emphasize triceps"
      : id.includes("DECLINE") ? "Decline bench — lower to lower chest & press"
      : "Retract shoulder blades — lower with control & press";
    aliases = "press banca pecho plano pectoral";
  } else if (id.includes("FLY") && !id.includes("REAR")) {
    pose = "chest_fly";
    cue = id.includes("PEC_DECK") ? "Seated — sweep arms together keeping soft elbow bend"
      : id.includes("LOW_TO_HIGH") ? "Low pulleys — sweep handles upward across upper chest"
      : "High cables — bring hands together across lower chest";
    aliases = "aperturas cruces polea peck deck mariposa pecho";
  } else if (id.includes("PUSH_UP")) {
    pose = "push_up";
    cue = "Rigid plank body — lower chest to floor & press";
    aliases = "flexiones lagartijas pecho";
  } else if (id.includes("DIP")) {
    pose = "dip";
    cue = id.includes("CHEST") ? "Lean torso forward on parallel bars to bias chest" : "Stay upright on bars/machine to emphasize triceps";
    aliases = "fondos paralelas pecho triceps";
  } else if (id.includes("PULL_UP") || id.includes("CHIN_UP")) {
    pose = "pull_up";
    cue = id.includes("CHIN") ? "Underhand grip — pull chest to bar engaging lats & biceps" : "Overhand grip — pull elbows down toward ribs";
    aliases = "dominadas barra fija espalda";
  } else if (id.includes("PULLDOWN") || id.includes("PULLOVER") || id.includes("STRAIGHT_ARM")) {
    pose = "pulldown";
    cue = id.includes("STRAIGHT") || id.includes("PULLOVER") ? "Straight arms — sweep bar/DB down in an arc with lats" : "Pull bar down to upper chest leading with elbows";
    aliases = "jalon polea alta dorsal espalda pullover";
  } else if (id.includes("ROW") && !id.includes("UPRIGHT")) {
    pose = id.includes("SEATED") || id.includes("CHEST_SUPP") ? "row_seated" : "row_bent";
    cue = id.includes("CHEST_SUPP") ? "Chest braced on pad — pull handles back squeezing shoulder blades"
      : id.includes("SEATED") ? "Tall torso — row cable handle to lower ribs"
      : id.includes("SINGLE") ? "One hand braced on bench — pull dumbbell toward hip"
      : "Hinged torso — row bar tightly toward lower abdomen";
    aliases = "remo espalda polea barra mancuerna serrucho";
  } else if (id.includes("OHP") || id.includes("SHOULDER_PRESS") || id.includes("SH_PRESS") || id.includes("ARNOLD")) {
    pose = "overhead_press";
    cue = id.includes("ARNOLD") ? "Rotate palms from facing you to forward as you press overhead" : "Brace core — press straight overhead to full lockout";
    aliases = "press militar hombro hombros arnold";
  } else if (id.includes("LATERAL") || id.includes("LAT_RAISE") || id.includes("UPRIGHT")) {
    pose = "lateral_raise";
    cue = id.includes("UPRIGHT") ? "Pull bar/cable up to chest leading with elbows wide" : "Raise arms out to sides to shoulder height (slight lean)";
    aliases = "elevaciones laterales vuelos hombro";
  } else if (id.includes("FACE_PULL") || id.includes("REAR_DELT") || id.includes("REVERSE_PEC")) {
    pose = "rear_delt";
    cue = id.includes("FACE_PULL") ? "High rope — pull toward forehead with external rotation" : "Sweep arms backward keeping elbows softly bent";
    aliases = "hombro posterior face pull pajaros peck deck invertido";
  } else if (id.includes("SHRUG")) {
    pose = "shrug";
    cue = "Straight arms — elevate shoulders straight up toward ears";
    aliases = "encogimientos trapecio";
  } else if (id.includes("PUSHDOWN") || id.includes("KATANA")) {
    pose = "tricep_pushdown";
    cue = "Elbows pinned to sides — extend forearms downward to lockout";
    aliases = "extension triceps polea cuerda barra";
  } else if (id.includes("SKULL") || id.includes("OVERHEAD_CABLE") || id.includes("OVERHEAD_EXT")) {
    pose = "tricep_overhead";
    cue = "Stretch long head of triceps — extend elbows smoothly";
    aliases = "press frances rompecraneos triceps copa polea";
  } else if (id.includes("CURL")) {
    pose = "bicep_curl";
    cue = id.includes("HAMMER") ? "Neutral palms-in grip — targets brachialis & forearms"
      : id.includes("PREACHER") ? "Upper arms braced on pad — zero momentum curl"
      : id.includes("BAYESIAN") ? "Facing away from low cable — deep stretched bicep curl"
      : id.includes("INCLINE") ? "Seated on incline bench — arms behind torso for full stretch"
      : id.includes("WRIST") ? "Forearms resting on bench — curl wrists upward"
      : "Keep elbows tucked — curl upward with full supination";
    aliases = "curl biceps martillo predicador barra z mancuerna antebrazo";
  } else if (id.includes("CRUNCH") || id.includes("LEG_RAISE") || id.includes("AB_WHEEL") || id.includes("WOODCHOPPER") || id.includes("PALLOF") || id.includes("SIT_UP")) {
    pose = "core";
    cue = id.includes("HANGING") ? "Hang from bar — curl pelvis upward toward ribs"
      : id.includes("AB_WHEEL") ? "Brace abs tightly — roll wheel forward without arching back"
      : id.includes("PALLOF") ? "Sideways to cable — press straight out resisting rotation"
      : id.includes("WOODCHOPPER") ? "Rotate torso diagonally across cable with braced core"
      : "Curl ribcage toward pelvis — exhale hard at peak contraction";
    aliases = "abdomen abdominales elevacion piernas rueda abdominal crunch core";
  } else if (name.includes("press")) {
    pose = "bench_flat";
  }

  const muscleHints = (ex.muscles || []).map((m) => SPANISH_HINTS[m.isolated_muscle] || "").join(" ");

  return {
    pose,
    cue,
    searchText: `${ex.name || ""} ${ex.id || ""} ${ex.modality || ""} ${ex.type || ""} ${aliases} ${muscleHints}`.toLowerCase(),
  };
}

export function renderExerciseSVG(ex, size = 48) {
  const { pose } = getExerciseMeta(ex);
  const inner = POSES[pose] || POSES.squat;
  return `
    <svg viewBox="0 0 64 64" width="${size}" height="${size}" class="ex-thumb-svg" aria-hidden="true">
      ${inner}
    </svg>
  `;
}
