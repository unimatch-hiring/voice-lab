export function safetyApiBase(): string {
  const configured = import.meta.env.VITE_SAFETY_API;
  if (typeof configured === "string" && configured !== "") return configured;
  return import.meta.env.DEV ? "/safety-api" : "";
}
