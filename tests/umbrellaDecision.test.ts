import assert from "node:assert/strict";
import test from "node:test";
import { decideUmbrella } from "../app/logic/umbrellaDecision";
import { GeolocationFailure, geolocationMessage } from "../app/services/geolocation";
import { mapWeatherResponse, WeatherDataError } from "../app/services/weather";
import type { HourlyForecast } from "../app/types/weather";
import { buildReturnTime } from "../app/utils/date";

const TZ = "Asia/Tokyo";

function at(hour: number, day = 1): Date {
  return new Date(`2026-08-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00+09:00`);
}

function forecast(hour: number, options: Partial<HourlyForecast> = {}, day = 1): HourlyForecast {
  return {
    time: at(hour, day),
    temperature: 26,
    precipitationProbability: 10,
    precipitation: 0,
    rain: 0,
    showers: 0,
    weatherCode: 0,
    ...options,
  };
}

function decide(now: Date, returnTime: Date, hourlyForecast: HourlyForecast[]) {
  return decideUmbrella({ now, returnTime, hourlyForecast, timeZone: TZ });
}

test("Case 1: 10時〜20時に雨がなければ不要", () => {
  const hours = Array.from({ length: 11 }, (_, index) => forecast(10 + index));
  assert.equal(decide(at(10), at(20), hours).decision, "LEAVE");
});

test("Case 2: 帰宅時間に雨なら持っていく", () => {
  const hours = [forecast(10), forecast(18, { precipitationProbability: 80, precipitation: 1, rain: 1, weatherCode: 61 }), forecast(19, { precipitationProbability: 85, precipitation: 1.4, rain: 1.4, weatherCode: 63 }), forecast(20)];
  const result = decide(at(10), at(20), hours);
  assert.equal(result.decision, "TAKE");
  assert.match(result.reason, /帰る時間/);
});

test("Case 3: 外出前の04時だけ雨なら不要", () => {
  const hours = [forecast(4, { precipitationProbability: 90, precipitation: 2, rain: 2, weatherCode: 63 }), forecast(10), forecast(20)];
  assert.equal(decide(at(10), at(20), hours).decision, "LEAVE");
});

test("Case 4: 15時だけごく弱い雨なら折りたたみ", () => {
  const hours = [forecast(10), forecast(15, { precipitationProbability: 55, precipitation: 0.1, rain: 0.1, weatherCode: 51 }), forecast(20)];
  const result = decide(at(10), at(20), hours);
  assert.equal(result.decision, "TAKE");
  assert.equal(result.umbrellaType, "FOLDING");
});

test("Case 5: 23時から翌02時までで翌01時に雨なら持っていく", () => {
  const now = at(23);
  const returnTime = buildReturnTime(now, "02:00", TZ);
  const hours = [forecast(23), forecast(0, {}, 2), forecast(1, { precipitationProbability: 75, precipitation: 0.8, rain: 0.8, weatherCode: 61 }, 2), forecast(2, {}, 2)];
  assert.equal(returnTime.toISOString(), "2026-08-01T17:00:00.000Z");
  assert.equal(decide(now, returnTime, hours).decision, "TAKE");
});

test("Case 6: 確率だけ高く雨量ゼロなら強い雨判定にしない", () => {
  const result = decide(at(10), at(20), [forecast(10), forecast(15, { precipitationProbability: 85 }), forecast(20)]);
  assert.notEqual(result.umbrellaType, "STANDARD");
  assert.ok(result.score < 65);
});

test("Case 7: 中程度の確率でも雨量が大きければ持っていく", () => {
  const result = decide(at(10), at(20), [forecast(10), forecast(16, { precipitationProbability: 48, precipitation: 2.4, rain: 2.4, weatherCode: 63 }), forecast(20)]);
  assert.equal(result.decision, "TAKE");
  assert.equal(result.umbrellaType, "STANDARD");
});

test("Case 8: APIレスポンス欠損を明示的なデータ不足にする", () => {
  assert.throws(() => mapWeatherResponse({}), WeatherDataError);
});

test("Case 9: 位置情報拒否時は地域入力へ案内する", () => {
  const failure = new GeolocationFailure("DENIED");
  assert.equal(failure.kind, "DENIED");
  assert.match(geolocationMessage(failure.kind), /場所を入力/);
});

test("Case 10: 外出時間帯の予報が欠損なら無理に不要判定しない", () => {
  const missing = forecast(12, { precipitationProbability: null, precipitation: null, rain: null, showers: null });
  assert.equal(decide(at(10), at(20), [missing]).decision, "UNKNOWN");
});
