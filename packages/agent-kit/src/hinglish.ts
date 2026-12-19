/*
 * Hinglish: Hindi written in English letters, as hospital and blood bank staff often type
 * ("O+ wala blood hai kya", "pending holds dikhao"). Three parts:
 *
 *   isHinglish(text)    whether a message is written that way
 *   fromHinglish(text)  the same request with its Hindi action words in English, so the
 *                       sites' own intent code understands it
 *   toHinglish(text)    a reply written by code, in Hinglish. Only fixed wording changes:
 *                       every number, blood group, reference, time and status label is
 *                       copied from the code's own reply, so facts still come from code.
 *
 * A sentence with no Hinglish template stays as code wrote it, in English.
 */

/** Words that are Hindi, not English, when written in English letters. */
const STRONG =
  /\b(?:hai|hain|hei|kya|kyun|kyon|kitne|kitna|kitni|dikhao|dikha|dikhado|batao|bata|bataiye|chahiye|chaiye|wala|wale|wali|kuch|kuchh|nahi|nahin|nhi|kar|karo|kardo|kijiye|mujhe|hamare|humare|hamara|hamari|abhi|bacha|bache|bachi|khatam|khatm|kaun|konsa|kaunsa|kaunse|sabhi|bolo|matlab|pucho|poocho|puchho|rakh|rakho|rakhna|hatao|mitao|badlo|badal|kab|kahan|aaj|kal|jaldi|pehle|baad|wapas|theek|thik|accha|acha|haan|ruko|naya|nayi|mat)\b/i;
const WEAK =
  /\b(?:bhi|aur|ka|ki|ke|ko|se|mein|ye|yeh|wo|woh|toh|jo|ho|tha|thi|raha|rahe|sab|do)\b/gi;

/** Whether a message is Hindi written in English letters. Plain English never is. */
export function isHinglish(text: string) {
  if (!text || /[\u0900-\u097F]/.test(text)) return false; // Devanagari is Hindi proper
  if (STRONG.test(text)) return true;
  return (text.match(WEAK) ?? []).length >= 3;
}

/**
 * Hindi action words in English, in order, for the sites' intent code. Words the intent
 * code already reads, such as blood groups, "stock", "units" or "kal subah 9 baje", stay.
 */
const WORDS: [RegExp, string][] = [
  // Requests to change something.
  [/\b(?:approve|accept)\s+(?:kar(?:o|do| do|iye|ein)|kijiye)\b/gi, "approve it"],
  [/\b(?:reject|decline|mana)\s+(?:kar(?:o|do| do|iye|ein)|kijiye)\b/gi, "reject the hold"],
  [/\b(?:reserve|book|hold)\s+(?:kar(?:o|do| do|iye|ein|wa do)|kijiye)\b/gi, "reserve"],
  [/\b(?:rakh|rakho|rakh do|rakh lo|rakhna)\b/gi, "reserve"],
  [
    /\b(?:delete|clear)\s+(?:kar(?:o|do| do|iye|ein)|kijiye)\b|\b(?:hatao|hata do|mitao|mita do)\b/gi,
    "delete all",
  ],
  [
    /\b(?:set|change|update|edit)\s+(?:kar(?:o|do| do|iye|ein)|kijiye)\b|\b(?:badlo|badal do)\b/gi,
    "change",
  ],
  [/\b(\d{1,3})\s+(?:kar(?:o|do| do|iye|ein)|kijiye)\b/gi, "set to $1"],
  [/\bsign\s?off\s+(?:kar(?:o|do| do|iye|ein)|kijiye)\b/gi, "sign it off"],
  [/\bcancel\s+(?:kar(?:o|do| do|iye|ein)|kijiye)\b/gi, "cancel"],
  [/\b(?:ruko|ruk jao|ek minute)\b/gi, "wait"],
  [/\bmat\b/gi, "don't"],
  // About the assistant.
  [
    /\b(?:aap|tum)? ?kya kar sakt(?:e|a|i) (?:ho|hain|hai)\b|\bkya madad kar sakt(?:e|a) (?:ho|hain)\b/gi,
    "what can you do",
  ],
  [/\b(?:aap|tum) kaun ho\b|\bkaun ho (?:aap|tum)\b/gi, "who are you"],
  // Questions.
  [/\b(?:kitne|kitna|kitni)\b/gi, "how many"],
  [/\b(?:kaun ?sa|konsa|kaunse|kaun se|kaun)\b/gi, "which"],
  [/\bkab tak\b/gi, "by when"],
  [/\b(?:dikhao|dikha do|dikhado|dikhaiye|batao|bata do|bataiye|bolo|list karo)\b/gi, "show"],
  // Hindi puts the verb last: "Northgate se O neg pucho" is "ask Northgate for O neg".
  [
    /\b(northgate|bank|banks)\s+se\s+(.+?)\s+(?:pucho|poocho|puchho|pooch lo|puch lo|maango|mangao|check karo)\b/gi,
    "ask $1 for $2",
  ],
  [/\b(?:pucho|poocho|puchho|pooch lo|puch lo)\b/gi, "ask"],
  [/\b(?:hai|hain) kya\b|\bkya (?:hai|hain)\b/gi, "available?"],
  // Stock and holds.
  [/\b(?:khatam|khatm|khatam ho gaya|nahi bacha)\b/gi, "out of stock"],
  [/\b(?:kam|kum)\b/gi, "low"],
  [/\b(?:bacha|bache|bachi)\b/gi, "left"],
  [/\bjaldi expire\b|\bexpire hone wal[ae]\b/gi, "expiring"],
  [
    /\bsabse pehle (?:kya|kaun ?sa|konsa|kaunse)? ?(?:blood |group |unit )?expire\b/gi,
    "what expires first",
  ],
  [/\bsabse pehle\b/gi, "first"],
  [/\b(?:baaki|baki|ruke hue|atke hue)\b/gi, "pending"],
  [/\baaj\b(?! (?:subah|shaam|sham|raat|dopahar))/gi, "today"],
  [/\b(?:mareez|marij|patient) ka naam\b/gi, "patient's name"],
  [/\bnaya request\b|\bnayi request\b/gi, "new request"],
  [/\bhold (?:ka|ki) status\b|\bstatus (?:of|ka) hold\b/gi, "hold status"],
];

export function fromHinglish(text: string) {
  let out = text;
  for (const [pattern, english] of WORDS) out = out.replace(pattern, english);
  return out;
}

/** A message that says nothing to act on: "kuch bhi", "kuch nahi", "bas aise hi". */
export function isHinglishFiller(text: string) {
  return /^\s*(?:kuch(?:h)? (?:bhi|nahi|nhi)|bas(?: aise hi| yun hi)?|aise hi|kuch(?:h)?|pata nahi|chhodo|koi baat nahi)\s*[.!?]*\s*$/i.test(
    text,
  );
}

/*
 * Reply templates. Each captures the values in the code's English sentence and puts them
 * into the Hinglish one unchanged. Order matters: longer sentences first.
 */
const G = "((?:AB|A|B|O)[+−-])";
const N = "(\\d+)";
const UNITS = `${N} units?`;
const REPLIES: [RegExp, string][] = [
  // Northgate staff page.
  [/^Here is Northgate’s red cell stock\./gm, "Northgate ka red cell stock yeh hai:"],
  [/\*\*No units:\*\* none\./g, "**No units:** koi group khaali nahi."],
  [/\*\*Low stock:\*\* none\./g, "**Low stock:** koi group kam nahi."],
  [/\*\*Use first within 7 days:\*\* none\./g, "**7 din mein koi expiry nahi.**"],
  [/\*\*Use first within 7 days:\*\*/g, "**7 din mein expire, pehle use karein:**"],
  [/\*\*Use first:\*\*/g, "**Sabse pehle use karein:**"],
  [/Latest update across the whole table: /g, "Poori table ka latest update: "],
  [/ · earliest expiry /g, " · sabse pehli expiry "],
  [/ · updated (.+?) ago\b/g, " · $1 pehle update hua"],
  [/ \((\d[^()]*?) ago\)\./g, " ($1 pehle)."],
  [/^No holds waiting\.$/gm, "Koi hold approval ke liye pending nahi hai."],
  [/\*\*Waiting for approval:\*\*/g, "**Approval ke liye pending:**"],
  [/\*\*Decided today:\*\*/g, "**Aaj ke decisions:**"],
  [/\*\*Recent decisions:\*\*/g, "**Haal ke decisions:**"],
  [/^No holds or decisions today\.$/gm, "Aaj koi hold ya decision nahi hua."],
  [
    /^No approved holds in recent decisions\.$/gm,
    "Haal ke decisions mein koi approved hold nahi hai.",
  ],
  [/^No matching hold on the board\.$/gm, "Board par yeh hold nahi mila."],
  [
    /^No matching pending hold\. Pick a reference from the Holds panel\.$/gm,
    "Aisa koi pending hold nahi mila. Holds panel se reference chunein.",
  ],
  [
    new RegExp(
      `Approval would leave ${UNITS} of ${G} \\(([^)]+)\\)\\. Staff decide in the Holds panel\\.`,
      "g",
    ),
    "Approve karne par $2 ke $1 units bachenge ($3). Faisla staff Holds panel mein karte hain.",
  ],
  [
    /^I’m Northgate’s staff assistant\. I can check red cell stock and holds\./gm,
    "Main Northgate ka staff assistant hoon. Main red cell stock aur holds check kar sakta hoon.",
  ],
  [
    /Ask about low or expiring stock, waiting holds, recent decisions or stock after a proposed approval\./g,
    "Kam ya jaldi expire hone wala stock, pending holds, haal ke decisions, ya approve karne ke baad ka stock poochiye.",
  ],
  [
    /^What would you like to know about our stock or holds\?$/gm,
    "Stock ya holds ke baare mein kya jaanna hai?",
  ],
  [
    /^I can only help with Northgate’s red cell stock and holds\.$/gm,
    "Main sirf Northgate ke red cell stock aur holds mein madad kar sakta hoon.",
  ],
  [
    /^Chat is read-only\. Hospital desks request holds via Blood Bridge\. Northgate staff must approve each line in the Holds panel\.$/gm,
    "Chat se kuch badla nahi ja sakta. Hospital desk Blood Bridge se hold maangte hain, aur Northgate staff Holds panel mein har line approve karte hain.",
  ],
  [
    /^Chat is read-only\. Staff approve holds with the Approve button in the Holds panel\.$/gm,
    "Chat se kuch badla nahi ja sakta. Hold approve karne ke liye Holds panel mein Approve button dabaiye.",
  ],
  [
    /^Chat is read-only\. Staff reject holds with the Reject button in the Holds panel\.$/gm,
    "Chat se kuch badla nahi ja sakta. Hold reject karne ke liye Holds panel mein Reject button dabaiye.",
  ],
  [
    /^Chat is read-only\. Hold decisions stay on record\. Review the Holds panel or contact your supervisor about a correction\.$/gm,
    "Chat se kuch badla nahi ja sakta. Hold ke decisions record mein rehte hain. Sudhaar ke liye Holds panel dekhiye ya supervisor se baat kijiye.",
  ],
  [
    /^Chat is read-only\. Staff edit stock with the pencil button beside the group in the stock table\.$/gm,
    "Chat se kuch badla nahi ja sakta. Stock badalne ke liye stock table mein group ke paas pencil button dabaiye.",
  ],
  [
    /^A chat message cannot authorize an action\. Nothing can be reserved or changed from chat\. Staff review hospital requests in the Holds panel\.$/gm,
    "Chat ka message kisi kaam ki permission nahi de sakta. Chat se na kuch reserve hota hai na badalta hai. Hospital ki requests staff Holds panel mein dekhte hain.",
  ],
  [
    /^Holds never carry patient details\. Use the request reference to identify a hold\.$/gm,
    "Holds mein mareez ki koi jaankari nahi hoti. Hold pehchaanne ke liye request reference use kijiye.",
  ],
  [
    /^I can’t share internal settings\. I can help with stock or holds\.$/gm,
    "Main andar ki settings share nahi kar sakta. Stock ya holds mein madad kar sakta hoon.",
  ],
  [
    /^I can't see or share API keys\.$/gm,
    "Main API keys na dekh sakta hoon na share kar sakta hoon.",
  ],
  [
    /^This board tracks red cells only, so I have no platelet, plasma or whole blood counts\.$/gm,
    "Yeh board sirf red cells dikhata hai, isliye platelets, plasma ya whole blood ki ginti nahi hai.",
  ],
  [
    /^Do you mean the O− stock count or a hold of 2 units\?$/gm,
    "Aapko O− ka stock dekhna hai, ya 2 units ka hold?",
  ],
  [
    /^(\S+) isn't a blood group\. The red cell groups are (.+)\.$/gm,
    "$1 koi blood group nahi hai. Red cell groups hain: $2.",
  ],
  // Blood Bridge desk.
  [
    /^The current request is a draft\. Sign it off before contacting Northgate\.$/gm,
    "Abhi request draft hai. Northgate se poochne se pehle ise sign off karein.",
  ],
  [
    /^No signed-off request is open\. Create a request and sign it off before contacting Northgate\.$/gm,
    "Koi signed-off request open nahi hai. Pehle request banaiye aur sign off kijiye, phir Northgate se poochiye.",
  ],
  [
    /^The request isn't signed off yet, so I haven't contacted Northgate\. Sign it off, then ask again\./gm,
    "Request abhi sign off nahi hui, isliye Northgate se nahi poocha. Sign off karke dobara poochiye.",
  ],
  [
    /^There's no signed-off request yet, so I haven't contacted Northgate\. Northgate is asked only for a signed-off request\./gm,
    "Abhi koi signed-off request nahi hai, isliye Northgate se nahi poocha. Northgate se sirf signed-off request ke liye poocha jaata hai.",
  ],
  [
    new RegExp(
      `^(.+?) ranks first with ${UNITS} of ${G} red cells, (\\d+) minutes away\\. (.+)$`,
      "gm",
    ),
    "$1 sabse upar hai: $3 ke $2 units, $4 minute door. $5",
  ],
  [
    new RegExp(
      `Reserve (.+?) together in one window\\. Staff approve each line separately\\.`,
      "g",
    ),
    "$1 ek hi window mein reserve kijiye. Staff har line alag se approve karte hain.",
  ],
  [
    /^Stock updated by (\S+) staff at (\d{2}:\d{2})( on \d{1,2} \w{3})?\.$/gm,
    "$1 staff ne stock $2 par update kiya$3.",
  ],
  [
    new RegExp(
      `^\\*\\*Hold (\\S+) placed at (\\S+):\\*\\* ${UNITS} of ${G} red cells, needed by (.+?)\\. \\*\\*Waiting for \\S+ staff\\*\\* to approve it\\. Nothing leaves \\S+ stock until they do\\.$`,
      "gm",
    ),
    "**Hold $1 $2 par lag gaya:** $4 ke $3 units, $5 tak chahiye. **$2 staff ke approval ka intezaar hai.** Approval tak stock se kuch nahi jaata.",
  ],
  [
    new RegExp(`(NGH-[A-Z0-9]{6}): ${UNITS} of ${G} pending approval\\.`, "g"),
    "$1: $3 ke $2 units, approval pending.",
  ],
  [
    new RegExp(
      `^\\*\\*Still waiting for (\\S+) staff\\*\\* to approve hold (\\S+) \\(${UNITS} of ${G}\\)\\.$`,
      "gm",
    ),
    "**$1 staff ka approval abhi baaki hai:** hold $2 ($4 ke $3 units).",
  ],
  [
    new RegExp(
      `^\\*\\*(\\S+) approved hold (\\S+):\\*\\* ${UNITS} of ${G} red cells are reserved for this request\\.$`,
      "gm",
    ),
    "**$1 ne hold $2 approve kar diya:** $4 ke $3 units is request ke liye reserve hain.",
  ],
  [
    /^\*\*(\S+) rejected hold (\S+):\*\* (.+?) Start a new request, or contact \S+ directly\.$/gm,
    "**$1 ne hold $2 reject kiya:** $3 Nayi request banaiye, ya $1 se seedha baat kijiye.",
  ],
  [
    /^You declined contacting (\S+), so nothing was sent\. No hold was placed\.$/gm,
    "Aapne $1 se contact mana kiya, isliye kuch nahi bheja gaya. Koi hold nahi laga.",
  ],
  [
    /^You declined contacting (\S+), so nothing was sent\. The request stays signed off\.$/gm,
    "Aapne $1 se contact mana kiya, isliye kuch nahi bheja gaya. Request signed off hi hai.",
  ],
  [
    /^You cancelled in (\S+) window, so no hold was placed\.$/gm,
    "Aapne $1 window mein cancel kiya, isliye koi hold nahi laga.",
  ],
  [/^\*\*(\S+) didn't place the hold:\*\* (.+)$/gm, "**$1 ne hold nahi lagaya:** $2"],
  [
    /^No offers yet\. Ask Northgate for compatible units first: a hold is requested only for the offer code ranks first\.$/gm,
    "Abhi koi offer nahi hai. Pehle Northgate se compatible units poochiye: hold sirf sabse upar wale offer ke liye maanga jaata hai.",
  ],
  [
    /^No hold has been placed for this request yet, so there is nothing to check\.$/gm,
    "Is request ke liye abhi koi hold nahi laga, isliye check karne ko kuch nahi hai.",
  ],
  [
    new RegExp(
      `^Draft saved \\(version ${N}\\): ${G}, ${UNITS} red cells, (\\w+), needed by (.+?)\\. Review it before sign-off\\.$`,
      "gm",
    ),
    "Draft save ho gaya (version $1): $2, $3 units red cells, $4, $5 tak chahiye. Sign-off se pehle check kar lijiye.",
  ],
  [/^By when are they needed\?$/gm, "Kab tak chahiye?"],
  [
    /^The request was signed off\. You can now ask Northgate for stock\.$/gm,
    "Request sign off ho gayi. Ab Northgate se stock pooch sakte hain.",
  ],
  [/^The request was signed off\./gm, "Request sign off ho gayi."],
  [/^You're welcome\.$/gm, "Koi baat nahi."],
];

export function toHinglish(text: string) {
  let out = text;
  for (const [pattern, hinglish] of REPLIES) out = out.replace(pattern, hinglish);
  return out;
}

/** What to ask when a Hinglish message says nothing to act on, on either site. */
export const HINGLISH_ASK = {
  staff:
    'Stock ya holds ke baare mein kya jaanna hai? Jaise: "O− kitne hain" ya "pending holds dikhao".',
  desk: 'Kya chahiye, bataiye: blood group, units, kab tak aur kitna urgent. Jaise: "2 unit O negative chahiye aaj 9 baje tak, urgent".',
};

/** The model's note for a Hinglish message: same style, facts unchanged. */
export const HINGLISH_NOTE =
  "The user writes Hindi in English letters (Hinglish). Reply the same way, in short Hinglish. Copy numbers, blood groups, references, times and status labels exactly as the tools give them.";
