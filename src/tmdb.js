// Thin wrapper around the free TMDb API. Key is stored via storage.js
// (same "paste your key" pattern as the Live Data tool prototype), not
// baked into the build, so anyone running this app supplies their own.

const BASE_URL = "https://api.themoviedb.org/3";
export const IMAGE_BASE = "https://image.tmdb.org/t/p";

export async function tmdbFetch(path, apiKey, params = {}) {
  // Clean pasted keys (stray spaces/newlines are the #1 cause of "invalid key")
  const key = (apiKey || "").replace(/\s+/g, "");
  // Long keys are TMDb "API Read Access Tokens" (v4) and go in a header;
  // the short 32-character key (v3) goes in the URL.
  const isToken = key.length > 40;
  const url = new URL(`${BASE_URL}${path}`);
  if (!isToken) url.searchParams.set("api_key", key);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));

  const res = await fetch(url.toString(), isToken ? { headers: { Authorization: `Bearer ${key}` } } : undefined);
  const data = await res.json();
  if (!res.ok) {
    const message = data && data.status_message ? data.status_message : `TMDb request failed (${res.status})`;
    throw new Error(message);
  }
  return data;
}

export async function searchTV(apiKey, query) {
  const data = await tmdbFetch("/search/tv", apiKey, { query, include_adult: "false" });
  return data.results || [];
}

export async function getTrendingTV(apiKey, window = "week", page = 1) {
  const data = await tmdbFetch(`/trending/tv/${window}`, apiKey, { page: String(page) });
  return data.results || [];
}

export async function getShowDetails(apiKey, tvId) {
  return tmdbFetch(`/tv/${tvId}`, apiKey);
}

export async function discoverByGenre(apiKey, genreIds, page = 1) {
  const data = await tmdbFetch("/discover/tv", apiKey, {
    with_genres: genreIds,
    sort_by: "popularity.desc",
    "vote_count.gte": "20",
    page: String(page),
  });
  return data.results || [];
}

export async function getCredits(apiKey, tvId) {
  const data = await tmdbFetch(`/tv/${tvId}/credits`, apiKey);
  return data.cast || [];
}

export function posterUrl(path, size = "w200") {
  if (!path) return null;
  return `${IMAGE_BASE}/${size}${path}`;
}
