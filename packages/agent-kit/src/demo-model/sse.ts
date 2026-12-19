import type { Reply } from "./protocol.js";

export function streamReply(reply: Reply, index: number) {
  const text = typeof reply === "string";
  const delta = text
    ? { role: "assistant", content: reply }
    : {
        role: "assistant",
        tool_calls: [
          {
            index: 0,
            id: "demo_" + index,
            type: "function",
            function: { name: reply.name, arguments: JSON.stringify(reply.args) },
          },
        ],
      };
  const chunk = {
    model: "blood-bridge-script",
    choices: [{ index: 0, delta, finish_reason: text ? "stop" : "tool_calls" }],
  };
  return new Response("data: " + JSON.stringify(chunk) + "\n\ndata: [DONE]\n\n", {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
  });
}

export function isDemoRequest(request: Request, origin: string) {
  if (request.method !== "POST" || request.url !== origin + "/demo-llm/v1/chat/completions")
    return false;
  const auth = request.headers.get("authorization");
  return !auth || auth === "Bearer demo";
}
