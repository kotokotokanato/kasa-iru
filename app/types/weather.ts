export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface HourlyForecast {
  time: Date;
  temperature: number | null;
  precipitationProbability: number | null;
  precipitation: number | null;
  rain: number | null;
  showers: number | null;
  weatherCode: number | null;
}

export interface WeatherForecast {
  timezone: string;
  utcOffsetSeconds: number;
  hourly: HourlyForecast[];
}

export interface LocationCandidate extends Coordinates {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  timezone?: string;
}

export type UmbrellaDecisionKind = "TAKE" | "LEAVE" | "UNKNOWN";
export type UmbrellaType = "STANDARD" | "FOLDING" | null;

export interface UmbrellaDecisionResult {
  decision: UmbrellaDecisionKind;
  umbrellaType: UmbrellaType;
  score: number;
  reason: string;
  firstRainTime: Date | null;
  evaluatedForecast: HourlyForecast[];
}
