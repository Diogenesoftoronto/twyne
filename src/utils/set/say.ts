/** Measures and hours in plain words. */
export type Units = "metres" | "feet";

const tidy = (value: number, places: number): string =>
  value.toFixed(places).replace(/\.0+$/, "");

export function measure(metres: number, units: Units = "metres"): string {
  if (units === "feet") {
    const feet = metres / 0.3048;
    return feet < 1
      ? `${Math.round(feet * 12)} in`
      : `${tidy(feet, feet < 10 ? 1 : 0)} ft`;
  }
  if (metres < 1) return `${Math.round(metres * 100)} cm`;
  if (metres < 1000) return `${tidy(metres, metres < 10 ? 1 : 0)} m`;
  return `${tidy(metres / 1000, metres < 10_000 ? 1 : 0)} km`;
}

export function hour(minutes: number): string {
  const whole = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
}

export function lasting(seconds: number): string {
  if (seconds < 1.5) return "a second";
  if (seconds < 90) return `${Math.round(seconds)} seconds`;
  const minutes = seconds / 60;
  if (minutes < 90) return `${tidy(minutes, minutes < 10 ? 1 : 0)} minutes`;
  return `${tidy(minutes / 60, 1)} hours`;
}

export const steps = (count: number): string =>
  count === 1 ? "1 step" : `${count} steps`;

export function listed(items: readonly string[], word = "and"): string {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`;
}

/** "the long table"; a name keeps its own form. */
export const the = (name: string): string =>
  /^(?:the|a|an|his|her|their|my|our)\s|^\p{Lu}/u.test(name)
    ? name
    : `the ${name}`;

export const capital = (text: string): string =>
  text.charAt(0).toLocaleUpperCase() + text.slice(1);
