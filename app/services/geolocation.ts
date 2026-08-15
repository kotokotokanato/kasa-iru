import type { Coordinates } from "../types/weather";

export type GeolocationFailureKind = "UNSUPPORTED" | "DENIED" | "TIMEOUT" | "UNAVAILABLE";

export class GeolocationFailure extends Error {
  constructor(public readonly kind: GeolocationFailureKind) {
    super(kind);
    this.name = "GeolocationFailure";
  }
}

export function getCurrentCoordinates(): Promise<Coordinates> {
  if (typeof navigator === "undefined" || !navigator.geolocation) {
    return Promise.reject(new GeolocationFailure("UNSUPPORTED"));
  }

  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) reject(new GeolocationFailure("DENIED"));
        else if (error.code === error.TIMEOUT) reject(new GeolocationFailure("TIMEOUT"));
        else reject(new GeolocationFailure("UNAVAILABLE"));
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 15 * 60 * 1000 },
    );
  });
}

export function geolocationMessage(kind: GeolocationFailureKind): string {
  if (kind === "TIMEOUT") return "現在地の確認に時間がかかりました。場所を入力するか、もう一度試せます。";
  if (kind === "UNSUPPORTED") return "このブラウザでは現在地を使えません。場所を入力してください。";
  if (kind === "DENIED") return "位置情報は使いません。代わりに場所を入力できます。";
  return "現在地を確認できませんでした。場所を入力してください。";
}
