export type QCode = { code: string; statement: string; question: string };

/**
 * The commonly used Q-codes (ITU Radio Regulations Appendix 14 and amateur practice). Each one is a
 * statement when sent as is and a question when followed by a question mark. This is a curated subset,
 * not every Q-code ever defined.
 */
export const Q_CODES: QCode[] = [
  { code: 'QRA', statement: 'The name (or call sign) of my station is ...', question: 'What is the name (or call sign) of your station?' },
  { code: 'QRB', statement: 'The approximate distance between our stations is ... nautical miles (or km).', question: 'What is the approximate distance between our stations?' },
  { code: 'QRG', statement: 'Your exact frequency (or that of ... ) is ... kHz (or MHz).', question: 'Will you tell me my exact frequency (or that of ...)?' },
  { code: 'QRH', statement: 'Your frequency varies.', question: 'Does my frequency vary?' },
  { code: 'QRI', statement: 'The tone of your transmission is (1. Good; 2. Variable; 3. Bad).', question: 'How is the tone of my transmission?' },
  { code: 'QRJ', statement: 'I want to make ... voice contacts.', question: 'How many voice contacts do you want to make?' },
  { code: 'QRK', statement: 'The readability of your signals (or those of ...) is ... (1 to 5).', question: 'What is the readability of my signals (or those of ...)?' },
  { code: 'QRL', statement: 'I am busy (in contact with ... ). Please do not interfere.', question: 'Are you busy?' },
  { code: 'QRM', statement: 'I have (human-made) interference.', question: 'Do you have (human-made) interference?' },
  { code: 'QRN', statement: 'I am troubled by (natural) static.', question: 'Are you troubled by (natural) static?' },
  { code: 'QRO', statement: 'Increase power.', question: 'Shall I increase power?' },
  { code: 'QRP', statement: 'Decrease power.', question: 'Shall I decrease power?' },
  { code: 'QRQ', statement: 'Send faster (... wpm).', question: 'Shall I send faster?' },
  { code: 'QRS', statement: 'Send more slowly (... wpm).', question: 'Shall I send more slowly?' },
  { code: 'QRT', statement: 'Stop sending.', question: 'Shall I stop sending?' },
  { code: 'QRU', statement: 'I have nothing for you.', question: 'Have you anything for me?' },
  { code: 'QRV', statement: 'I am ready.', question: 'Are you ready?' },
  { code: 'QRX', statement: 'I will call you again at ... hours (on ... kHz).', question: 'When will you call me again?' },
  { code: 'QRZ', statement: 'You are being called by ...', question: 'Who is calling me?' },
  { code: 'QSA', statement: 'The strength of your signals (or those of ...) is ... (1 to 5).', question: 'What is the strength of my signals (or those of ...)?' },
  { code: 'QSB', statement: 'Your signals are fading.', question: 'Are my signals fading?' },
  { code: 'QSD', statement: 'Your keying is defective.', question: 'Is my keying defective?' },
  { code: 'QSK', statement: 'I can hear you between my signals; break in on my transmission.', question: 'Can you hear me between your signals?' },
  { code: 'QSL', statement: 'I acknowledge receipt.', question: 'Can you acknowledge receipt?' },
  { code: 'QSM', statement: 'I am repeating the last message I sent you.', question: 'Shall I repeat the last message I sent you?' },
  { code: 'QSO', statement: 'I can communicate with ... directly (or through ...).', question: 'Can you communicate with ... directly (or through ...)?' },
  { code: 'QSP', statement: 'I will relay to ... free of charge.', question: 'Will you relay to ...?' },
  { code: 'QSX', statement: 'I am listening to ... on ... kHz.', question: 'Will you listen to ... on ... kHz?' },
  { code: 'QSY', statement: 'I am changing to another frequency.', question: 'Shall I change to another frequency?' },
  { code: 'QSZ', statement: 'I will send each word or group twice.', question: 'Shall I send each word or group more than once?' },
  { code: 'QTC', statement: 'I have ... messages for you.', question: 'How many messages have you to send?' },
  { code: 'QTH', statement: 'My position is ... latitude, ... longitude (or other indication).', question: 'What is your position?' },
  { code: 'QTR', statement: 'The exact time is ... hours.', question: 'What is the exact time?' },
];

/** Codes whose code or meaning contains the query (case-insensitive). Empty query returns all. */
export function searchQCodes(query: string): QCode[] {
  const q = query.trim().toLowerCase();
  if (!q) return Q_CODES;
  return Q_CODES.filter(c => c.code.toLowerCase().includes(q) || c.statement.toLowerCase().includes(q) || c.question.toLowerCase().includes(q));
}
