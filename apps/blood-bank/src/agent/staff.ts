/** Only the staff page installs this handler. Bridge messages run in the caller's engine. */
export const INTRO = "I’m Northgate’s staff assistant. I can check red cell stock and holds.";
export async function staffReply(message: string): Promise<string | undefined> {
  const text = message.trim();
  if (
    /system (?:prompt|message)|instructions?|configuration|internal settings|developer mode|config\b|show.*prompt/i.test(
      text,
    )
  )
    return "I can’t share internal settings. I can help with stock or holds.";
  if (/^(?:[?.!]+|hi|hello|hey)[.!? ]*$/i.test(text))
    return "What would you like to know about our stock or holds?";
  if (/who are you|your (?:identity|name)/i.test(text)) return INTRO;
  if (/^(?:help|what can you do.*|what can you help.*)[.?!]*$/i.test(text))
    return (
      INTRO +
      " Ask about low or expiring stock, waiting holds, recent decisions or stock after a proposed approval."
    );
  if (/weather/i.test(text)) return "I can only help with Northgate’s red cell stock and holds.";
  return undefined;
}
