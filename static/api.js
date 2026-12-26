let onUnauthorizedCallback = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

async function req(url, options = {}) {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith("/api/auth/") && onUnauthorizedCallback) {
    onUnauthorizedCallback();
  }
  if (!res.ok) {
    throw new Error(data.error || `Error ${res.status}`);
  }
  return data;
}

export const api = {
  getAuthStatus: () => req("/api/auth/status"),
  login: (email, password) => req("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => req("/api/auth/logout", { method: "POST" }),
  getMeta: () => req("/api/meta"),
  getDashboard: (start, end) => {
    const q = new URLSearchParams();
    if (start) q.set("start", start);
    if (end) q.set("end", end);
    const qs = q.toString();
    return req(`/api/dashboard${qs ? "?" + qs : ""}`);
  },
  getRecommendation: (focus = "auto", count = 5) => {
    const q = new URLSearchParams({ focus, count: String(count) });
    return req(`/api/recommend?${q.toString()}`);
  },
  getExerciseProgression: (id) => req(`/api/exercises/${encodeURIComponent(id)}/progression`),
  getLastExerciseSets: (id, excludeSession) => {
    const qs = excludeSession ? `?exclude_session=${encodeURIComponent(excludeSession)}` : "";
    return req(`/api/exercises/${encodeURIComponent(id)}/last${qs}`);
  },
  getSessions: () => req("/api/sessions"),
  getSession: (id) => req(`/api/sessions/${encodeURIComponent(id)}`),
  createSession: (payload) => req("/api/sessions", { method: "POST", body: JSON.stringify(payload) }),
  updateSession: (id, payload) => req(`/api/sessions/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(payload) }),
  deleteSession: (id) => req(`/api/sessions/${encodeURIComponent(id)}`, { method: "DELETE" }),
  addSet: (sessionId, payload) => req(`/api/sessions/${encodeURIComponent(sessionId)}/sets`, { method: "POST", body: JSON.stringify(payload) }),
  updateSet: (setId, payload) => req(`/api/sets/${setId}`, { method: "PUT", body: JSON.stringify(payload) }),
  deleteSet: (setId) => req(`/api/sets/${setId}`, { method: "DELETE" }),
  getExercises: () => req("/api/exercises"),
  saveExercise: (payload) => {
    if (payload.id) {
      return req(`/api/exercises/${encodeURIComponent(payload.id)}`, { method: "PUT", body: JSON.stringify(payload) });
    }
    return req("/api/exercises", { method: "POST", body: JSON.stringify(payload) });
  },
};
