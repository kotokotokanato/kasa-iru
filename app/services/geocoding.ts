import type { LocationCandidate } from "../types/weather";

interface GeocodingResponse {
  results?: Array<{
    id?: number;
    name?: string;
    latitude?: number;
    longitude?: number;
    admin1?: string;
    country?: string;
    timezone?: string;
  }>;
}

export async function searchLocations(
  query: string,
  fetcher: typeof fetch = fetch,
): Promise<LocationCandidate[]> {
  const normalized = query.trim();
  if (normalized.length < 2) return [];

  const params = new URLSearchParams({ name: normalized, count: "5", language: "ja", format: "json" });
  const response = await fetcher(`https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`);
  if (!response.ok) throw new Error("場所を検索できませんでした");

  const data = (await response.json()) as GeocodingResponse;
  return (data.results ?? []).flatMap((result) => {
    if (
      typeof result.id !== "number" ||
      typeof result.name !== "string" ||
      typeof result.latitude !== "number" ||
      typeof result.longitude !== "number"
    ) return [];

    return [{
      id: result.id,
      name: result.name,
      latitude: result.latitude,
      longitude: result.longitude,
      admin1: result.admin1,
      country: result.country,
      timezone: result.timezone,
    }];
  });
}
