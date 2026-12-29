// The money pages show messages from the server. These are the Amharic versions.
// A message that is not here is shown in English.
const EXACT: Record<string, string> = {
  'Add at least one item.': 'ቢያንስ አንድ እቃ ያስገቡ።',
  'Add each item only once.': 'እያንዳንዱን እቃ አንድ ጊዜ ብቻ ያስገቡ።',
  'Category not found.': 'ምድቡ አልተገኘም።',
  'Choose a category.': 'ምድብ ይምረጡ።',
  'Choose a shorter period.': 'አጠር ያለ ጊዜ ይምረጡ።',
  'Choose a store.': 'መጋዘን ይምረጡ።',
  'Choose who to pay.': 'የሚከፈለውን ሰው ይምረጡ።',
  'Credit for this purchase was already paid. Cancel that payment first.': 'የዚህ ግዢ ዱቤ ተከፍሏል። መጀመሪያ ያንን ክፍያ ይሰርዙ።',
  'Enable this person first.': 'መጀመሪያ ይህን ሰው ንቁ ያድርጉ።',
  'Expense not found.': 'ወጪው አልተገኘም።',
  'Keep at least one category.': 'ቢያንስ አንድ ምድብ መኖር አለበት።',
  'Managers can pay from daily cash only.': 'ሥራ አስኪያጅ መክፈል የሚችለው ከቀን ካሽ ብቻ ነው።',
  'More than this was already paid to the supplier.': 'ለአቅራቢው ከዚህ በላይ ተከፍሏል።',
  'One of the items was not found.': 'ከእቃዎቹ አንዱ አልተገኘም።',
  'Only the owner can record something for an earlier day.': 'ያለፈ ቀን መመዝገብ የሚችለው ባለቤቱ ብቻ ነው።',
  'Payment not found.': 'ክፍያው አልተገኘም።',
  'Purchase not found.': 'ግዢው አልተገኘም።',
  'Staff member not found.': 'ሠራተኛው አልተገኘም።',
  'Supplier not found.': 'አቅራቢው አልተገኘም።',
  'The amount paid is more than the total.': 'የተከፈለው ከጠቅላላው ይበልጣል።',
  'The date cannot be in the future.': 'ቀኑ ከዛሬ በኋላ መሆን አይችልም።',
  'The deduction is more than the salary.': 'ተቀናሹ ከደመወዙ ይበልጣል።',
  'The end date is before the start date.': 'የመጨረሻው ቀን ከመጀመሪያው ቀን በፊት ነው።',
  'The starting stock can be changed only in the first month.': 'የመነሻ እቃ ዋጋ መቀየር የሚቻለው በመጀመሪያው ወር ብቻ ነው።',
  'This category already exists.': 'ይህ ምድብ አስቀድሞ አለ።',
  'This expense is already cancelled.': 'ይህ ወጪ አስቀድሞ ተሰርዟል።',
  'This month has not started yet.': 'ይህ ወር ገና አልጀመረም።',
  'This old purchase cannot be cancelled.': 'ይህ የቆየ ግዢ መሰረዝ አይችልም።',
  'This payment is already cancelled.': 'ይህ ክፍያ አስቀድሞ ተሰርዟል።',
  'This person already has a login.': 'ይህ ሰው አስቀድሞ መግቢያ አለው።',
  'This person is not in the payroll of this month.': 'ይህ ሰው በዚህ ወር ደመወዝ ውስጥ የለም።',
  'This purchase is already cancelled.': 'ይህ ግዢ አስቀድሞ ተሰርዟል።',
  'This salary is not paid.': 'ይህ ደመወዝ አልተከፈለም።',
  'This supplier is no longer used.': 'ይህ አቅራቢ አሁን አገልግሎት ላይ አይደለም።',
  'Without a supplier, the purchase must be paid in full. Choose a supplier to buy on credit.': 'ያለ አቅራቢ የተገዛ እቃ ሙሉ በሙሉ መከፈል አለበት። በዱቤ ለመግዛት አቅራቢ ይምረጡ።',
  'Write a reason.': 'ምክንያት ይጻፉ።',
  'Write the category name.': 'የምድቡን ስም ይጻፉ።',
  'Write the monthly salary.': 'ወርሃዊ ደመወዙን ይጻፉ።',
  'Write the name.': 'ስም ይጻፉ።',
  'Write the supplier name.': 'የአቅራቢውን ስም ይጻፉ።',
  'Write what the expense was for.': 'ወጪው ለምን እንደሆነ ይጻፉ።',
  'You can cancel only what you recorded today. Please ask the owner.': 'መሰረዝ የሚችሉት ዛሬ የመዘገቡትን ብቻ ነው። እባክዎ ባለቤቱን ይጠይቁ።',
  'You can change only what you recorded today. Please ask the owner.': 'መቀየር የሚችሉት ዛሬ የመዘገቡትን ብቻ ነው። እባክዎ ባለቤቱን ይጠይቁ።',
};

const WITH_VALUES: [RegExp, string][] = [
  [/^(.+) is already paid for this month\.$/, 'ለ$1 የዚህ ወር ደመወዝ ተከፍሏል።'],
  [/^Set the salary of (.+) first\.$/, 'መጀመሪያ የ$1 ደመወዝ ያስገቡ።'],
  [/^The deduction of (.+) is more than the salary\.$/, 'የ$1 ተቀናሽ ከደመወዙ ይበልጣል።'],
  [/^Write the quantity of (.+)\.$/, 'የ$1 መጠን ይጻፉ።'],
  [/^Choose a unit for (.+)\.$/, 'ለ$1 መለኪያ ይምረጡ።'],
  [/^There is already a supplier named "(.+)"\.$/, '"$1" የሚባል አቅራቢ አስቀድሞ አለ።'],
  [/^Some of the (.+) was already used or moved, so this purchase cannot be cancelled\.$/, 'ከ$1 የተወሰነው ጥቅም ላይ ስለዋለ ወይም ስለተዛወረ ይህ ግዢ መሰረዝ አይችልም።'],
  [/^Daily cash and company must add up to ([\d.]+)\. Now they add up to ([\d.]+)\.$/, 'የቀን ካሽ እና የድርጅቱ ድምር $1 መሆን አለበት። አሁን ድምሩ $2 ነው።'],
  [/^You owe ([\d.]+) ETB\. A payment cannot be more than that\.$/, 'ያለብዎት ዕዳ $1 ብር ነው። ክፍያው ከዚህ መብለጥ አይችልም።'],
  [/^You still owe this supplier ([\d.]+) ETB\. Pay it first\.$/, 'ለዚህ አቅራቢ $1 ብር ዕዳ አለብዎት። መጀመሪያ ይክፈሉት።'],
];

export function serverMessageAm(message: string): string {
  if (EXACT[message]) return EXACT[message];
  const found = WITH_VALUES.find(([pattern]) => pattern.test(message));
  return found ? message.replace(found[0], found[1]) : message;
}
