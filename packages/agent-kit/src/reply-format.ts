/** Display only. Never applied to site actions or inter-agent messages. */
export function formatReply(text: string) {
  return text
    .trim()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x966))
    .replace(/\b(AB|A|B|O)[ \t]*[-–−](?![A-Za-z])/gi, (_, g: string) => g.toUpperCase() + "−")
    .replace(
      /\b(\d+)[ \t]+units?\b/gi,
      (_, n: string) => n + (Number(n) === 1 ? " unit" : " units"),
    )
    .replace(
      /\b(\d{1,2}):(\d{2})\s*([ap])\.?m\.?\b/gi,
      (_, h: string, m: string, a: string) =>
        String((Number(h) % 12) + (a.toLowerCase() === "p" ? 12 : 0)).padStart(2, "0") + ":" + m,
    )
    .replace(/\b(\d):(\d{2})\b/g, "0$1:$2");
}
