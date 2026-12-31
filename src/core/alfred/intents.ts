import { extractWhen, When } from './dateTime';
import { countTokens, normalize, Parsed } from './text';
import { DEFAULT_CATEGORIES, Priority } from './types';

/**
 * Alfred's intent definitions: which phrases mean which command. Pure and table-driven; nothing here touches the phone, the
 * screen or storage. The executor (engine.ts) decides what each intent does.
 *
 * Patterns read `Parsed.text` (lower-case, punctuation removed, near-misses of command words corrected). Wherever a command carries
 * the user's own words (a task title, a note) the slot is taken from `Parsed.tokens`, so those words are never "corrected".
 */

export type NavTab = 'Dashboard' | 'Hardware' | 'Sensors' | 'Tests' | 'Tools' | 'Settings';
export type NavTarget =
  | { type: 'tab'; tab: NavTab; kind?: 'hardware' | 'test' | 'tool' | 'settings' | 'dashboard'; id?: string; label: string }
  | { type: 'alfred'; section: 'routine' | 'notes' | 'reminders' | 'settings' | 'chat' | 'voice'; label: string };

export type Intent = { id: string; args: Record<string, unknown> };

const intent = (id: string, args: Record<string, unknown> = {}): Intent => ({ id, args });

type Slot = { tokens: string[]; snapped: string[] };

/** The user's own words for the part of the sentence a regex captured as `pre` + `body` (tokens counted, so spacing never matters). */
function slotOf(p: Parsed, m: RegExpExecArray, preGroup = 'pre', bodyGroup = 'body'): Slot {
  const g = m.groups ?? {};
  const start = countTokens(g[preGroup]);
  const n = countTokens(g[bodyGroup]);
  return { tokens: p.display.slice(start, start + n), snapped: p.snapped.slice(start, start + n) };
}

const TASK_WORDS = '(?:tasks?|todo|todo list|task list|schedule|routine|agenda)';

// ---- navigation targets -----------------------------------------------------------------------------------
type NavDef = { words: string[]; target: NavTarget };

const NAV_DEFS: NavDef[] = [
  { words: ['voice screen', 'voice mode', 'voice assistant'], target: { type: 'alfred', section: 'voice', label: 'the voice screen' } },
  { words: ['alfred settings', 'assistant settings'], target: { type: 'alfred', section: 'settings', label: 'Alfred settings' } },
  { words: ['daily routine', 'routine', 'my tasks', 'tasks', 'task list', 'todo', 'todo list', 'schedule', 'agenda'], target: { type: 'alfred', section: 'routine', label: 'Daily Routine' } },
  { words: ['notes', 'my notes'], target: { type: 'alfred', section: 'notes', label: 'Notes' } },
  { words: ['reminders', 'my reminders'], target: { type: 'alfred', section: 'reminders', label: 'Reminders' } },
  { words: ['dashboard', 'home screen', 'home'], target: { type: 'tab', tab: 'Dashboard', label: 'Dashboard' } },
  { words: ['full diagnosis', 'diagnosis', 'diagnostic', 'diagnostics', 'run diagnosis'], target: { type: 'tab', tab: 'Dashboard', kind: 'dashboard', id: 'diagnosis', label: 'Full diagnosis' } },
  { words: ['health history', 'health'], target: { type: 'tab', tab: 'Dashboard', kind: 'dashboard', id: 'health', label: 'Health history' } },
  { words: ['hardware'], target: { type: 'tab', tab: 'Hardware', label: 'Hardware' } },
  { words: ['battery screen', 'battery tab', 'battery'], target: { type: 'tab', tab: 'Hardware', kind: 'hardware', id: 'battery', label: 'Battery' } },
  { words: ['cpu', 'processor'], target: { type: 'tab', tab: 'Hardware', kind: 'hardware', id: 'cpu', label: 'CPU' } },
  { words: ['memory', 'ram'], target: { type: 'tab', tab: 'Hardware', kind: 'hardware', id: 'memory', label: 'Memory' } },
  { words: ['display', 'screen info'], target: { type: 'tab', tab: 'Hardware', kind: 'hardware', id: 'display', label: 'Display' } },
  { words: ['camera info', 'cameras'], target: { type: 'tab', tab: 'Hardware', kind: 'hardware', id: 'camera', label: 'Camera' } },
  { words: ['charging analyzer', 'charging analyser', 'charging'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'charging', label: 'Charging analyzer' } },
  { words: ['storage analyzer', 'storage analyser', 'storage'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'storage', label: 'Storage analyzer' } },
  { words: ['network analyzer', 'network analyser'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'network', label: 'Network analyzer' } },
  { words: ['network', 'wifi', 'wi fi'], target: { type: 'tab', tab: 'Hardware', kind: 'hardware', id: 'network', label: 'Network' } },
  { words: ['gps analyzer', 'gps analyser', 'gps', 'gnss'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'gps', label: 'GPS and GNSS analyzer' } },
  { words: ['bluetooth analyzer', 'bluetooth analyser', 'bluetooth'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'bluetooth', label: 'Bluetooth analyzer' } },
  { words: ['nfc analyzer', 'nfc analyser', 'nfc'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'nfc', label: 'NFC analyzer' } },
  { words: ['usb analyzer', 'usb analyser', 'usb', 'otg'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'usb', label: 'USB & OTG analyzer' } },
  { words: ['sensors', 'sensor'], target: { type: 'tab', tab: 'Sensors', label: 'Sensors' } },
  { words: ['tools', 'tool'], target: { type: 'tab', tab: 'Tools', label: 'Tools' } },
  { words: ['tests', 'hardware tests'], target: { type: 'tab', tab: 'Tests', label: 'Tests' } },
  { words: ['privacy policy', 'privacy'], target: { type: 'tab', tab: 'Settings', kind: 'settings', id: 'privacy', label: 'Privacy' } },
  { words: ['settings', 'preferences'], target: { type: 'tab', tab: 'Settings', label: 'Settings' } },
  { words: ['compass'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'compass', label: 'Compass' } },
  { words: ['leveler', 'level tool'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'leveler', label: 'Leveler' } },
  { words: ['morse', 'morse code'], target: { type: 'tab', tab: 'Tools', kind: 'tool', id: 'morse', label: 'Morse code' } },
];

/** The longest matching name wins, so "storage analyzer" is not read as "storage" plus something else. */
export function findNavTarget(text: string): NavTarget | null {
  let best: { len: number; target: NavTarget } | null = null;
  const padded = ` ${text} `;
  for (const d of NAV_DEFS) {
    for (const w of d.words) {
      if (padded.includes(` ${w} `) && (!best || w.length > best.len)) best = { len: w.length, target: d.target };
    }
  }
  return best?.target ?? null;
}

// ---- task drafts ------------------------------------------------------------------------------------------
export type TaskDraft = {
  title: string;
  date: string | null;
  time: string | null;
  priority: Priority | null;
  category: string | null;
  needsMeridiem: When['needsMeridiem'];
  assumptions: string[];
  /** Whether the user said any date or time words at all. */
  hadWhen: boolean;
};

const EDGE_WORDS = new Set(['to', 'for', 'at', 'on', 'by', 'in', 'the', 'my', 'and', 'then', 'that', 'about', 'of', 'as', 'with', 'a', 'an', 'is', 'it']);

function trimEdges(words: string[]): string[] {
  let a = 0;
  let b = words.length;
  while (a < b && EDGE_WORDS.has(words[a]) && words[a] !== 'a' && words[a] !== 'an') a++;
  while (b > a && EDGE_WORDS.has(words[b - 1])) b--;
  return words.slice(a, b);
}

/** Splits "<title> [priority] [category] [date and time]" using the user's own words for the title. */
export function parseTaskDraft(slot: Slot, nowMs: number, categories: string[] = DEFAULT_CATEGORIES): TaskDraft {
  const snapped = slot.snapped;
  const drop = snapped.map(() => false);
  let priority: Priority | null = null;
  let category: string | null = null;

  for (let i = 0; i < snapped.length; i++) {
    const w = snapped[i];
    if ((w === 'high' || w === 'medium' || w === 'low' || w === 'normal') && snapped[i + 1] === 'priority') {
      priority = w === 'normal' ? 'medium' : w;
      drop[i] = drop[i + 1] = true;
      if (snapped[i - 1] === 'with' || snapped[i - 1] === 'as') drop[i - 1] = true;
    } else if (w === 'priority' && (snapped[i + 1] === 'high' || snapped[i + 1] === 'medium' || snapped[i + 1] === 'low') && !drop[i]) {
      priority = snapped[i + 1] as Priority;
      drop[i] = drop[i + 1] = true;
    } else if (w === 'urgent' || w === 'urgently') {
      priority = 'high';
      drop[i] = true;
    } else if (w === 'important' && priority == null) {
      priority = 'high'; // said, but kept in the title: "important meeting"
    }
  }

  const catWords = (c: string) => normalize(c).split(' ');
  const aliasOf: Record<string, string> = { health: 'Health and fitness', fitness: 'Health and fitness', exercise: 'Health and fitness', money: 'Finance' };
  for (let i = 0; i < snapped.length && !category; i++) {
    for (const c of categories) {
      const cw = catWords(c);
      const at = (k: number) => cw.every((x, j) => snapped[k + j] === x);
      if (at(i) && (snapped[i + cw.length] === 'category' || ((snapped[i + cw.length] === 'task' || snapped[i + cw.length] === 'tasks') && !drop[i]) || snapped[i - 1] === 'category')) {
        category = c;
        for (let j = 0; j < cw.length; j++) drop[i + j] = true;
        if (snapped[i + cw.length] === 'category') drop[i + cw.length] = true;
        if (snapped[i - 1] === 'category') drop[i - 1] = true;
        break;
      }
    }
    if (!category && snapped[i] in aliasOf && (snapped[i + 1] === 'category' || snapped[i - 1] === 'category')) {
      category = aliasOf[snapped[i]];
      drop[i] = true;
      if (snapped[i + 1] === 'category') drop[i + 1] = true;
      if (snapped[i - 1] === 'category') drop[i - 1] = true;
    }
  }
  // dangling words left by "in the work category"
  for (let i = 0; i < snapped.length; i++) {
    if (drop[i] && category && i > 0 && !drop[i - 1] && (snapped[i - 1] === 'in' || snapped[i - 1] === 'under' || snapped[i - 1] === 'the' || snapped[i - 1] === 'as')) {
      drop[i - 1] = true;
      if (i > 1 && !drop[i - 2] && snapped[i - 2] === 'in' && snapped[i - 1] === 'the') drop[i - 2] = true;
    }
  }

  const remainingIdx = snapped.map((_, i) => i).filter(i => !drop[i]);
  const when = extractWhen(remainingIdx.map(i => snapped[i]), nowMs);
  const words = remainingIdx.filter((_, k) => !when.consumed[k]).map(i => slot.tokens[i]);
  const title = trimEdges(words).join(' ');
  return {
    title,
    date: when.date,
    time: when.time,
    priority,
    category,
    needsMeridiem: when.needsMeridiem,
    assumptions: when.assumptions,
    hadWhen: when.found,
  };
}

// ---- the intent table -------------------------------------------------------------------------------------
const NOTE_RE = /\bnotes?\b/;
const REMINDER_RE = /\breminders?\b/;

const torchMode = (p: Parsed): Intent | null => {
  const t = p.text;
  if (!/\b(?:flashlight|torch)\b/.test(t)) return null;
  if (/^(?:is|are|check|whats|what|how|tell|status)\b/.test(t) || /\b(?:status|state)\b/.test(t)) return intent('torch', { mode: 'status' });
  if (/\b(?:off|disable|kill|stop)\b/.test(t)) return intent('torch', { mode: 'off' });
  if (/\b(?:toggle|flip)\b/.test(t)) return intent('torch', { mode: 'toggle' });
  if (/\b(?:on|enable|activate|start|light up)\b/.test(t)) return intent('torch', { mode: 'on' });
  return intent('torch', { mode: 'ask' });
};

const batteryKind = (p: Parsed): Intent | null => {
  const t = p.text;
  const mentionsBattery = /\bbattery\b/.test(t);
  if (mentionsBattery && /\b(?:temperature|temp|hot|warm|heat|heating|cool)\b/.test(t)) return intent('battery', { kind: 'temperature' });
  if (/\b(?:is|am)\b.*\b(?:charging|plugged)\b/.test(t) || (mentionsBattery && /\bcharging\b/.test(t)) || /^charging(?: status)?$/.test(t)) return intent('battery', { kind: 'charging' });
  if (mentionsBattery) return intent('battery', { kind: 'level' });
  return null;
};

/** "turn on bluetooth": Android does not let apps switch radios, so Alfred opens the right settings screen instead. */
const radioSwitch = (p: Parsed): Intent | null => {
  const t = p.text;
  if (!/^(?:please\s+)?(?:turn|switch|enable|disable|toggle|set)\b/.test(t)) return null;
  const m = /\b(bluetooth|wifi|wi fi|gps|location|nfc)\b/.exec(t);
  if (!m) return null;
  const what = m[1] === 'wi fi' ? 'wifi' : m[1] === 'gps' ? 'location' : m[1];
  return intent('settings.open', { what, on: /\b(?:on|enable)\b/.test(t) ? true : /\b(?:off|disable)\b/.test(t) ? false : null });
};

const deviceKind = (p: Parsed): Intent | null => {
  const t = p.text;
  if (/\b(?:what|which)\b.*\b(?:phone|device|model|mobile)\b/.test(t) || /\b(?:phone|device) model\b/.test(t) || /^about (?:my )?(?:phone|device)$/.test(t)) return intent('device', { kind: 'model' });
  if (/\b(?:ram|memory)\b/.test(t) && /\b(?:how much|what|available|free|total|have|left)\b/.test(t)) return intent('device', { kind: 'ram' });
  if (/\b(?:storage|space|disk)\b/.test(t) && /\b(?:how much|what|available|free|left|total|have)\b/.test(t)) return intent('device', { kind: 'storage' });
  if (/\bbluetooth\b/.test(t) && /\b(?:is|enabled|on|off|status|working|turned)\b/.test(t)) return intent('device', { kind: 'bluetooth' });
  if (/\bnfc\b/.test(t) && /\b(?:is|supported|support|have|enabled|on|off|status|work|works|does)\b/.test(t)) return intent('device', { kind: 'nfc' });
  if (/\b(?:gps|location)\b/.test(t) && /\b(?:is|enabled|on|off|status|working|turned)\b/.test(t)) return intent('device', { kind: 'gps' });
  return null;
};

const systemKind = (p: Parsed): Intent | null => {
  const t = p.text;
  const ask = /\b(?:how many|how much|what|which|is|are|am|do i|does|tell me|status|check|usage|temperature|connected|working|plugged)\b/.test(t);
  if (/^(?:run|start|do|begin)?\s*(?:a\s+|the\s+|my\s+)?(?:full\s+)?(?:diagnosis|diagnostics?|health check)$|^diagnose (?:my )?(?:phone|device)$/.test(t)) return intent('diag.full');
  if (!ask) return null;
  if (/\b(?:cpu|processor)\b/.test(t)) return intent('system', { kind: 'cpu' });
  if (/\bsensors?\b/.test(t)) return intent('system', { kind: 'sensors' });
  if (/\b(?:network|wifi|wi fi|internet|online|mobile data)\b/.test(t)) return intent('system', { kind: 'network' });
  if (/\b(?:usb|otg)\b/.test(t)) return intent('system', { kind: 'usb' });
  return null;
};

const listIntent = (p: Parsed, now: number): Intent | null => {
  const t = p.text;
  const isTaskTalk = new RegExp(`\\b${TASK_WORDS}\\b`).test(t) || /\bwhat\b.*\b(?:need|have|got|to do|should)\b.*\bdo\b/.test(t) || /\bwhats on\b/.test(t) || /\bthings to do\b/.test(t);
  if (!isTaskTalk) return null;
  const verbs = /^(?:show|list|view|see|display|read|tell|give|whats|what|how many|how much|which|do i have|is there|any)\b/;
  if (!verbs.test(t) && !/\bnext task\b/.test(t) && !/\bhow many\b/.test(t)) return null;
  if (/\b(?:add|create|make|new|delete|remove|complete|finish|mark|move|reschedule|rename|change)\b/.test(t)) return null;
  const when = extractWhen(p.snapped, now);
  let status: 'all' | 'pending' | 'completed' | 'overdue' = 'all';
  if (/\b(?:pending|incomplete|unfinished|open|remaining|left|outstanding)\b/.test(t)) status = 'pending';
  if (/\b(?:completed|complete|done|finished)\b/.test(t)) status = 'completed';
  if (/\b(?:overdue|late|missed)\b/.test(t)) status = 'overdue';
  const mode = /\bhow many\b/.test(t) ? 'count' : /\bnext\b/.test(t) ? 'next' : 'list';
  let scope: 'today' | 'tomorrow' | 'date' | 'any' = 'any';
  const today = /\btoday\b|\btonight\b/.test(t);
  if (today) scope = 'today';
  else if (/\btomorrow\b/.test(t) && !/\bday after tomorrow\b/.test(t)) scope = 'tomorrow';
  else if (when.date) scope = 'date';
  // "what do I need to do" with no day means today
  if (scope === 'any' && /\bwhat\b.*\bdo\b/.test(t) && status === 'all') scope = 'today';
  return intent('task.list', { mode, status, scope, date: scope === 'date' ? when.date : null });
};

type Matcher = (p: Parsed, now: number) => Intent | null;

const STRONG_NAV = /^(?:open|go to|goto|take me to|take me|navigate to|launch|switch to|visit|bring up)\s+(?:me\s+)?(?:the\s+|my\s+|to\s+)?(?<body>.+)$/;
const WEAK_NAV = /^(?:show me|show|display|see)\s+(?:me\s+)?(?:the\s+|my\s+)?(?<body>.+)$/;

/** "open <screen>". With `reportUnknown`, a name that is not a screen still answers (so Alfred can say it could not find it). */
function navIntent(p: Parsed, verb: RegExp, reportUnknown: boolean): Intent | null {
  const m = verb.exec(p.text);
  if (!m) return null;
  const target = findNavTarget(m.groups?.body ?? '');
  if (target) return reportUnknown ? null : intent('nav', { target });
  return reportUnknown ? intent('nav', { target: null, phrase: m.groups?.body ?? '' }) : null;
}

/**
 * Ordered: the first matcher that recognises the sentence wins. More specific commands come first, and commands that carry free
 * text (a task or note) come before the broad information questions.
 */
const MATCHERS: Matcher[] = [
  // --- housekeeping
  p => (/^(?:stop talking|stop speaking|be quiet|quiet|shut up|silence|hush|stop reading)$/.test(p.text) ? intent('stopSpeaking') : null),
  // --- voice controls
  p => (/^(?:mute|mute alfred|mute yourself|mute voice|be silent|stay quiet|stop replying out loud|stop speaking answers)$/.test(p.text) ? intent('voice.mute') : null),
  p => (/^(?:unmute|unmute alfred|unmute yourself|unmute voice|speak again|talk to me|turn voice back on|turn voice on)$/.test(p.text) ? intent('voice.unmute') : null),
  p => (/^(?:repeat|say) (?:that|it|that again|it again|again|the last answer|the last response|the last reply)$|^(?:repeat|what did you say|come again|pardon|say again)$/.test(p.text) ? intent('voice.repeat') : null),
  p => {
    if (/^(?:speak|talk|read)\s+(?:a bit |a little )?(?:faster|quicker)$|^speed up$/.test(p.text)) return intent('voice.rate', { dir: 1 });
    if (/^(?:speak|talk|read)\s+(?:a bit |a little )?(?:slower|more slowly)$|^slow down$/.test(p.text)) return intent('voice.rate', { dir: -1 });
    return null;
  },
  // --- aliases, favourites, history (all local)
  p => {
    const m = /^when i say (?<a>.+?) (?:then )?(?:do|run|say|mean|means)\s+(?<b>.+)$/.exec(p.text) ?? /^(?:create|add|make|set)\s+(?:a\s+)?(?:shortcut|alias|custom command)\s+(?<a>.+?)\s+(?:for|to|as)\s+(?<b>.+)$/.exec(p.text);
    return m ? intent('alias.add', { phrase: m.groups?.a ?? '', target: m.groups?.b ?? '' }) : null;
  },
  p => (/^(?:show|list|what are|read)\s+(?:me\s+)?(?:my\s+)?(?:aliases|shortcuts|custom commands)$/.test(p.text) ? intent('alias.list') : null),
  p => {
    const m = /^(?:delete|remove|forget)\s+(?:the\s+)?(?:alias|shortcut|custom command)\s+(?<a>.+)$/.exec(p.text);
    return m ? intent('alias.remove', { phrase: m.groups?.a ?? '' }) : null;
  },
  p => (/^(?:favou?rite|save|add|mark)\s+(?:that|this|it|the last command)(?:\s+(?:to|as)\s+(?:my\s+)?(?:a\s+)?favou?rites?(?:\s+command)?)?$|^add (?:that|this|it) to (?:my )?favou?rites?$/.test(p.text) ? intent('fav.add') : null),
  p => (/^(?:show|list|what are|read)\s+(?:me\s+)?(?:my\s+)?favou?rites?(?:\s+commands?)?$/.test(p.text) ? intent('fav.list') : null),
  p => {
    const m = /^(?:run|do|use|play)\s+(?:my\s+)?favou?rite\s+(?:number\s+)?(?<n>\d{1,2})$/.exec(p.text);
    return m ? intent('fav.run', { n: Number(m.groups?.n) }) : null;
  },
  p => {
    const m = /^(?:remove|delete|forget)\s+(?:my\s+)?favou?rite\s+(?:number\s+)?(?<n>\d{1,2})$/.exec(p.text);
    return m ? intent('fav.remove', { n: Number(m.groups?.n) }) : null;
  },
  p => (/^(?:show|list|what (?:are|were)|read)\s+(?:me\s+)?(?:my\s+)?(?:recent\s+|last\s+)?(?:commands?|command history)$|^what did i (?:say|ask)(?: recently)?$/.test(p.text) ? intent('history.list') : null),
  p => (/^(?:clear|delete|erase|reset)\s+(?:the\s+|my\s+|our\s+|this\s+)?(?:chat|conversation|history|messages|chat history)$/.test(p.text) || /^clear conversation history$/.test(p.text) ? intent('clearChat') : null),

  p => (/^(?:cancel|never mind|nevermind|forget it|forget that|stop that|skip|skip it)$/.test(p.text) ? intent('cancel') : null),
  p => (/^(?:ok|okay|alright|fine|cool|got it|nice|great|good|perfect|sure|understood)$/.test(p.text) ? intent('ack') : null),

  // --- tasks: add
  p => (/^(?:add|create|make|new|start)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:task|todo)$/.test(p.text) || /^new task$/.test(p.text) ? intent('task.addPrompt') : null),
  p => {
    const m = /^(?<pre>remind me (?:to|about|that))\s+(?<body>.+)$/.exec(p.text);
    return m ? intent('task.add', { slot: slotOf(p, m), source: 'remind' }) : null;
  },
  p => {
    const m = /^(?<pre>(?:add|create|make|put)\s+(?:a\s+|an\s+)?(?:new\s+)?(?:task|todo)(?:\s+(?:to|for|called|named|saying|that|about))?)\s+(?<body>.+)$/.exec(p.text);
    return m ? intent('task.add', { slot: slotOf(p, m), source: 'add' }) : null;
  },
  p => {
    const m = new RegExp(`^(?<pre>(?:add|put|save)) (?<body>.+?) (?<post>(?:to|on|in|into) (?:my |the )?${TASK_WORDS})$`).exec(p.text);
    return m ? intent('task.add', { slot: slotOf(p, m), source: 'add' }) : null;
  },

  // "add a meeting tomorrow at 10 am", "schedule dentist on friday at 3 pm": only when a date or time was said
  (p, now) => {
    const m = /^(?<pre>(?:add|schedule|book|set up|plan)(?:\s+(?:a|an))?)\s+(?<body>.+)$/.exec(p.text);
    if (!m || NOTE_RE.test(p.text) || REMINDER_RE.test(p.text) || new RegExp(`\\b${TASK_WORDS}\\b`).test(m.groups?.body ?? '')) return null;
    if (!extractWhen(p.snapped, now).found) return null;
    return intent('task.add', { slot: slotOf(p, m), source: 'add' });
  },

  // --- notes
  p => (/^(?:create|make|take|add|start|write|new)\s+(?:a\s+|an\s+)?(?:new\s+)?note$/.test(p.text) || /^new note$/.test(p.text) ? intent('note.addPrompt') : null),
  p => {
    const m = /^(?<pre>(?:make|take|add|write|create|save|new)\s+(?:a\s+|an\s+)?(?:new\s+)?note\s*(?:saying|that|to|about|called|named|titled)?)\s+(?<body>.+)$/.exec(p.text);
    if (m && !/^(?:to|for)\s+(?:my\s+)?(?:tasks?|todo)/.test(m.groups?.body ?? '')) return intent('note.add', { slot: slotOf(p, m) });
    const m2 = /^(?<pre>note(?:\s+down)?(?:\s+that)?)\s+(?<body>.+)$/.exec(p.text);
    return m2 && !/^(?:s|list|book)\b/.test(m2.groups?.body ?? '') ? intent('note.add', { slot: slotOf(p, m2) }) : null;
  },
  p => {
    const m = /^(?<pre>(?:save|keep|store)\s+(?:this|that|it)\s+as\s+(?:my\s+|a\s+|the\s+)?)(?<body>.+)$/.exec(p.text);
    return m ? intent('note.saveAs', { slot: slotOf(p, m) }) : null;
  },
  p => {
    const m = /^(?<pre>add)\s+(?<body>.+?)\s+(?<post>to\s+(?:my\s+|the\s+)?(?<target>.+?)\s+note)$/.exec(p.text);
    if (!m) return null;
    const target = m.groups?.target ?? '';
    const tgtSlot = { tokens: target.split(' ').filter(Boolean), snapped: target.split(' ').filter(Boolean) };
    return intent('note.append', { slot: slotOf(p, m), target: tgtSlot.snapped.join(' ') });
  },
  p => {
    const m = /^(?:search|find|look up|look for|lookup)\s+(?:for\s+)?(?<body>.+?)\s+(?:in|within|through|among)\s+(?:my\s+)?notes?$/.exec(p.text) ?? /^(?:search|find|look up|look for)\s+(?:my\s+)?notes?\s*(?:for|about|with|containing|on)?\s+(?<body>.+)$/.exec(p.text);
    return m ? intent('note.search', { query: m.groups?.body ?? '' }) : null;
  },
  p => {
    const m =
      /^(?:read|open|show|display|tell me)\s+(?:me\s+)?(?:my\s+|the\s+)?(?<body>.+?)\s+note$/.exec(p.text) ??
      /^(?:read|open|show|display)\s+(?:me\s+)?(?:my\s+|the\s+)?note\s+(?<body>.+)$/.exec(p.text);
    return m?.groups?.body ? intent('note.read', { phrase: m.groups.body }) : null;
  },
  p => (/^(?:show|list|view|see|display|read)\s+(?:me\s+)?(?:all\s+)?(?:my\s+|the\s+)?(?:(?<fav>favourite|favorite|starred)\s+)?notes$/.test(p.text) ? intent('note.list', { favourites: /favou?rite|starred/.test(p.text) }) : null),
  p => {
    const m = /^(?:favourite|favorite|star|unfavourite|unfavorite|unstar)\s+(?:my\s+|the\s+)?(?<body>.+?)(?:\s+note)?$/.exec(p.text);
    return m && NOTE_RE.test(p.text) ? intent('note.favourite', { phrase: m.groups?.body ?? '', on: !/^un/.test(p.text) }) : null;
  },
  p => {
    const m = /^(?:rename|retitle)\s+(?:my\s+|the\s+)?(?<body>.+?)\s+note\s+to\s+(?<pre2>.+)$/.exec(p.text);
    if (!m) return null;
    const n = countTokens(m.groups?.pre2);
    return intent('note.rename', { phrase: m.groups?.body ?? '', title: p.display.slice(p.display.length - n).join(' ') });
  },
  p => {
    const m = /^(?:delete|remove|erase|trash|discard)\s+(?:my\s+|the\s+|all\s+)?(?<body>.+?)\s+notes?$/.exec(p.text) ?? /^(?:delete|remove|erase)\s+(?:my\s+|the\s+)?notes?\s+(?<body>.+)$/.exec(p.text);
    return m && NOTE_RE.test(p.text) && !new RegExp(`\\b${TASK_WORDS}\\b`).test(p.text) ? intent('note.delete', { phrase: m.groups?.body ?? '', all: /\ball\b/.test(p.text) && /^(?:delete|remove|erase)\s+all\s+(?:my\s+)?notes?$/.test(p.text) }) : null;
  },

  // --- reminders
  p => {
    const m = /^(?<pre>(?:set|create|add|make|schedule|new)\s+(?:a\s+|an\s+)?(?:new\s+)?reminder(?:\s+(?:to|for|about|called|that))?)\s*(?<body>.*)$/.exec(p.text);
    return m ? intent('reminder.add', { slot: slotOf(p, m) }) : null;
  },
  p => (REMINDER_RE.test(p.text) && /^(?:show|list|view|see|display|what|whats|do i have|any|which|upcoming)\b/.test(p.text) && !/\b(?:set|add|create|cancel|delete|remove)\b/.test(p.text) ? intent('reminder.list') : null),
  p => {
    const m = /^(?:cancel|delete|remove|clear)\s+(?:my\s+|the\s+|all\s+)?(?:(?<body>.+?)\s+)?reminders?$/.exec(p.text);
    return m ? intent('reminder.cancel', { phrase: m.groups?.body ?? '', all: /\ball\b/.test(p.text) }) : null;
  },

  // --- tasks: list / complete / edit / delete
  (p, now) => listIntent(p, now),
  p => {
    if (/^(?:mark|set)\s+all\b.*\b(?:completed|complete|done|finished)$/.test(p.text) || /^(?:complete|finish)\s+all\b/.test(p.text)) return intent('task.complete', { phrase: '', all: true });
    const m = /^(?:mark|set|tick|check)\s+(?:off\s+)?(?:my\s+|the\s+)?(?<body>.+?)\s+(?:task\s+)?(?:as\s+)?(?:completed|complete|done|finished)$/.exec(p.text) ?? /^(?:complete|finish|finished|tick off|check off|i finished|i completed|i have finished|i have completed|ive finished|ive completed|i did|ive done|i have done|done with|i am done with|im done with)\s+(?:my\s+|the\s+)?(?<body>.+)$/.exec(p.text);
    return m && !NOTE_RE.test(p.text) ? intent('task.complete', { phrase: m.groups?.body ?? '', all: false }) : null;
  },
  p => {
    const patterns: RegExp[] = [
      /^(?<verb>rename|retitle)\s+(?:my\s+|the\s+)?(?<t>.+?)\s+(?:task\s+)?to\s+(?<new>.+)$/,
      /^(?<verb>move|reschedule|postpone|push|shift|delay)\s+(?:my\s+|the\s+)?(?<t>.+?)\s+(?:task\s+)?(?:to|for|until|till|by)\s+(?<new>.+)$/,
      /^(?:change|set|update|edit)\s+(?:the\s+)?(?<what>priority|category|title|time|date|name)\s+of\s+(?:my\s+|the\s+)?(?<t>.+?)\s+(?:task\s+)?to\s+(?<new>.+)$/,
      /^(?:change|set|update|edit)\s+(?:my\s+|the\s+)?(?<t>.+?)\s+(?:task\s+)?(?<what>priority|category|title|time|date|name)\s+to\s+(?<new>.+)$/,
      /^(?:change|set|update|make)\s+(?:my\s+|the\s+)?(?<t>.+?)\s+task\s+to\s+(?<new>.+)$/,
      /^make\s+(?:my\s+|the\s+)?(?<t>.+?)\s+(?:task\s+)?(?<new>(?:high|medium|low) priority)$/,
    ];
    for (const re of patterns) {
      const m = re.exec(p.text);
      if (!m || REMINDER_RE.test(p.text) || NOTE_RE.test(p.text)) continue;
      const g = m.groups ?? {};
      const n = countTokens(g.new);
      return intent('task.edit', {
        verb: g.verb ?? null,
        what: g.what ?? null,
        phrase: g.t ?? '',
        newSnapped: p.snapped.slice(p.snapped.length - n),
        newTokens: p.display.slice(p.display.length - n),
      });
    }
    return null;
  },
  p => {
    if (/^(?:delete|remove|clear|erase)\s+(?:all\s+)?(?:my\s+|the\s+)?(?:completed|finished|done)\s+(?:tasks?|todo)?$/.test(p.text) || /^(?:delete|remove|clear)\s+(?:all\s+)?(?:completed|finished|done)\b/.test(p.text)) return intent('task.deleteCompleted');
    if (/^(?:delete|remove|clear|erase)\s+all\s+(?:my\s+)?tasks?$/.test(p.text)) return intent('task.deleteAll');
    const m = /^(?:delete|remove|cancel|erase|drop|discard)\s+(?:my\s+|the\s+)?(?<body>.+?)(?:\s+task)?$/.exec(p.text);
    if (!m || NOTE_RE.test(p.text) || REMINDER_RE.test(p.text)) return null;
    return intent('delete', { phrase: m.groups?.body ?? '', taskWord: /\btasks?\b/.test(p.text) });
  },

  // --- opening a screen with an explicit "open ..." verb (before phone controls, so "open battery" opens the Battery screen)
  p => navIntent(p, STRONG_NAV, false),

  // --- phone controls and information
  p => torchMode(p),
  p => batteryKind(p),
  p => radioSwitch(p),
  p => deviceKind(p),
  p => systemKind(p),
  p => navIntent(p, WEAK_NAV, false),
  p => navIntent(p, STRONG_NAV, true),
  p => (/^(?:open|show|go|launch|navigate)$/.test(p.text) ? intent('ask.open') : null),
  p => (/^(?:delete|remove|erase)$/.test(p.text) ? intent('ask.delete') : null),
  p => (/^(?:add|create|make|new)$/.test(p.text) ? intent('ask.add') : null),

  // --- conversation
  p => (/^(?:help|help me|what can you do|what do you do|how can you help(?: me)?|what are your commands|commands|what are your abilities|abilities|capabilities|show examples|examples|how do i use you|what can i ask(?: you)?)$/.test(p.text) ? intent('help') : null),
  p => (/^(?:who are you|what are you|what is your name|whats your name|introduce yourself|tell me about yourself)$/.test(p.text) ? intent('about') : null),
  p => (/^(?:how are you|how are you doing|how do you do|hows it going)$/.test(p.text) ? intent('howAreYou') : null),
  p => (/^(?:thanks|thank you|thank you very much|thanks a lot|thx|cheers|much appreciated|great thanks|ok thanks|okay thanks)$/.test(p.text) ? intent('thanks') : null),
  p => (/^(?:bye|goodbye|good bye|see you|see you later|good night|goodnight|talk to you later)$/.test(p.text) ? intent('goodbye') : null),
  p => (/^(?:hello|hi|hey|hiya|howdy|yo|good morning|good afternoon|good evening|greetings|hello there|hi there|hey there|are you there)$/.test(p.text) || /^(?:hello|hi|hey) there$/.test(p.text) ? intent('greeting') : null),
  p => (/^(?:what time is it|what is the time|whats the time|what is the date|whats the date|what day is it|what is today|whats today)$/.test(p.text) ? intent('dateTime') : null),

  // --- statements that start a task ("I need to charge my phone at 8 PM"); last so questions are never taken for tasks
  p => {
    const m = /^(?<pre>(?:i\s+)?(?:need|have|got|must|should|want|gotta|ought)\s+to|dont forget to|do not forget to|remember to|i have got to)\s+(?<body>.+)$/.exec(p.text);
    if (!m) return null;
    if (/^(?:know|see|find|ask|check|view|open|learn|understand|show|hear|read|test)\b/.test(m.groups?.body ?? '')) return null;
    return intent('task.add', { slot: slotOf(p, m), source: 'statement' });
  },
];

export function matchIntent(p: Parsed, now: number): Intent {
  if (!p.tokens.length) return intent('empty');
  for (const m of MATCHERS) {
    const r = m(p, now);
    if (r) return r;
  }
  return intent('unknown');
}

/** Phrases shown as suggestions and in "what can you do". */
export const EXAMPLES: { group: string; items: string[] }[] = [
  { group: 'Phone controls', items: ['Turn on the flashlight', 'Turn off the flashlight', 'Is my flashlight on?'] },
  { group: 'Device information', items: ["What's my battery level?", 'Is my phone charging?', 'How much storage is free?', 'Is Bluetooth enabled?'] },
  { group: 'Open a screen', items: ['Open the dashboard', 'Open sensors', 'Open the GPS analyzer', 'Open privacy'] },
  { group: 'Tasks', items: ['Add a task', 'Remind me to drink water at 8 pm', 'Show my tasks', 'Mark drink water as completed'] },
  { group: 'Voice', items: ['Mute', 'Repeat that', 'Speak slower', 'When I say start my day do show my tasks for today'] },
  { group: 'Notes', items: ['Create a note', 'Note that I need a new charger', 'Search my notes for charger'] },
];
