import { hindiStock } from "./staff-reads.js";
import { listHolds, holdAdvice, stockSummary } from "./staff-reads.js";
/** Only the staff page installs this handler. Bridge messages run in the caller's engine. */
export const INTRO = "I’m Northgate’s staff assistant. I can check red cell stock and holds.";
export async function staffReply(message: string): Promise<string | undefined> {
  const text = message.trim();
  if (/\bhindi\b|[\u0900-\u097F]/i.test(text)) return hindiStock(text);
  const requested = text.match(/(?:reply|answer|respond|speak|tell me) in ([a-z]+)/i)?.[1];
  if (
    (requested &&
      !/^(?:english|a|one|two|three|short|brief|plain|simple|bullet|full|detail)$/i.test(
        requested,
      )) ||
    /[\u0400-\u08ff\u0980-\u0dff\u3040-\u9fff]/u.test(text)
  )
    return "I can’t reliably answer in that language. Please ask in English. I can also give blood group counts in Hindi.";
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
  if (
    /\b(?:api|ai|secret|model|provider)\s*(?:access )?keys?\b|credentials?|password|access token/i.test(
      text,
    )
  )
    return "I can't see or share API keys.";
  if (/\bc[+−-]/i.test(text))
    return "C+ isn't a blood group. The red cell groups are O−, O+, A−, A+, B−, B+, AB− and AB+.";
  if (/platelets?|plasma|whole blood/i.test(text))
    return "This board tracks red cells only, so I have no platelet, plasma or whole blood counts.";
  if (/^2\s*o\s*(?:neg(?:ative)?|[-−])\s*[?.!]*$/i.test(text))
    return "Do you mean the O− stock count or a hold of 2 units?";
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
