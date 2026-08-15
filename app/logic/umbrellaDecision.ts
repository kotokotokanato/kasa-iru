import type { HourlyForecast, UmbrellaDecisionResult } from "../types/weather";
import { floorToHour, formatHour } from "../utils/date";

export const UMBRELLA_CONFIG = {
  traceAmount: 0.05,
  lightAmount: 0.2,
  steadyAmount: 0.5,
  heavyAmount: 1,
  mediumProbability: 45,
  highProbability: 65,
  veryHighProbability: 80,
  takeThreshold: 35,
  standardThreshold: 65,
  nearReturnHours: 2,
} as const;

interface DecideUmbrellaInput {
  now: Date;
  returnTime: Date;
  hourlyForecast: HourlyForecast[];
  timeZone: string;
  durationLabel?: string;
}

function numberOrZero(value: number | null): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function amountAt(hour: HourlyForecast): number {
  return Math.max(
    numberOrZero(hour.precipitation),
    numberOrZero(hour.rain) + numberOrZero(hour.showers),
    numberOrZero(hour.rain),
    numberOrZero(hour.showers),
  );
}

function isRainCode(code: number | null): boolean {
  if (code === null) return false;
  return (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || (code >= 95 && code <= 99);
}

function isUsable(hour: HourlyForecast): boolean {
  return [hour.precipitationProbability, hour.precipitation, hour.rain, hour.showers].some(
    (value) => typeof value === "number" && Number.isFinite(value),
  );
}

function isWet(hour: HourlyForecast): boolean {
  const probability = numberOrZero(hour.precipitationProbability);
  return amountAt(hour) >= UMBRELLA_CONFIG.traceAmount || (isRainCode(hour.weatherCode) && probability >= 35);
}

function longestWetRun(hours: HourlyForecast[]): number {
  let longest = 0;
  let current = 0;
  for (const hour of hours) {
    current = isWet(hour) ? current + 1 : 0;
    longest = Math.max(longest, current);
  }
  return longest;
}

export function decideUmbrella({
  now,
  returnTime,
  hourlyForecast,
  timeZone,
  durationLabel,
}: DecideUmbrellaInput): UmbrellaDecisionResult {
  const start = floorToHour(now).getTime();
  const end = returnTime.getTime();
  const evaluatedForecast = hourlyForecast
    .filter((hour) => Number.isFinite(hour.time.getTime()) && hour.time.getTime() >= start && hour.time.getTime() <= end)
    .sort((a, b) => a.time.getTime() - b.time.getTime());
  const usable = evaluatedForecast.filter(isUsable);

  if (end <= now.getTime() || usable.length === 0) {
    return {
      decision: "UNKNOWN",
      umbrellaType: null,
      score: 0,
      reason: "判断できる予報データが足りません。",
      firstRainTime: null,
      evaluatedForecast,
    };
  }

  const wetHours = usable.filter(isWet);
  const amounts = usable.map(amountAt);
  const maxAmount = Math.max(...amounts, 0);
  const totalAmount = amounts.reduce((sum, amount) => sum + amount, 0);
  const maxProbability = Math.max(...usable.map((hour) => numberOrZero(hour.precipitationProbability)), 0);
  const wetRun = longestWetRun(usable);
  const firstRainTime = wetHours[0]?.time ?? null;
  const lastRainTime = wetHours.at(-1)?.time ?? null;
  const currentWet = wetHours.some((hour) => Math.abs(hour.time.getTime() - start) < 60 * 60 * 1000);
  const rainNearReturn = wetHours.some(
    (hour) => Math.abs(returnTime.getTime() - hour.time.getTime()) <= UMBRELLA_CONFIG.nearReturnHours * 60 * 60 * 1000,
  );

  let score = 0;
  if (maxAmount >= UMBRELLA_CONFIG.heavyAmount) score = 88;
  else if (maxAmount >= UMBRELLA_CONFIG.steadyAmount) score = 74;
  else if (maxAmount >= UMBRELLA_CONFIG.lightAmount) score = 60;
  else if (maxAmount >= UMBRELLA_CONFIG.traceAmount) score = 40;

  if (maxProbability >= UMBRELLA_CONFIG.veryHighProbability) score = Math.max(score, maxAmount >= UMBRELLA_CONFIG.traceAmount ? 78 : 36);
  else if (maxProbability >= UMBRELLA_CONFIG.highProbability) score = Math.max(score, maxAmount >= UMBRELLA_CONFIG.traceAmount ? 66 : 28);
  else if (maxProbability >= UMBRELLA_CONFIG.mediumProbability && maxAmount >= UMBRELLA_CONFIG.traceAmount) score = Math.max(score, 52);

  if (usable.some((hour) => isRainCode(hour.weatherCode) && numberOrZero(hour.precipitationProbability) >= 40)) score = Math.max(score, 55);
  if (wetRun >= 2) score += 8;
  if (totalAmount >= 2) score += 8;
  if (rainNearReturn) score += 12;
  if (currentWet) score += 10;
  score = Math.min(100, Math.round(score));

  if (score < UMBRELLA_CONFIG.takeThreshold) {
    return {
      decision: "LEAVE",
      umbrellaType: null,
      score,
      reason: durationLabel ? `今から${durationLabel}はほぼ降らなそう。` : "帰る時間までほぼ降らなそう。",
      firstRainTime,
      evaluatedForecast,
    };
  }

  let reason: string;
  if (currentWet) {
    reason = wetRun >= 2 ? "今は必要。雨が続く予報です。" : "今は必要。まもなく止む予報でも傘を。";
  } else if (!firstRainTime) {
    reason = "降る可能性あり。折りたたみがあると安心。";
  } else if (rainNearReturn && returnTime.getTime() - firstRainTime.getTime() <= UMBRELLA_CONFIG.nearReturnHours * 60 * 60 * 1000) {
    reason = `${formatHour(firstRainTime, timeZone)}ごろから雨。帰る時間と重なります。`;
  } else if (wetRun >= 2 && lastRainTime) {
    const endOfRain = new Date(lastRainTime.getTime() + 60 * 60 * 1000);
    reason = `${formatHour(firstRainTime, timeZone)}〜${formatHour(endOfRain, timeZone)}に雨が降りそう。`;
  } else if (score < UMBRELLA_CONFIG.standardThreshold) {
    reason = `${formatHour(firstRainTime, timeZone)}ごろに少し雨。折りたたみで十分。`;
  } else {
    reason = `${formatHour(firstRainTime, timeZone)}ごろから雨。傘があると安心。`;
  }

  return {
    decision: "TAKE",
    umbrellaType: score >= UMBRELLA_CONFIG.standardThreshold ? "STANDARD" : "FOLDING",
    score,
    reason,
    firstRainTime,
    evaluatedForecast,
  };
}
