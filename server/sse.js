export const HEARTBEAT_MS = 15_000;

export function createEventHub({ heartbeatMs = HEARTBEAT_MS } = {}) {
  const clients = new Set();
  const heartbeat = setInterval(() => {
    for (const response of clients) response.write(": ping\n\n");
  }, heartbeatMs);
  heartbeat.unref();

  return {
    attach(request, response) {
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      });
      response.write("retry: 2000\n\n");
      clients.add(response);
      request.on("close", () => clients.delete(response));
    },

    publish(event, data) {
      const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      for (const response of clients) response.write(frame);
    },

    close() {
      clearInterval(heartbeat);
      for (const response of clients) response.end();
      clients.clear();
    },
  };
}
