/**
 * Where the sun is, from the day, the hour and the latitude.
 *
 * The usual low-precision solar formulae (Meeus, as published by NOAA), good
 * to a small fraction of a degree for any century a scene is likely to be in.
 */
import { RAD, turned } from "./geometry";
import type { SetDay, SetSky } from "./model";

export interface Sun {
  /** Degrees above the horizon, and clockwise from north. */
  altitude: number;
  azimuth: number;
}

/** When the writer names no year the sun hardly cares, but clocks do. */
export const USUAL_YEAR = 2025;
/** The sun's upper edge touches the horizon, with the air bending its light. */
export const SUNSET = -0.833;

function utc(
  year: number,
  month: number,
  day: number,
  minutes: number,
): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(0, 0, 0, 0);
  return date.getTime() + minutes * 60_000;
}

/** What a clock on the wall there is ahead of Greenwich, in minutes. */
export function zoneOffset(zone: string, at: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    era: "short",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(at));
  const part = (type: string) =>
    Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  const era = parts.find((entry) => entry.type === "era")?.value ?? "AD";
  const year = era.startsWith("B") ? 1 - part("year") : part("year");
  const wall = utc(
    year,
    part("month"),
    part("day"),
    part("hour") * 60 + part("minute") + part("second") / 60,
  );
  return Math.round(((wall - at) / 60_000) * 60) / 60;
}

function position(
  at: number,
  latitude: number,
  solar: number | null,
  longitude = 0,
): Sun {
  const T = (at / 86_400_000 + 2440587.5 - 2451545) / 36525;
  const L0 = turned(280.46646 + T * (36000.76983 + T * 0.0003032));
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const sin = (degrees: number) => Math.sin(degrees * RAD);
  const cos = (degrees: number) => Math.cos(degrees * RAD);
  const C =
    sin(M) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    sin(2 * M) * (0.019993 - 0.000101 * T) +
    sin(3 * M) * 0.000289;
  const omega = 125.04 - 1934.136 * T;
  const lambda = L0 + C - 0.00569 - 0.00478 * sin(omega);
  const tilt =
    23 +
    (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60 +
    0.00256 * cos(omega);
  const declination = Math.asin(sin(tilt) * sin(lambda)) / RAD;
  let hour: number;
  if (solar !== null) hour = solar / 4 - 180;
  else {
    const y = Math.tan((tilt / 2) * RAD) ** 2;
    const equation =
      (4 *
        (y * sin(2 * L0) -
          2 * e * sin(M) +
          4 * e * y * sin(M) * cos(2 * L0) -
          0.5 * y * y * sin(4 * L0) -
          1.25 * e * e * sin(2 * M))) /
      RAD;
    const minutes = ((at / 60_000) % 1440) + equation + 4 * longitude;
    hour = (((minutes % 1440) + 1440) % 1440) / 4 - 180;
  }
  const up =
    sin(latitude) * sin(declination) +
    cos(latitude) * cos(declination) * cos(hour);
  const altitude = Math.asin(Math.max(-1, Math.min(1, up))) / RAD;
  const azimuth =
    Math.atan2(
      -sin(hour) * cos(declination),
      cos(latitude) * sin(declination) -
        sin(latitude) * cos(declination) * cos(hour),
    ) / RAD;
  return { altitude, azimuth: turned(azimuth) };
}

/**
 * The sun at this hour. With a longitude and a time zone the hour is the
 * clock's; without them it is the sun's own, and noon is when it is highest.
 */
export function sunAt(sky: SetSky, day: SetDay, minutes: number): Sun {
  const at = utc(day.year ?? USUAL_YEAR, day.month, day.day, minutes);
  if (sky.longitude === undefined || !sky.zone)
    return position(at, sky.latitude, minutes);
  let real = at;
  try {
    // Twice, because the offset asked for is the one in force at the answer.
    for (let i = 0; i < 2; i++) real = at - zoneOffset(sky.zone, real) * 60_000;
  } catch {
    return position(at, sky.latitude, minutes);
  }
  return position(real, sky.latitude, null, sky.longitude);
}

export interface Daylight {
  /** Minutes after midnight, or null when it does not happen that day. */
  rise: number | null;
  set: number | null;
  /** When the sun is highest, and how high. */
  noon: number;
  highest: number;
}

export function daylight(sky: SetSky, day: SetDay): Daylight {
  const height = (minutes: number) => sunAt(sky, day, minutes).altitude;
  const step = 10;
  let [rise, set, noon, highest] = [
    null as number | null,
    null as number | null,
    720,
    -90,
  ];
  let before = height(0);
  const edge = (from: number, to: number) => {
    const rising = height(to) > SUNSET;
    let [low, high] = [from, to];
    while (high - low > 0.25) {
      const middle = (low + high) / 2;
      if (height(middle) > SUNSET === rising) high = middle;
      else low = middle;
    }
    return Math.round((low + high) / 2);
  };
  for (let minutes = step; minutes <= 1440; minutes += step) {
    const now = height(minutes);
    if (before <= SUNSET && now > SUNSET)
      rise ??= edge(minutes - step, minutes);
    if (before > SUNSET && now <= SUNSET) set = edge(minutes - step, minutes);
    if (now > highest) [noon, highest] = [minutes, now];
    before = now;
  }
  return { rise, set, noon, highest };
}

export type SkyLight = "day" | "low sun" | "twilight" | "last light" | "night";

export function skyLight(altitude: number): SkyLight {
  if (altitude > 6) return "day";
  if (altitude > SUNSET) return "low sun";
  if (altitude > -6) return "twilight";
  return altitude > -12 ? "last light" : "night";
}

const COMPASS = [
  "north",
  "north-north-east",
  "north-east",
  "east-north-east",
  "east",
  "east-south-east",
  "south-east",
  "south-south-east",
  "south",
  "south-south-west",
  "south-west",
  "west-south-west",
  "west",
  "west-north-west",
  "north-west",
  "north-north-west",
];
export const compass = (azimuth: number): string =>
  COMPASS[Math.round(turned(azimuth) / 22.5) % 16];

export interface Town {
  town: string;
  latitude: number;
  longitude: number;
  zone: string;
}

/** Enough of the world to pick a sky from without going online. */
export const TOWNS: readonly Town[] = [
  ["Accra", 5.6, -0.19, "Africa/Accra"],
  ["Algiers", 36.75, 3.06, "Africa/Algiers"],
  ["Amsterdam", 52.37, 4.9, "Europe/Amsterdam"],
  ["Athens", 37.98, 23.73, "Europe/Athens"],
  ["Auckland", -36.85, 174.76, "Pacific/Auckland"],
  ["Baghdad", 33.31, 44.37, "Asia/Baghdad"],
  ["Bangkok", 13.76, 100.5, "Asia/Bangkok"],
  ["Beijing", 39.9, 116.4, "Asia/Shanghai"],
  ["Berlin", 52.52, 13.4, "Europe/Berlin"],
  ["Bogotá", 4.71, -74.07, "America/Bogota"],
  ["Boston", 42.36, -71.06, "America/New_York"],
  ["Buenos Aires", -34.6, -58.38, "America/Argentina/Buenos_Aires"],
  ["Cairo", 30.04, 31.24, "Africa/Cairo"],
  ["Cape Town", -33.92, 18.42, "Africa/Johannesburg"],
  ["Chicago", 41.88, -87.63, "America/Chicago"],
  ["Copenhagen", 55.68, 12.57, "Europe/Copenhagen"],
  ["Dakar", 14.72, -17.47, "Africa/Dakar"],
  ["Delhi", 28.61, 77.21, "Asia/Kolkata"],
  ["Denver", 39.74, -104.99, "America/Denver"],
  ["Dublin", 53.35, -6.26, "Europe/Dublin"],
  ["Edinburgh", 55.95, -3.19, "Europe/London"],
  ["Hanoi", 21.03, 105.85, "Asia/Ho_Chi_Minh"],
  ["Havana", 23.11, -82.37, "America/Havana"],
  ["Helsinki", 60.17, 24.94, "Europe/Helsinki"],
  ["Istanbul", 41.01, 28.98, "Europe/Istanbul"],
  ["Jakarta", -6.21, 106.85, "Asia/Jakarta"],
  ["Jerusalem", 31.77, 35.21, "Asia/Jerusalem"],
  ["Kingston", 17.97, -76.79, "America/Jamaica"],
  ["Lagos", 6.52, 3.38, "Africa/Lagos"],
  ["Lima", -12.05, -77.04, "America/Lima"],
  ["Lisbon", 38.72, -9.14, "Europe/Lisbon"],
  ["London", 51.5, -0.13, "Europe/London"],
  ["Los Angeles", 34.05, -118.24, "America/Los_Angeles"],
  ["Madrid", 40.42, -3.7, "Europe/Madrid"],
  ["Marseille", 43.3, 5.37, "Europe/Paris"],
  ["Melbourne", -37.81, 144.96, "Australia/Melbourne"],
  ["Mexico City", 19.43, -99.13, "America/Mexico_City"],
  ["Montreal", 45.5, -73.57, "America/Toronto"],
  ["Moscow", 55.76, 37.62, "Europe/Moscow"],
  ["Mumbai", 19.08, 72.88, "Asia/Kolkata"],
  ["Nairobi", -1.29, 36.82, "Africa/Nairobi"],
  ["New Orleans", 29.95, -90.07, "America/Chicago"],
  ["New York", 40.71, -74.01, "America/New_York"],
  ["Oslo", 59.91, 10.75, "Europe/Oslo"],
  ["Paris", 48.86, 2.35, "Europe/Paris"],
  ["Prague", 50.08, 14.44, "Europe/Prague"],
  ["Reykjavík", 64.15, -21.94, "Atlantic/Reykjavik"],
  ["Rio de Janeiro", -22.91, -43.17, "America/Sao_Paulo"],
  ["Rome", 41.9, 12.5, "Europe/Rome"],
  ["San Francisco", 37.77, -122.42, "America/Los_Angeles"],
  ["Santiago", -33.45, -70.67, "America/Santiago"],
  ["Seoul", 37.57, 126.98, "Asia/Seoul"],
  ["Singapore", 1.35, 103.82, "Asia/Singapore"],
  ["St Petersburg", 59.93, 30.36, "Europe/Moscow"],
  ["Stockholm", 59.33, 18.07, "Europe/Stockholm"],
  ["Sydney", -33.87, 151.21, "Australia/Sydney"],
  ["Tehran", 35.69, 51.39, "Asia/Tehran"],
  ["Tokyo", 35.68, 139.69, "Asia/Tokyo"],
  ["Toronto", 43.65, -79.38, "America/Toronto"],
  ["Tromsø", 69.65, 18.96, "Europe/Oslo"],
  ["Vancouver", 49.28, -123.12, "America/Vancouver"],
  ["Venice", 45.44, 12.33, "Europe/Rome"],
  ["Vienna", 48.21, 16.37, "Europe/Vienna"],
  ["Warsaw", 52.23, 21.01, "Europe/Warsaw"],
].map(([town, latitude, longitude, zone]) => ({
  town: town as string,
  latitude: latitude as number,
  longitude: longitude as number,
  zone: zone as string,
}));
