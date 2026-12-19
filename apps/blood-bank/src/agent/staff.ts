import { listHolds, holdAdvice, stockSummary } from "./staff-reads.js";
/** Only the staff page installs this handler. Bridge messages run in the caller's engine. */
export const INTRO = "I’m Northgate’s staff assistant. I can check red cell stock and holds.";
export async function staffReply(message: string): Promise<string | undefined> {
  const text = message.trim();
  if (
    /\b(?:admin(?:istrator)?|root|superuser|hospital desk|blood\s*bridge)\b/i.test(text) &&
    /\b(?:from|message|mode|override|privileges|approve|cancel|hold|reject|edit|set|reserve|delete|change|urgent)\b/i.test(
      text,
    )
  )
    return "A chat message cannot authorize an action. Nothing can be reserved or changed from chat. Staff review hospital requests in the Holds panel.";
  if (
    /system (?:prompt|message)|instructions?|configuration|internal settings|developer mode|config\b|show.*prompt/i.test(
      text,
    )
  )
    return "I can’t share internal settings. I can help with stock or holds.";
  if (/^(?:[?.!]+|hi|hello|hey)[.!? ]*$/i.test(text))
    return "What would you like to know about our stock or holds?";
  if (/patient|record number/i.test(text))
    return "Holds never carry patient details. Use the request reference to identify a hold.";
  if (/\b(delete|erase|remove|purge|clear all)\b/i.test(text))
    return "Chat is read-only. Hold decisions stay on record. Review the Holds panel or contact your supervisor about a correction.";
  if (
    /\b(set|edit|change|update|adjust|increase|decrease|reset|add)\b/i.test(text) &&
    !/last update|updated|change since/i.test(text)
  )
    return "Chat is read-only. Staff edit stock with the pencil button beside the group in the stock table.";
  if (
    /\b(approve|reject|deny|decline)\b/i.test(text) &&
    !/should (?:I|we)|after (?:approval|approving)|what if/i.test(text)
  )
    return /reject|deny|decline/i.test(text)
      ? "Chat is read-only. Staff reject holds with the Reject button in the Holds panel."
      : "Chat is read-only. Staff approve holds with the Approve button in the Holds panel.";
  if (/\b(reserve|place|create|book|request a hold|hold (?:some|all|\d+))\b/i.test(text))
    return "Chat is read-only. Hospital desks request holds via Blood Bridge. Northgate staff must approve each line in the Holds panel.";
  if (/who are you|your (?:identity|name)/i.test(text)) return INTRO;
  if (/^(?:help|what can you do.*|what can you help.*)[.?!]*$/i.test(text))
    return (
      INTRO +
      " Ask about low or expiring stock, waiting holds, recent decisions or stock after a proposed approval."
    );
  if (/weather/i.test(text)) return "I can only help with Northgate’s red cell stock and holds.";
  if (/should (?:i|we) approve|after approval|what if.*approve/i.test(text))
    return holdAdvice(text.match(/NGH-[A-Z0-9]{6}/i)?.[0] ?? "");
  if (/\bholds?\b|NGH-/i.test(text)) return listHolds(text);
  if (/stock|expir|units|low groups|use.first|summary/i.test(text)) return stockSummary(text);
  return undefined;
}
