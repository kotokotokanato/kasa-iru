import type { Coordinates, HourlyForecast, WeatherForecast } from "../types/weather";

interface OpenMeteoResponse {
  timezone?: unknown;
  utc_offset_seconds?: unknown;
  hourly?: {
    time?: unknown;
    temperature_2m?: unknown;
    precipitation_probability?: unknown;
    precipitation?: unknown;
    rain?: unknown;
    showers?: unknown;
    weather_code?: unknown;
  };
}

export class WeatherDataError extends Error {
  constructor(message = "天気データが足りません") {
    super(message);
    this.name = "WeatherDataError";
  }
}

function numberAt(value: unknown, index: number): number | null {
  if (!Array.isArray(value)) return null;
  const item: unknown = value[index];
  return typeof item === "number" && Number.isFinite(item) ? item : null;
}

export function mapWeatherResponse(raw: OpenMeteoResponse): WeatherForecast {
  if (!raw.hourly || !Array.isArray(raw.hourly.time) || raw.hourly.time.length === 0) {
    throw new WeatherDataError();
  }

  const timezone = typeof raw.timezone === "string" && raw.timezone ? raw.timezone : "UTC";
  const utcOffsetSeconds = typeof raw.utc_offset_seconds === "number" ? raw.utc_offset_seconds : 0;
  const hourly: HourlyForecast[] = raw.hourly.time.flatMap((value, index) => {
    if (typeof value !== "number" || !Number.isFinite(value)) return [];
    return [{
      time: new Date(value * 1000),
      temperature: numberAt(raw.hourly?.temperature_2m, index),
      precipitationProbability: numberAt(raw.hourly?.precipitation_probability, index),
      precipitation: numberAt(raw.hourly?.precipitation, index),
      rain: numberAt(raw.hourly?.rain, index),
      showers: numberAt(raw.hourly?.showers, index),
      weatherCode: numberAt(raw.hourly?.weather_code, index),
    }];
  });

  if (hourly.length === 0) throw new WeatherDataError();
  return { timezone, utcOffsetSeconds, hourly };
}

export async function fetchWeather(
  coordinates: Coordinates,
  fetcher: typeof fetch = fetch,
): Promise<WeatherForecast> {
  const params = new URLSearchParams({
    latitude: String(coordinates.latitude),
    longitude: String(coordinates.longitude),
    hourly: "temperature_2m,precipitation_probability,precipitation,rain,showers,weather_code",
    timezone: "auto",
    timeformat: "unixtime",
    past_hours: "1",
    forecast_hours: "49",
  });
  const response = await fetcher(`https://api.open-meteo.com/v1/forecast?${params.toString()}`);
  if (!response.ok) throw new Error("天気を取得できませんでした");
  return mapWeatherResponse((await response.json()) as OpenMeteoResponse);
}
