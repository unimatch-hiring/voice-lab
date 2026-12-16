export const DEFAULT_WORKER_URL = "https://voice-lab-token-minter.shupilkin.workers.dev";
export const LLM_TIMEOUT_MS = 30_000;

export function createProxyLlm({ workerUrl = DEFAULT_WORKER_URL, key, fetchImpl = fetch, timeoutMs = LLM_TIMEOUT_MS }) {
  const base = `${workerUrl.replace(/\/+$/, "")}/llm/v1`;
  const call = async (path, { headers = {}, ...init }) => {
    const response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${key}`, ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, text: await response.text() };
  };
  return {
    complete: (body) =>
      call("/chat/completions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    listModels: () => call("/models", { method: "GET" }),
  };
}
