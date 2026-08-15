"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { decideUmbrella } from "../logic/umbrellaDecision";
import { GeolocationFailure, geolocationMessage, getCurrentCoordinates } from "../services/geolocation";
import { searchLocations } from "../services/geocoding";
import { fetchWeather, WeatherDataError } from "../services/weather";
import type { Coordinates, HourlyForecast, LocationCandidate, WeatherForecast } from "../types/weather";
import { buildReturnTime, defaultReturnTime, formatHour, formatTimeInput } from "../utils/date";

type Phase = "LOCATING" | "LOADING" | "MANUAL" | "READY" | "ERROR";
type QuickDuration = 1 | 3 | 6;

const RETURN_TIME_KEY = "umbrella-return-time";

function weatherIcon(code: number | null): string {
  if (code === null) return "◌";
  if (code === 0) return "☀️";
  if (code <= 3) return "🌤️";
  if (code === 45 || code === 48) return "🌫️";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "🌧️";
  if (code >= 71 && code <= 77) return "🌨️";
  if (code >= 95) return "⛈️";
  return "☁️";
}

function conditionLabel(code: number | null): string {
  if (code === null) return "空を確認中";
  if (code === 0) return "快晴";
  if (code <= 3) return "晴れ時々くもり";
  if (code === 45 || code === 48) return "霧";
  if (code >= 51 && code <= 57) return "小雨";
  if (code >= 61 && code <= 67) return "雨";
  if (code >= 71 && code <= 77) return "雪";
  if (code >= 80 && code <= 82) return "にわか雨";
  if (code >= 95) return "雷雨";
  return "くもり";
}

function amountLabel(hour: HourlyForecast): string {
  const amount = Math.max(hour.precipitation ?? 0, (hour.rain ?? 0) + (hour.showers ?? 0));
  if (amount >= 1) return "しっかり雨";
  if (amount >= 0.05) return "少し雨";
  if ((hour.precipitationProbability ?? 0) >= 60) return "降るかも";
  return "ほぼ雨なし";
}

function thinForecast(hours: HourlyForecast[]): HourlyForecast[] {
  if (hours.length <= 9) return hours;
  const selected = hours.filter((_, index) => index % 2 === 0);
  const last = hours.at(-1);
  if (last && selected.at(-1)?.time.getTime() !== last.time.getTime()) selected.push(last);
  return selected.slice(0, 12);
}

function nearestForecast(hours: HourlyForecast[], date: Date): HourlyForecast | null {
  return hours.reduce<HourlyForecast | null>((nearest, hour) => {
    if (!nearest) return hour;
    return Math.abs(hour.time.getTime() - date.getTime()) < Math.abs(nearest.time.getTime() - date.getTime()) ? hour : nearest;
  }, null);
}

function localHour(date: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(date));
}

function localDateLabel(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("ja-JP", {
    timeZone,
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

function temperatureLabel(value: number | null): string {
  return value === null ? "--" : String(Math.round(value));
}

export function UmbrellaApp() {
  const [phase, setPhase] = useState<Phase>("LOCATING");
  const [forecast, setForecast] = useState<WeatherForecast | null>(null);
  const [locationLabel, setLocationLabel] = useState("現在地");
  const [lastCoordinates, setLastCoordinates] = useState<Coordinates | null>(null);
  const [returnTimeValue, setReturnTimeValue] = useState("20:00");
  const [durationLabel, setDurationLabel] = useState<string | undefined>();
  const [now, setNow] = useState(() => new Date());
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<LocationCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  useEffect(() => {
    const saved = window.localStorage.getItem(RETURN_TIME_KEY);
    if (saved && /^\d{2}:\d{2}$/.test(saved)) setReturnTimeValue(saved);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const loadForCoordinates = useCallback(async (coordinates: Coordinates, label: string) => {
    setPhase("LOADING");
    setMessage("");
    setLastCoordinates(coordinates);
    setLocationLabel(label);
    try {
      const nextForecast = await fetchWeather(coordinates);
      setForecast(nextForecast);
      if (!window.localStorage.getItem(RETURN_TIME_KEY)) {
        setReturnTimeValue(defaultReturnTime(new Date(), nextForecast.timezone));
      }
      setPhase("READY");
    } catch (error) {
      const offline = !navigator.onLine;
      setMessage(
        offline
          ? "ネットにつながっていません。接続を確認して、もう一度お試しください。"
          : error instanceof WeatherDataError
            ? "判断できる天気データが足りませんでした。"
            : "天気を取得できませんでした。",
      );
      setPhase("ERROR");
    }
  }, []);

  const locate = useCallback(async () => {
    setPhase("LOCATING");
    setMessage("");
    try {
      const coordinates = await getCurrentCoordinates();
      await loadForCoordinates(coordinates, "現在地");
    } catch (error) {
      const failure = error instanceof GeolocationFailure ? error : new GeolocationFailure("UNAVAILABLE");
      setMessage(geolocationMessage(failure.kind));
      setPhase("MANUAL");
    }
  }, [loadForCoordinates]);

  useEffect(() => {
    void locate();
  }, [locate]);

  const returnDate = useMemo(() => {
    if (!forecast) return null;
    try {
      return buildReturnTime(now, returnTimeValue, forecast.timezone);
    } catch {
      return null;
    }
  }, [forecast, now, returnTimeValue]);

  const decision = useMemo(() => {
    if (!forecast || !returnDate) return null;
    return decideUmbrella({
      now,
      returnTime: returnDate,
      hourlyForecast: forecast.hourly,
      timeZone: forecast.timezone,
      durationLabel,
    });
  }, [durationLabel, forecast, now, returnDate]);

  const currentWeather = forecast ? nearestForecast(forecast.hourly, now) : null;
  const details = decision ? thinForecast(decision.evaluatedForecast) : [];
  const theme = decision?.decision === "TAKE" ? "rain" : decision?.decision === "LEAVE" ? "clear" : "neutral";
  const isNight = forecast ? localHour(now, forecast.timezone) < 6 || localHour(now, forecast.timezone) >= 19 : false;

  function updateReturnTime(value: string, label?: string) {
    setReturnTimeValue(value);
    setDurationLabel(label);
    window.localStorage.setItem(RETURN_TIME_KEY, value);
  }

  function setQuickDuration(hours: QuickDuration) {
    if (!forecast) return;
    updateReturnTime(formatTimeInput(new Date(now.getTime() + hours * 60 * 60 * 1000), forecast.timezone), `${hours}時間`);
  }

  function setNight() {
    if (!forecast) return;
    const current = localHour(now, forecast.timezone);
    updateReturnTime(current < 21 ? "21:00" : "23:59");
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearching(true);
    setSearchError("");
    setCandidates([]);
    try {
      const results = await searchLocations(query);
      setCandidates(results);
      if (results.length === 0) setSearchError("場所が見つかりませんでした。市区町村名でお試しください。");
    } catch {
      setSearchError(navigator.onLine ? "場所を検索できませんでした。もう一度お試しください。" : "ネットにつながっていません。");
    } finally {
      setSearching(false);
    }
  }

  function retryWeather() {
    if (lastCoordinates) void loadForCoordinates(lastCoordinates, locationLabel);
    else setPhase("MANUAL");
  }

  return (
    <main className={`weather-app theme-${theme}${isNight ? " is-night" : ""}`}>
      <div className="sky-orb sky-orb-one" aria-hidden="true" />
      <div className="sky-orb sky-orb-two" aria-hidden="true" />
      <div className="weather-content">
        <header className="app-header">
          <p className="brand">傘いる？</p>
          {phase === "READY" ? (
            <button className="round-action" type="button" aria-label="場所を変更" onClick={() => { setMessage(""); setPhase("MANUAL"); }}>
              ⌖
            </button>
          ) : <span className="header-spacer" />}
        </header>

        {phase === "LOCATING" ? (
          <section className="status-screen" aria-live="polite">
            <div className="status-box glass-panel">
              <div className="spinner" aria-hidden="true" />
              <p className="eyebrow">傘いる？</p>
              <h1 className="status-title">現在地を確認中…</h1>
              <p className="status-copy">位置情報は傘の判断にだけ使い、保存しません。</p>
              <button className="secondary-button" type="button" onClick={() => { setMessage(""); setPhase("MANUAL"); }}>
                場所を入力して使う
              </button>
            </div>
          </section>
        ) : null}

        {phase === "LOADING" ? (
          <section className="status-screen" aria-live="polite">
            <div className="status-box glass-panel">
              <span className="loading-weather" aria-hidden="true">☁️</span>
              <p className="eyebrow">少しだけ待って</p>
              <h1 className="status-title">空を見ています…</h1>
              <p className="status-copy">帰る時間までの雨だけを調べています。</p>
            </div>
          </section>
        ) : null}

        {phase === "MANUAL" ? (
          <section className="status-screen">
            <div className="manual-panel glass-panel">
              <p className="eyebrow">場所を選ぶ</p>
              <h1>どこの空を見る？</h1>
              <p className="manual-lead">{message || "市区町村名から、帰る時間までの空を調べます。"}</p>
              <form className="search-row" onSubmit={handleSearch}>
                <label className="sr-only" htmlFor="place">場所</label>
                <input
                  id="place"
                  className="place-input"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="東京、新宿、大阪、札幌"
                  autoComplete="address-level2"
                  enterKeyHint="search"
                />
                <button className="search-button" type="submit" disabled={searching || query.trim().length < 2}>
                  {searching ? "検索中" : "検索"}
                </button>
              </form>
              {searchError ? <p className="inline-error" role="alert">{searchError}</p> : null}
              {candidates.length > 0 ? (
                <ul className="candidate-list" aria-label="場所の候補">
                  {candidates.map((candidate) => (
                    <li key={candidate.id}>
                      <button className="candidate-button" type="button" onClick={() => void loadForCoordinates(candidate, candidate.name)}>
                        {candidate.name}
                        <span>{[candidate.admin1, candidate.country].filter(Boolean).join("・")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              <button className="secondary-button" type="button" onClick={() => void locate()}>現在地をもう一度確認</button>
            </div>
          </section>
        ) : null}

        {phase === "ERROR" ? (
          <section className="status-screen" aria-live="assertive">
            <div className="status-box glass-panel">
              <span className="loading-weather" aria-hidden="true">↻</span>
              <p className="eyebrow">もう一度</p>
              <h1 className="status-title">天気を取得できませんでした</h1>
              <p className="status-copy">{message}</p>
              <button className="primary-button" type="button" onClick={retryWeather}>再読み込み</button>
              <button className="secondary-button" type="button" onClick={() => { setMessage(""); setPhase("MANUAL"); }}>別の場所を入力</button>
            </div>
          </section>
        ) : null}

        {phase === "READY" && decision && forecast ? (
          <section className="weather-dashboard" aria-live="polite">
            <div className="location-heading">
              <button type="button" onClick={() => { setMessage(""); setPhase("MANUAL"); }}>
                <span aria-hidden="true">⌖</span> {locationLabel}
              </button>
              <p>{localDateLabel(now, forecast.timezone)}</p>
            </div>

            <div className="verdict-hero" data-decision={decision.decision}>
              <span className="verdict-icon" aria-hidden="true">
                {decision.decision === "TAKE" ? "☂️" : decision.decision === "LEAVE" ? "☀️" : "？"}
              </span>
              <p className="eyebrow">今日の答え</p>
              <h1>{decision.decision === "TAKE" ? "持ってけ。" : decision.decision === "LEAVE" ? "いらない。" : "判断できない。"}</h1>
              <p className="verdict-reason">{decision.reason}</p>
              <div className="current-weather" aria-label="現在の天気">
                <strong>{temperatureLabel(currentWeather?.temperature ?? null)}°</strong>
                <span>{weatherIcon(currentWeather?.weatherCode ?? null)} {conditionLabel(currentWeather?.weatherCode ?? null)}</span>
              </div>
            </div>

            <section className="hourly-panel glass-panel" aria-labelledby="hourly-title">
              <div className="panel-heading">
                <div>
                  <p className="panel-kicker">HOURLY FORECAST</p>
                  <h2 id="hourly-title">帰るまでの空</h2>
                </div>
                <span>{returnTimeValue}まで</span>
              </div>
              <div className="hourly-scroll" role="list" aria-label="時間別予報">
                {details.map((hour, index) => (
                  <div className="hourly-item" role="listitem" key={hour.time.toISOString()}>
                    <span className="hourly-time">{index === 0 ? "いま" : formatHour(hour.time, forecast.timezone)}</span>
                    <span className="hourly-icon" aria-hidden="true">{weatherIcon(hour.weatherCode)}</span>
                    <strong>{temperatureLabel(hour.temperature)}°</strong>
                    <small>{(hour.precipitationProbability ?? 0) >= 20 ? `${Math.round(hour.precipitationProbability ?? 0)}%` : " "}</small>
                  </div>
                ))}
              </div>
            </section>

            <section className="time-panel glass-panel" aria-labelledby="time-title">
              <div className="panel-heading">
                <div>
                  <p className="panel-kicker">RETURN TIME</p>
                  <h2 id="time-title">今日は何時まで外？</h2>
                </div>
                <span>現地時刻</span>
              </div>
              <div className="time-row">
                <label className="sr-only" htmlFor="return-time">帰る時間</label>
                <input
                  id="return-time"
                  className="time-input"
                  type="time"
                  value={returnTimeValue}
                  onChange={(event) => updateReturnTime(event.target.value)}
                />
              </div>
              <div className="quick-actions" aria-label="今から出る時間">
                <button className="quick-button" type="button" onClick={() => setQuickDuration(1)}>+1時間</button>
                <button className="quick-button" type="button" onClick={() => setQuickDuration(3)}>+3時間</button>
                <button className="quick-button" type="button" onClick={() => setQuickDuration(6)}>+6時間</button>
                <button className="quick-button" type="button" onClick={setNight}>夜まで</button>
              </div>
            </section>

            <details className="more-details glass-panel">
              <summary>詳しく見る</summary>
              <ul className="forecast-list">
                {details.map((hour) => (
                  <li className="forecast-row" key={hour.time.toISOString()}>
                    <span className="forecast-time">{formatHour(hour.time, forecast.timezone)}</span>
                    <span className="forecast-icon" aria-hidden="true">{weatherIcon(hour.weatherCode)}</span>
                    <span className="forecast-condition">{conditionLabel(hour.weatherCode)}</span>
                    <span className="forecast-copy">{amountLabel(hour)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </section>
        ) : null}

        <footer className="app-footer">位置情報は保存しません · 天気データ Open‑Meteo</footer>
      </div>
    </main>
  );
}
