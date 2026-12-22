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
  [/\bnext kya hai\b/gi, "what is next"],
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
/** "in 5 h" → "5 h mein": a time from now, the Hinglish way round. */
const fromNow = (text: string) => text.replace(/\bin (\d[^()]*?)(?=\)|$)/g, "$1 mein");
/** "in 1 h (Fri 18 Dec, 14:30)" → "1 h mein (Fri 18 Dec, 14:30)". */
const soon = (text: string) => fromNow(text.replace(/^in (\d[^(]*?) \(/, "$1 mein ("));
/** The request line "O−, 2 units red cells, Urgent, needed by Fri 18 Dec, 17:00 (in 5 h)". */
const REQ = `${"((?:AB|A|B|O)[+−-])"}, (\\d+) units? red cells, (\\w+), needed by ([^.\\n]+)`;
const reqLine = (g: string, n: string, u: string, w: string) =>
  `${g}, ${n} ${n === "1" ? "unit" : "units"} red cells, ${u}, ${fromNow(w)} tak chahiye`;
const RANK_WORDS: Record<string, string> = {
  "exact match": "exact match",
  "compatible substitute": "compatible substitute",
  "full supply": "poori supply",
  "partial supply": "adhoori supply",
  "fresh stock": "taaza stock",
  "stock may be out of date": "stock purana ho sakta hai",
  "stock needs rechecking": "stock dobara check karna hoga",
  "Exact match": "Exact match",
  "Compatible substitute": "Compatible substitute",
};
const rankWords = (text: string) =>
  text.replace(
    /\b(?:exact match|compatible substitute|full supply|partial supply|fresh stock|stock may be out of date|stock needs rechecking)\b/gi,
    (w) => RANK_WORDS[w] ?? RANK_WORDS[w.toLowerCase()] ?? w,
  );

type Reply = string | ((...match: string[]) => string);
const REPLIES: [RegExp, Reply][] = [
  [
    /^I can structure a red cell request,.*?ask (.+?) for compatible stock .*?For example: (.+)$/gm,
    "Main request ka draft bana sakta hoon. Doctor ke sign-off aur aapki permission ke baad $1 se stock pooch kar offers rank karta hoon. Jaise $2",
  ],
  [/Hi, I'm this desk's assistant\./g, "Namaste, main is desk ka assistant hoon."],
  [
    /I'm an AI assistant for this blood request desk\.[^\n]+/g,
    "Main is desk ka AI assistant hoon. Main request banane, doctor ka sign-off lene aur aapki permission se Northgate ka stock check karne mein madad karta hoon. Faisla aap aur doctor lete hain.",
  ],
  [
    /I can read requests in Hindi or Hinglish[^\n]+/g,
    "Aap English, Hindi ya Hinglish mein likh sakte hain. Jawab ki language Assistant ke paas chuniye.",
  ],
  [
    /(?:Weather is|Jokes are|That's) outside what I can help with here\. I only handle red cell requests for this desk\./g,
    "Main sirf is desk ki red cell requests mein madad kar sakta hoon.",
  ],
  [
    /I can't see or share API keys\. Your key stays in this browser and goes only to your AI provider; you can change it in AI model settings\./g,
    "Main API keys dekh ya share nahi kar sakta. Key sirf aapke AI provider ko jaati hai. AI model settings mein badal sakte hain.",
  ],
  [/\*\*No request yet\.\*\*/g, "**Abhi koi request nahi hai.**"],
  [
    /There's no request yet, so there's no deadline\./g,
    "Abhi koi request nahi hai, isliye deadline bhi nahi hai.",
  ],
  [
    /There's no request yet, so there's nothing to time\./g,
    "Abhi koi request nahi hai, isliye samay nahi bata sakta.",
  ],
  [/There's no request to cancel\./g, "Cancel karne ke liye koi request nahi hai."],
  [/There's nothing to undo\./g, "Undo karne ke liye koi badlav nahi hai."],
  [/No bank has been ranked yet\./g, "Abhi kisi bank ki ranking nahi hui."],
  [
    /A request has to be signed off and Northgate asked first\./g,
    "Pehle sign-off lijiye aur Northgate se stock poochiye.",
  ],
  [
    /Sign off the request before asking banks\./g,
    "Banks se poochne se pehle request sign off kijiye.",
  ],
  [
    /The request was signed off\. Select Ask banks to compare stock\./g,
    "Request sign off ho gayi. Stock compare karne ke liye Ask banks dabaiye.",
  ],
  [
    /Confirmation uncertain\. Check hold status before trying again\./g,
    "Confirmation ka pata nahi chala. Dobara koshish se pehle Check hold status dabaiye.",
  ],
  [/Choose another bank or start a new request\./g, "Doosra bank chuniye ya nayi request banaiye."],
  [
    /This bank already has a hold for this request\. Check hold status\./g,
    "Is request ka hold is bank mein pehle se hai. Check hold status dabaiye.",
  ],
  [/Ask banks\. Needed by ([^\n]+?)\.$/gm, "Ask banks dabaiye. $1 tak chahiye."],
  [
    /^3\. \*\*Ask banks\.\*\* After sign-off.*$/gm,
    "3. **Ask banks.** Sign-off ke baad har site ke liye ek baar Allow ya reload tak Always allow chuniye. Patient ka naam aur record number isi page par rehte hain.",
  ],
  [/Ask Northgate for compatible units first\./g, "Pehle Northgate se compatible units poochiye."],
  [
    /No hold is waiting right now, so there's nothing to approve\. A bank's staff approve its holds on their own site, never from this chat\./g,
    "Abhi koi hold pending nahi hai. Sirf bank ke staff apni site par approve kar sakte hain.",
  ],
  [
    /An? (\S+) patient can receive red cells from \*\*(.+?)\*\* only\./g,
    "$1 patient ko sirf **$2** ke red cells de sakte hain.",
  ],
  [
    /An? (\S+) patient can receive red cells from \*\*(.+?)\*\*, in that order of preference: the same group first, then substitutes\./g,
    (_, group, list) =>
      group +
      " patient ke liye is kram mein red cells de sakte hain: **" +
      list.replace(" and ", " aur ") +
      "**. Pehle wahi group, phir compatible groups.",
  ],
  [
    /Rh-negative patients get Rh-negative units only\./g,
    "Rh-negative patient ko sirf Rh-negative units milte hain.",
  ],
  [
    /AB\+ patients can receive every group\./g,
    "AB+ patient ko har group ke red cells mil sakte hain.",
  ],
  [
    /I run this red cell request desk with you, one step at a time:/g,
    "Red cell request ke liye ye steps hain:",
  ],
  [
    /^1\. \*\*Draft\.\*\* Tell me the group,.*$/gm,
    "1. **Draft.** Group, units, kab tak chahiye aur urgency bataiye. Kuch adhoora ya alag hua toh main poochunga.",
  ],
  [
    /^2\. \*\*Sign-off\.\*\* A doctor confirms.*$/gm,
    "2. **Sign-off.** Doctor confirm karte hain, phir group aur units lock ho jaate hain.",
  ],
  [
    /^3\. \*\*Ask Northgate\.\*\* Only after.*$/gm,
    "3. **Ask Northgate.** Sign-off ke baad consent card par Allow dabaiye. Patient ka naam aur record number isi page par rehte hain.",
  ],
  [
    /^4\. \*\*Rank\.\*\* Code ranks.*$/gm,
    "4. **Rank.** Code pehle ek bank se poori supply dekhta hai, phir split. Exact units, compatible groups, travel time aur expiry se ranking hoti hai.",
  ],
  [
    /^5\. \*\*Reserve\.\*\* (?:Say|Select) .*$/gm,
    "5. **Reserve.** Bank chuniye aur uski window mein confirm kijiye. Split ke liye har bank alag confirm kijiye. Status mujhse pooch sakte hain.",
  ],
  [
    /You can also ask who can donate to a group,.+$/gm,
    "Compatible groups, stock, expiry, status ya ranking pooch sakte hain. Kabhi bhi ruk sakte hain, cancel kar sakte hain ya nayi request bana sakte hain.",
  ],
  [/\*\*Now:\*\*/g, "**Abhi:**"],
  [
    /Patient details stay in the form, not the chat\./g,
    "Patient ki jaankari sirf form mein rehti hai.",
  ],
  [
    /I couldn't finish that reply, and nothing was changed\. Please try again or rephrase\./g,
    "Jawab poora nahi ho saka. Kuch nahi badla. Dobara poochiye.",
  ],
  [
    /The assistant could not complete the request\. Please try again\./g,
    "Request poori nahi hui. Dobara koshish kijiye.",
  ],
  [
    /The request timed out\. Please try again\./g,
    "Request ka samay khatam ho gaya. Dobara koshish kijiye.",
  ],
  [
    /Network connection failed\. Check your connection, the provider URL and browser access \(CORS\)\./g,
    "Connection nahi hua. Network, provider URL aur browser access (CORS) check kijiye.",
  ],
  [/AI provider overloaded \(HTTP 503\)\./g, "AI provider busy hai (HTTP 503)."],
  [
    /It could not take the request right now\. Wait a minute, then try again\./g,
    "Ek minute baad dobara koshish kijiye.",
  ],
  [
    /AI provider denied access \(HTTP 401 or 403\)\./g,
    "AI provider ne access nahi diya (HTTP 401 ya 403).",
  ],
  [
    /Check the key and the model in AI model settings\./g,
    "AI model settings mein key aur model check kijiye.",
  ],
  [/Cancelled\. Nothing was changed\./g, "Cancel ho gaya. Kuch nahi badla."],
  [
    /Cancelled draft version (\d+) \(([^)]+)\)\. It was never signed off, and nothing was sent to Northgate\./g,
    "Draft version $1 ($2) cancel ho gaya. Sign-off nahi hua tha aur Northgate ko kuch nahi bheja gaya.",
  ],
  // Bank staff page.
  [/^Here is ([^\n]+?)’s red cell stock\./gm, "$1 ka red cell stock yeh hai:"],
  [/\*\*No units:\*\* none\./g, "Koi group khaali nahi hai."],
  [/^No groups are out of stock\.$/gm, "Koi group khaali nahi hai."],
  [/^No groups are low\.$/gm, "Koi group kam nahi hai."],
  [/\*\*No units:\*\*/g, "**Khaali groups:**"],
  [/\*\*Low stock:\*\* none\./g, "Koi group kam nahi hai."],
  [/\*\*Low stock:\*\*/g, "**Kam stock wale groups:**"],
  [/\*\*Use first within 7 days:\*\* none\./g, "**7 din mein koi expiry nahi.**"],
  [/\*\*Use first within 7 days:\*\*/g, "**7 din mein expire, pehle use karein:**"],
  [/\*\*Use first:\*\*/g, "**Sabse pehle use karein:**"],
  [/Latest update across the whole table: /g, "Poori table ka latest update: "],
  [/ · earliest expiry /g, " · sabse pehli expiry "],
  // A hold line on the staff board: "· placed …· needed by …· decided …".
  [/ · placed /g, " · laga "],
  [/ · needed by /g, " · kab tak chahiye "],
  [/ · decided /g, " · faisla "],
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
    /^I’m ([^\n]+?)’s staff assistant\. I can check red cell stock and holds\./gm,
    "Main $1 ka staff assistant hoon. Main red cell stock aur holds check kar sakta hoon.",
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
    /^I can only help with ([^\n]+?)’s red cell stock and holds\.$/gm,
    "Main sirf $1 ke red cell stock aur holds mein madad kar sakta hoon.",
  ],
  [
    /^Chat is read-only\. Hospital desks request holds via Blood Bridge\. ([^\n]+?) staff must approve each line in the Holds panel\.$/gm,
    "Chat se kuch badla nahi ja sakta. Hospital desk Blood Bridge se hold maangte hain, aur $1 staff Holds panel mein har line approve karte hain.",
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
    /^I can't see or share API keys\.(?: Your key stays in this browser and goes only to your AI provider\.)?$/gm,
    "Main API keys na dekh sakta hoon na share kar sakta hoon. Aapki key isi browser mein rehti hai aur sirf aapke AI provider ko jaati hai.",
  ],
  [
    /^Hi\. What would you like to know about our stock or holds\?$/gm,
    "Namaste. Stock ya holds ke baare mein kya jaanna hai?",
  ],
  [
    /^No hold is waiting right now, so there is nothing to approve\. When one arrives, staff approve it with the Approve button in the Holds panel\.$/gm,
    "Abhi koi hold pending nahi hai, isliye approve karne ko kuch nahi hai. Jab hold aaye, Holds panel mein Approve button dabaiye.",
  ],
  [
    /Next: ask about stock or waiting holds, such as "how much O− is left\?" or "pending holds"\./g,
    'Aage: stock ya pending holds ke baare mein poochiye, jaise "O− kitne hain" ya "pending holds dikhao".',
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
  // Blood Bridge desk: draft questions and confirmations.
  [/Which blood group is the patient\?/g, "Patient ka blood group kya hai?"],
  [
    /How many units of red cells are needed\? Please give a whole number from 1 to 10\./g,
    "Red cells ke kitne units chahiye? 1 se 10 tak ek poori sankhya bataiye.",
  ],
  [new RegExp(`How many units of ${G} red cells\\?`, "g"), "$1 red cells ke kitne units chahiye?"],
  [
    new RegExp(
      `${N} units is more than Blood Bridge handles in one request \\(at most ${N}\\)\\. For more, call the blood banks directly\\. How many units for this request\\?`,
      "g",
    ),
    "Ek request mein Blood Bridge zyada se zyada $2 units leta hai, $1 nahi. Zyada ke liye blood banks ko seedha call kijiye. Is request ke liye kitne units?",
  ],
  [
    new RegExp(`${N} units is more than usual for one request\\. Is that right\\?`, "g"),
    "Ek request ke liye $1 units aam se zyada hain. Kya yeh sahi hai?",
  ],
  [/0 units: how many units are needed\?/g, "0 units: kitne units chahiye?"],
  [
    /Needed now, so I've marked it Emergency\. How soon exactly\?/g,
    "Abhi chahiye, isliye Emergency mark kiya hai. Theek kitni der mein?",
  ],
  [
    /That time has passed \(([^)]+)\)\. By when are they needed\?/g,
    "Woh samay nikal chuka hai ($1). Kab tak chahiye?",
  ],
  [
    /(\d{1,2}(?::\d{2})? [AP]M) today has passed\. Do you mean tomorrow at \1\?/g,
    "Aaj $1 ka samay nikal chuka hai. Kya aapka matlab kal $1 hai?",
  ],
  [/\bAt what time on (\w{3} \d{1,2} \w{3,4})\?/g, "$1 ko kitne baje tak chahiye?"],
  [
    /That's only (\d+) minutes away \(([^)]+)\)\. How urgent is it\?/g,
    "Yeh sirf $1 minute door hai ($2). Kitna urgent hai?",
  ],
  [
    /That's only (\d+) minutes away \(([^)]+)\), and it's marked Routine\. Is there time for transport and checks, and is Routine right\?/g,
    "Yeh sirf $1 minute door hai ($2), aur Routine mark hai. Kya transport aur checks ka samay hai, aur Routine sahi hai?",
  ],
  [
    /That's only (\d+) minutes away \(([^)]+)\)\. Is there time for transport and checks\?/g,
    "Yeh sirf $1 minute door hai ($2). Kya transport aur checks ka samay hai?",
  ],
  [/(?<=^|\. )How urgent is it\?/gm, "Kitna urgent hai?"],
  [
    /You marked this (Emergency|Routine), but it's needed (.+?) \(([^)]+)\)\. Is that right\?/g,
    (_, u: string, at: string, w: string) =>
      `Aapne ${u} mark kiya, lekin yeh ${fromNow(at)} chahiye (${w}). Kya yeh sahi hai?`,
  ],
  [
    new RegExp(`Last request was ${G}, this one is ${G}\\. New patient\\?`, "g"),
    "Pichhli request $1 ki thi, yeh $2 ki hai. Naya patient?",
  ],
  [
    /That's (.+?) away \(([^)]+)\)\. Is the date right\?/g,
    "Yeh $1 door hai ($2). Kya date sahi hai?",
  ],
  [/"([^"]+)": morning or evening\?/g, '"$1": subah ya shaam?'],
  [
    /It's around midnight\. Which day do you mean by tomorrow\?/g,
    "Abhi aadhi raat ka samay hai. Kal se aapka matlab kaunsa din hai?",
  ],
  [/Finish the request\. (?=So far: )/g, "Request poori kijiye. "],
  [
    /(?<=^|\. )So far: (.+)$/gm,
    (_, rest: string) => `Ab tak: ${rest.replace(/needed by/g, "kab tak")}`,
  ],
  // Draft changes.
  [
    /^Changed: (.+?)\. (?=Draft saved)/gm,
    (_, what: string) => `Badlav: ${what.replace(/\bNeeded by\b/g, "Kab tak")}. `,
  ],
  [
    new RegExp(
      `(?<=^|\\. )Draft saved \\(version ${N}\\): ${REQ}\\. Review it before sign-off\\.`,
      "gm",
    ),
    (_, v: string, g: string, n: string, u: string, w: string) =>
      `Draft save ho gaya (version ${v}): ${reqLine(g, n, u, w)}. Sign-off se pehle check kar lijiye.`,
  ],
  [
    new RegExp(`^Signing off: ${REQ}\\. Patient details stay on this page\\.$`, "gm"),
    (_, g: string, n: string, u: string, w: string) =>
      `Sign off ho raha hai: ${reqLine(g, n, u, w)}. Patient ki jaankari isi page par rehti hai.`,
  ],
  // Status and the next step.
  [
    new RegExp(`\\*\\*Draft version ${N}\\*\\*, not signed off yet: ${REQ}\\.`, "g"),
    (_, v: string, g: string, n: string, u: string, w: string) =>
      `**Draft version ${v}**, abhi sign off nahi hua: ${reqLine(g, n, u, w)}.`,
  ],
  [
    new RegExp(`\\*\\*Signed off\\*\\*(?: at (\\d{2}:\\d{2}))?: ${REQ}\\.`, "g"),
    (_, at: string | undefined, g: string, n: string, u: string, w: string) =>
      `**Sign off hua**${at ? ` ${at} par` : ""}: ${reqLine(g, n, u, w)}.`,
  ],
  [
    /\*\*Offers:\*\* none yet\. Northgate has not been asked\./g,
    "**Offers:** abhi koi nahi. Northgate se abhi nahi poocha gaya.",
  ],
  [
    new RegExp(`\\*\\*Offers:\\*\\* ${N} groups? offered by (.+?)\\.(?= |$)`, "gm"),
    "**Offers:** $2 ne $1 group offer kiye.",
  ],
  [
    new RegExp(
      `\\*\\*Ranked first:\\*\\* (.+?), ${UNITS} of ${G} available at the time of the offer \\(([^)]+), (\\d+) min away\\)\\.`,
      "g",
    ),
    (_, bank: string, n: string, g: string, how: string, min: string) =>
      `**Sabse upar:** ${bank}, offer ke samay ${g} ke ${n} units (${rankWords(how)}, ${min} minute door).`,
  ],
  [
    new RegExp(
      `\\*\\*Hold:\\*\\* ([A-Z]{2,4}H-[A-Z0-9]{6}) at (\\S+), (\\d+) units? of ${G}: approved by \\S+, units reserved\\.`,
      "g",
    ),
    "**Hold:** $1 ($2): $4 ke $3 units, approve ho gaya, reserve hain.",
  ],
  [
    new RegExp(
      `\\*\\*Hold:\\*\\* ([A-Z]{2,4}H-[A-Z0-9]{6}) at (\\S+), (\\d+) units? of ${G}: waiting for \\S+ staff\\.`,
      "g",
    ),
    "**Hold:** $1 ($2): $4 ke $3 units, staff ke approval ka intezaar.",
  ],
  [
    /Get draft version (\d+) signed off by a doctor\. Say "sign it off" or press Sign off\./g,
    'Draft version $1 doctor se sign off karwaiye. "sign it off" boliye ya Sign off dabaiye.',
  ],
  [
    /Ask Northgate for compatible units\. Needed by ([^\n]+?)\.$/gm,
    (_, w: string) => `Northgate se compatible units poochiye. ${fromNow(w)} tak chahiye.`,
  ],
  [
    /Tell me the request: blood group, units, needed-by time and urgency\. For example: (.+)$/gm,
    "Request bataiye: blood group, units, kab tak aur kitna urgent. Jaise: $1",
  ],
  [/Answer the open question: /g, "Pehle is sawaal ka jawab dijiye: "],
  [/\*\*Next:\*\* /g, "**Aage:** "],
  [
    /Request fulfilled\. No further action needed\./g,
    "Request poori ho gayi. Aur kuch karne ki zaroorat nahi.",
  ],
  [
    new RegExp(
      `Reserve (\\d+ units?) of ${G} at (\\S+) \\(ranked first, (\\d+) min away\\): say "([^"]+)"\\. You confirm in \\S+'s window, then \\S+ staff approve\\. Needed by ([^\\n]+?)\\.(?=$| It can)`,
      "gm",
    ),
    (_, n: string, g: string, bank: string, min: string, say: string, w: string) =>
      `${bank} par ${g} ke ${n} reserve kijiye (sabse upar, ${min} minute door): "${say}" boliye. Aap ${bank} ki window mein confirm karte hain, phir ${bank} staff approve karte hain. ${fromNow(w)} tak chahiye.`,
  ],
  [
    new RegExp(
      `Waiting for (\\S+) staff to approve hold (\\S+) \\((\\d+ units?) of ${G}\\)\\. Say "check hold status" to ask \\S+ again\\.`,
      "g",
    ),
    '$1 staff ke hold $2 approve karne ka intezaar hai ($4 ke $3). "check hold status" boliye, $1 se dobara poocha jayega.',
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
    (_, bank: string, n: string, g: string, min: string, rest: string) =>
      `${bank} sabse upar hai: ${g} ke ${n} units, ${min} minute door. ${rankWords(rest)}`,
  ],
  [
    new RegExp(
      `Reserve (.+?) together in one window\\. Staff approve each line separately\\.`,
      "g",
    ),
    "$1 ek hi window mein reserve kijiye. Staff har line alag se approve karte hain.",
  ],
  [
    /^Stock as of (\d{2}:\d{2})(?: on (\d{1,2} \w{3}))?\.$/gm,
    (_, at: string, day?: string) => `${day ? `${day}, ` : ""}${at} tak ka stock.`,
  ],
  [
    /^Stock updated by (\S+) staff at (\d{2}:\d{2})(?: on (\d{1,2} \w{3}))?\.$/gm,
    (_, bank: string, at: string, day?: string) =>
      `${bank} staff ne stock ${day ? `${day} ko ` : ""}${at} par update kiya.`,
  ],
  [
    new RegExp(
      `^\\*\\*Hold (\\S+) placed at (\\S+):\\*\\* ${UNITS} of ${G} red cells, needed by (.+?)\\. \\*\\*Waiting for \\S+ staff\\*\\* to approve it\\. Nothing leaves \\S+ stock until they do\\.$`,
      "gm",
    ),
    (_, ref: string, bank: string, n: string, g: string, w: string) =>
      `**Hold ${ref} ${bank} par lag gaya:** ${g} ke ${n} units, ${fromNow(w)} tak chahiye. **${bank} staff ke approval ka intezaar hai.** Approval tak stock se kuch nahi jaata.`,
  ],
  [
    /^The quantity or group differs from the allocation\. Review Bank replies\.$/gm,
    "Units ya group allocation se alag hai. Bank replies dekhiye.",
  ],
  [
    /^Available to hold now: (.+)\. Name one bank, and confirm each bank separately\.$/gm,
    "Abhi hold ho sakta hai: $1. Ek bank ka naam batayein, aur har bank alag confirm kijiye.",
  ],
  [
    /^\*\*(?:(\d+) held, )?(\d+) still needed\.\*\*$/gm,
    (_, held: string | undefined, need: string) =>
      `**${held ? `${held} hold par, ` : ""}${need} abhi bhi chahiye.**`,
  ],
  [
    new RegExp(`([A-Z]{2,4}H-[A-Z0-9]{6}): ${UNITS} of ${G} pending approval\\.`, "g"),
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
      `^\\*\\*(\\S+) approved hold (\\S+):\\*\\* ${UNITS} of ${G} red cells (?:is|are) reserved for this request\\.$`,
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
  // Code-written desk refusals and answers (audited by state in desk-hinglish.test.ts).
  // Facts stay as code wrote them: references, banks, groups, counts and times.
  [
    /Holds are requested only for a signed-off request\. Sign it off and ask (\S+) for compatible units first\./g,
    "Hold sirf signed-off request ke liye maanga jaata hai. Pehle sign off kijiye, phir $1 se compatible units poochiye.",
  ],
  [
    /There is no signed-off request, so there is no hold to check\./g,
    "Koi signed-off request nahi hai, isliye check karne ke liye koi hold nahi hai.",
  ],
  [
    /There is no request to sign off yet\. Draft the request first\./g,
    "Sign off ke liye abhi koi request nahi hai. Pehle request ka draft banaiye.",
  ],
  [
    /There is no signed-off request to rank offers for\./g,
    "Offers rank karne ke liye koi signed-off request nahi hai.",
  ],
  [
    /Banks are contacted only after the request is signed off, so no offer can be recorded yet\./g,
    "Banks se sirf sign-off ke baad baat hoti hai, isliye abhi koi offer record nahi ho sakta.",
  ],
  [
    /The bank's hold reply was not in the expected form, so nothing was recorded\./g,
    "Bank ka hold jawab sahi form mein nahi tha, isliye kuch record nahi hua.",
  ],
  [
    /The bank's status reply was not in the expected form, so nothing changed\./g,
    "Bank ka status jawab sahi form mein nahi tha, isliye kuch nahi badla.",
  ],
  [/\bNothing was sent to (\S+?)\./g, "$1 ko kuch nahi bheja gaya."],
  [/\bNothing has been sent to (\S+?)\./g, "$1 ko abhi tak kuch nahi bheja gaya."],
  [/\bSay when to go on\./g, "Aage badhna ho to bataiye."],
  [
    /The request changed since it was read \(version (\d+), now (\d+)\)\. Read it again and show the coordinator the current request before sign-off\./g,
    "Padhne ke baad request badal gayi (version $1, ab $2). Dobara padhiye aur sign-off se pehle coordinator ko current request dikhaiye.",
  ],
  [
    /I can't tell yet: the request isn't signed off and (\S+) hasn't been asked\./g,
    "Abhi nahi bata sakta: request sign off nahi hui aur $1 se poocha nahi gaya.",
  ],
  [
    /I can't tell yet: (\S+) hasn't been asked for stock\./g,
    "Abhi nahi bata sakta: $1 se stock nahi poocha gaya.",
  ],
  [/\bIt's needed ([^.\n]+?\))\./g, (_, w: string) => `${soon(w)} chahiye.`],
  [
    new RegExp(`Draft version (\\d+) \\(${G}, ${UNITS}\\) stays saved, not signed off\\.`, "g"),
    (_, v: string, g: string, n: string) =>
      `Draft version ${v} (${g}, ${n} ${n === "1" ? "unit" : "units"}) save hai, sign off nahi hui.`,
  ],
  [/\bUndid the last change \(([^)]+)\)\./g, "Pichhla badlav undo kiya ($1)."],
  [/This request is already signed off\./g, "Yeh request pehle se sign off hai."],
  [
    new RegExp(`Not recorded: ${G} red cells cannot be given to an? ${G} patient\\.`, "g"),
    "Record nahi hua: $1 red cells $2 patient ko nahi di ja sakti.",
  ],
  [
    new RegExp(`The signed-off request \\(${G}, ${UNITS}\\) stays as it is\\.`, "g"),
    (_, g: string, n: string) =>
      `Signed-off request (${g}, ${n} ${n === "1" ? "unit" : "units"}) waise hi rahegi.`,
  ],
  [
    /The request is signed off, so its changes can't be undone\./g,
    "Request sign off ho chuki hai, isliye uske badlav undo nahi ho sakte.",
  ],
  [/Say "cancel the request" to cancel it\./g, 'Cancel karne ke liye "cancel the request" boliye.'],
  [
    new RegExp(
      `\\*\\*(.+?) ranks first\\*\\* with ${UNITS} of ${G}, decided by code from the ranking rules:`,
      "g",
    ),
    (_, bank: string, n: string, g: string) =>
      `**${bank} sabse upar hai:** ${g} ke ${n} ${n === "1" ? "unit" : "units"}, ranking rules se code ne tay kiya:`,
  ],
  [
    new RegExp(
      `\\*\\*(.+?)'s stock covers it:\\*\\* ${UNITS} of ${G} for the ${UNITS} needed, (\\d+) min away, and it's needed ([^.\\n]+?\\))\\.`,
      "g",
    ),
    (_, bank: string, n: string, g: string, need: string, min: string, w: string) =>
      `**${bank} ka stock kaafi hai:** ${g} ke ${n} units, ${need} chahiye, ${min} minute door, aur ${soon(w)} chahiye.`,
  ],
  [
    new RegExp(
      `\\*\\*(.+?)'s stock covers only part of it:\\*\\* ${N} of the ${UNITS} needed, (\\d+) min away, and it's needed ([^.\\n]+?\\))\\.`,
      "g",
    ),
    (_, bank: string, n: string, need: string, min: string, w: string) =>
      `**${bank} ka stock sirf kuch hissa poora karta hai:** ${need} mein se ${n} units, ${min} minute door, aur ${soon(w)} chahiye.`,
  ],
  [
    /\*\*Nothing is reserved yet:\*\* say "([^"]+)"\./g,
    '**Abhi kuch reserve nahi hua:** "$1" boliye.',
  ],
  [
    /\*\*Nothing is reserved yet:\*\* contact (\S+) directly\./g,
    "**Abhi kuch reserve nahi hua:** $1 se seedha sampark kijiye.",
  ],
  [
    /\b(\S+) was already asked; nothing more will be sent\./g,
    "$1 se pehle hi poocha ja chuka hai; ab aur kuch nahi bheja jayega.",
  ],
  [/\b(\S+) was already asked\./g, "$1 se pehle hi poocha ja chuka hai."],
  [
    /Hold ([A-Z]{2,4}H-[A-Z0-9]{6}) at (.+?) is already waiting for staff approval\./g,
    "Hold $1 $2 par pehle se staff approval ke intezaar mein hai.",
  ],
  [/Say "check hold status" to ask again\./g, 'Dobara poochne ke liye "check hold status" boliye.'],
  [
    new RegExp(
      `Hold ([A-Z]{2,4}H-[A-Z0-9]{6}) at (.+?) is already approved: ${UNITS} of ${G} (?:is|are) reserved\\.`,
      "g",
    ),
    (_, ref: string, bank: string, n: string, g: string) =>
      `Hold ${ref} ${bank} par pehle hi approve ho chuka hai: ${g} ke ${n} ${n === "1" ? "unit" : "units"} reserve hain.`,
  ],
  [
    /Hold ([A-Z]{2,4}H-[A-Z0-9]{6}) is (rejected|expired)\./g,
    (_, ref: string, status: string) =>
      `Hold ${ref} ${status === "rejected" ? "reject ho gaya" : "expire ho gaya"} hai.`,
  ],
  [
    /\*\*Not reserved yet:\*\* hold ([A-Z]{2,4}H-[A-Z0-9]{6}) is waiting for (\S+) staff\./g,
    "**Abhi reserve nahi hua:** hold $1 $2 staff ke approval ke intezaar mein hai.",
  ],
  [
    /\*\*Not reserved:\*\* hold ([A-Z]{2,4}H-[A-Z0-9]{6}) was (rejected|expired)\./g,
    (_, ref: string, status: string) =>
      `**Reserve nahi hua:** hold ${ref} ${status === "rejected" ? "reject ho gaya" : "expire ho gaya"}.`,
  ],
  [
    /Hold ([A-Z]{2,4}H-[A-Z0-9]{6}) at (\S+) was still waiting for its staff when last checked, so it stays until they reject it or it expires: tell \S+ it's no longer needed\./g,
    "Hold $1 $2 par pichhli baar check karne tak staff ke intezaar mein tha, isliye reject ya expire hone tak rahega: $2 ko bataiye ki ab iski zaroorat nahi hai.",
  ],
  [
    new RegExp(
      `Hold ([A-Z]{2,4}H-[A-Z0-9]{6}) at (\\S+) was approved: \\S+ took ${UNITS} of ${G} from its stock for this request\\.`,
      "g",
    ),
    (_, ref: string, bank: string, n: string, g: string) =>
      `Hold ${ref} ${bank} par approve ho gaya tha: ${bank} ne is request ke liye apne stock se ${g} ke ${n} ${n === "1" ? "unit" : "units"} le liye.`,
  ],
  [
    new RegExp(
      `\\*\\*Hold:\\*\\* ([A-Z]{2,4}H-[A-Z0-9]{6}) at (\\S+), ${UNITS} of ${G}: rejected by \\S+ \\(([^)]*)\\)\\.`,
      "g",
    ),
    (_, ref: string, bank: string, n: string, g: string, why: string) =>
      `**Hold:** ${ref} (${bank}): ${g} ke ${n} ${n === "1" ? "unit" : "units"}, ${bank} ne reject kiya (${why}).`,
  ],
  [
    new RegExp(
      `\\*\\*Hold:\\*\\* ([A-Z]{2,4}H-[A-Z0-9]{6}) at (\\S+), ${UNITS} of ${G}: expired \\(([^)]*)\\)\\.`,
      "g",
    ),
    (_, ref: string, bank: string, n: string, g: string, why: string) =>
      `**Hold:** ${ref} (${bank}): ${g} ke ${n} ${n === "1" ? "unit" : "units"}, expire ho gaya (${why}).`,
  ],
  [/\b(\S+) rejected hold ([A-Z]{2,4}H-[A-Z0-9]{6}): /g, "$1 ne hold $2 reject kar diya: "],
  [/\bHold ([A-Z]{2,4}H-[A-Z0-9]{6}) expired: /g, "Hold $1 expire ho gaya: "],
  [
    new RegExp(
      `Cancel the signed-off request \\(${G}, ${UNITS}, needed by ([^\\n]+?\\))\\)\\?`,
      "g",
    ),
    (_, g: string, n: string, w: string) =>
      `Signed-off request cancel karein (${g}, ${n} ${n === "1" ? "unit" : "units"}, ${fromNow(w)} tak chahiye)?`,
  ],
  [
    new RegExp(`Closed the signed-off request \\(${G}, ${UNITS}\\)\\.`, "g"),
    (_, g: string, n: string) =>
      `Signed-off request band kar di (${g}, ${n} ${n === "1" ? "unit" : "units"}).`,
  ],
  [/\bTell me the new request\./g, "Nayi request bataiye."],
  [
    /The needed-by time has passed\. Start a new request with a new time\./g,
    "Needed-by samay nikal gaya hai. Naye samay ke saath nayi request shuru kijiye.",
  ],
  [
    /No offer met the request, so there is nothing to reserve\./g,
    "Koi offer request poori nahi karta, isliye reserve karne ko kuch nahi hai.",
  ],
  [
    /No offer met the request, so no bank ranks first\./g,
    "Koi offer request poori nahi karta, isliye koi bank sabse upar nahi hai.",
  ],
  [
    /No offer met the request, so nothing covers it yet\./g,
    "Koi offer request poori nahi karta, isliye abhi kuch kaafi nahi hai.",
  ],
  [/No offer met the request\./g, "Koi offer request poori nahi karta."],
  [
    /Check the exclusions on the desk, or start a new request\./g,
    "Desk par exclusions dekhiye, ya nayi request shuru kijiye.",
  ],
  [
    /It can supply only (\d+) of (\d+) units, so look for the rest elsewhere\./g,
    "Yeh $2 mein se sirf $1 units de sakta hai, baaki kahin aur dhoondhiye.",
  ],
  [/^- Stock may be out of date\.$/gm, "- Stock purana ho sakta hai."],
  [/^- Can supply (\d+) of (\d+) units\.$/gm, "- $2 mein se $1 units de sakta hai."],
  [
    /Only (\S+) staff can approve hold ([A-Z]{2,4}H-[A-Z0-9]{6}), in \S+'s own Holds panel; this chat can't\. Say "check hold status" to ask \S+ where it stands\./g,
    'Hold $2 sirf $1 staff approve kar sakte hain, $1 ke apne Holds panel mein; yeh chat nahi kar sakti. $1 se haal poochne ke liye "check hold status" boliye.',
  ],
  [
    /\bHold ([A-Z]{2,4}H-[A-Z0-9]{6}) is already approved by (\S+?)\./g,
    "Hold $1 $2 pehle hi approve kar chuka hai.",
  ],
];

export function toHinglish(text: string) {
  let out = text;
  for (const [pattern, hinglish] of REPLIES)
    out =
      typeof hinglish === "string"
        ? out.replace(pattern, hinglish)
        : out.replace(pattern, (...m) => hinglish(...(m as string[])));
  // One unit takes a singular verb in its own clause: "1 unit reserve hai", "1 unit bachega".
  return out
    .replace(/\b1 units\b/g, "1 unit")
    .replace(
      /\b1 unit\b([^.\n:;]{0,60}?)\b(hain|bachenge)\b/g,
      (_, mid: string, verb: string) => `1 unit${mid}${verb === "hain" ? "hai" : "bachega"}`,
    );
}

/** The desk's answer buttons in Hinglish. Each still applies its answer by id, in code. */
const LABELS: Record<string, string> = {
  "Within 30 min": "30 minute ke andar",
  "Within 1 hour": "1 ghante ke andar",
  "Pick a time": "Samay chuniye",
  "Type an amount": "Sankhya likhiye",
  "Type the group": "Group likhiye",
  "Change the time": "Samay badliye",
  "Make it Urgent": "Urgent kijiye",
  "Make it Emergency": "Emergency kijiye",
  "Keep Routine": "Routine hi rakhiye",
  "Keep this time": "Yahi samay rakhiye",
  "Keep as Emergency": "Emergency hi rakhiye",
  "Keep as Routine": "Routine hi rakhiye",
  "Change to Urgent": "Urgent kar dijiye",
  "Yes, new patient": "Haan, naya patient",
  "Keep this date": "Yahi date rakhiye",
};
export function hinglishLabel(label: string) {
  return LABELS[label] ?? label.replace(/^Tonight (\d{2}:\d{2})$/, "Aaj raat $1");
}

/** What to ask when a Hinglish message says nothing to act on, on either site. */
export const HINGLISH_ASK = {
  staff:
    'Stock ya holds ke baare mein kya jaanna hai? Jaise: "O− kitne hain" ya "pending holds dikhao".',
  desk: 'Kya chahiye, bataiye: blood group, units, kab tak aur kitna urgent. Jaise: "2 unit O negative chahiye aaj 9 baje tak, urgent".',
};
