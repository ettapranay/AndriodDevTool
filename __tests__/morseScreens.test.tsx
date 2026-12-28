import React from 'react';
import { act, ReactTestRenderer } from 'react-test-renderer';
import { renderScreen, textOf } from '../testUtils/helpers';

// The native player is replaced by a recorder: the tests check exactly what the screens ask it to do.
const mockListeners: ((e: { event: string; index: number }) => void)[] = [];
jest.mock('../src/native/morsePlayer', () => ({
  playSegments: jest.fn(async () => ({ status: 'started', unsupported: [] })),
  stopPlayback: jest.fn(),
  keyDown: jest.fn(async () => ({ status: 'started', unsupported: [] })),
  keyUp: jest.fn(),
  copyText: jest.fn(() => true),
  pasteText: jest.fn(() => null),
  onMorseEvent: (cb: (e: { event: string; index: number }) => void) => {
    mockListeners.push(cb);
    return { remove: () => mockListeners.splice(mockListeners.indexOf(cb), 1) };
  },
}));
jest.mock('../src/native/appStorage', () => ({
  appStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  getAppInfo: () => null,
}));

import * as player from '../src/native/morsePlayer';
import { DEFAULT_PREFS } from '../src/core/morseLearn';
import { MorseTool } from '../src/screens/tools/morse/MorseTool';
import { useMorseStore } from '../src/store/morseStore';
import { TOOLS } from '../src/screens/tools/toolList';

const m = player as unknown as Record<string, jest.Mock>;
const flat = (tree: ReactTestRenderer) => textOf(tree).replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ');

const nodesWithLabel = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAll(n => n.props.accessibilityLabel === label);

const press = async (tree: ReactTestRenderer, label: string) => {
  const nodes = nodesWithLabel(tree, label).filter(n => typeof n.props.onPress === 'function');
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[0].props.onPress());
};
const isDisabled = (tree: ReactTestRenderer, label: string) => {
  const n = nodesWithLabel(tree, label)[0];
  return n.props.disabled === true || n.props.accessibilityState?.disabled === true;
};
const type = async (tree: ReactTestRenderer, label: string, text: string) => {
  const n = tree.root.findAll(x => x.props.accessibilityLabel === label && typeof x.props.onChangeText === 'function')[0];
  await act(async () => n.props.onChangeText(text));
};
const emit = async (event: string, index: number) => act(async () => mockListeners.slice().forEach(cb => cb({ event, index })));
const tab = async (tree: ReactTestRenderer, name: string) => {
  const n = tree.root.findAll(x => x.props.accessibilityRole === 'tab' && x.findAll(c => c.children?.includes?.(name)).length > 0)[0];
  await act(async () => n.props.onPress());
};
const pressText = async (tree: ReactTestRenderer, text: string) => {
  const nodes = tree.root.findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.children?.includes?.(text)).length > 0);
  expect(nodes.length).toBeGreaterThan(0);
  await act(async () => nodes[nodes.length - 1].props.onPress());
};

const open = async () => renderScreen(<MorseTool onClose={() => {}} />);

beforeEach(() => {
  jest.clearAllMocks();
  mockListeners.length = 0;
  useMorseStore.setState({ ...DEFAULT_PREFS });
});

// SOS at the default 15 wpm (1 unit = 80 ms): S . . . | O - - - | S . . .
const SOS_15WPM = [80, 80, 80, 80, 80, 240, 240, 80, 240, 80, 240, 240, 80, 80, 80, 80, 80];

describe('Morse tool is part of the Tools list', () => {
  it('is listed with a clear description', () => {
    expect(TOOLS.some(t => t.id === 'morse' && /morse/i.test(t.title))).toBe(true);
  });
});

describe('Translate', () => {
  it('shows an empty state first, then the Morse code as you type', async () => {
    const tree = await open();
    expect(flat(tree)).toContain('The result appears here.');
    await type(tree, 'Text input', 'SOS');
    expect(flat(tree)).toContain('... --- ...');
  });

  it('converts the required examples', async () => {
    const tree = await open();
    for (const [text, morse] of [['A', '.-'], ['B', '-...'], ['HELLO', '.... . .-.. .-.. ---'], ['WORLD', '.-- --- .-. .-.. -..'], ['123', '.---- ..--- ...--']]) {
      await type(tree, 'Text input', text);
      expect(nodesWithLabel(tree, 'Morse code result')[0].props.children).toBe(morse);
    }
  });

  it('reports characters it had to skip, and says when nothing could be converted', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'A~B');
    expect(flat(tree)).toContain('Skipped (no Morse code exists for): ~');
    expect(nodesWithLabel(tree, 'Morse code result')[0].props.children).toBe('.- -...');
    await type(tree, 'Text input', '~~');
    expect(flat(tree)).toContain('Nothing could be converted.');
  });

  it('swapping the direction turns the result into the new input and decodes it back', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'sos');
    await press(tree, 'Swap direction');
    expect(flat(tree)).toContain('Morse → Text');
    expect(nodesWithLabel(tree, 'Morse code input')[0].props.value).toBe('... --- ...');
    expect(nodesWithLabel(tree, 'Text result')[0].props.children).toBe('SOS');
  });

  it('decodes Morse and explains invalid groups', async () => {
    const tree = await open();
    await press(tree, 'Swap direction');
    await type(tree, 'Morse code input', '... --- ... ........');
    expect(nodesWithLabel(tree, 'Text result')[0].props.children).toBe('SOS?');
    expect(flat(tree)).toContain('Not valid Morse: ........');
  });

  it('copies the result and confirms; refuses politely when there is nothing to copy', async () => {
    const tree = await open();
    expect(isDisabled(tree, 'Copy')).toBe(true);
    await type(tree, 'Text input', 'SOS');
    await press(tree, 'Copy');
    expect(m.copyText).toHaveBeenCalledWith('... --- ...');
    expect(flat(tree)).toContain('Copied.');
  });

  it('pastes from the clipboard, and tells you when it is empty', async () => {
    const tree = await open();
    m.pasteText.mockReturnValueOnce('hello');
    await press(tree, 'Paste');
    expect(nodesWithLabel(tree, 'Text input')[0].props.value).toBe('hello');
    m.pasteText.mockReturnValueOnce(null);
    await press(tree, 'Paste');
    expect(flat(tree)).toContain('The clipboard is empty');
  });

  it('Clear empties the input and Sample fills it', async () => {
    const tree = await open();
    await press(tree, 'Sample');
    expect(nodesWithLabel(tree, 'Text input')[0].props.value).toBe('Hello World');
    await press(tree, 'Clear');
    expect(nodesWithLabel(tree, 'Text input')[0].props.value).toBe('');
    expect(m.stopPlayback).toHaveBeenCalled();
  });

  it('Play is disabled until there is something to play', async () => {
    const tree = await open();
    expect(isDisabled(tree, 'Play')).toBe(true);
    await type(tree, 'Text input', 'E');
    expect(isDisabled(tree, 'Play')).toBe(false);
  });
});

describe('Playback', () => {
  it('plays the exact international timing at the chosen speed', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'SOS');
    await press(tree, 'Play');
    expect(m.playSegments).toHaveBeenCalledTimes(1);
    const [segments, hz, outputs] = m.playSegments.mock.calls[0];
    expect(segments).toEqual(SOS_15WPM);
    expect(hz).toBe(600);
    expect(outputs).toEqual({ sound: true, vibrate: false, flash: false });
  });

  it('sends the chosen outputs (sound, vibration, flashlight) to the player', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'E');
    await press(tree, 'Vibration');
    await press(tree, 'Flashlight');
    await press(tree, 'Play');
    expect(m.playSegments.mock.calls[0][2]).toEqual({ sound: true, vibrate: true, flash: true });
  });

  it('always keeps at least one output switched on', async () => {
    const tree = await open();
    await press(tree, 'Sound'); // the only one on: ignored
    expect(useMorseStore.getState().sound).toBe(true);
  });

  it('pause stops the output, resume continues from the next tone, stop ends it', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'SOS');
    await press(tree, 'Play');
    await emit('segment', 3); // in the silence after the 2nd dot
    expect(isDisabled(tree, 'Stop')).toBe(false);

    await press(tree, 'Pause');
    expect(m.stopPlayback).toHaveBeenCalled();
    expect(flat(tree)).toContain('Resume');

    await press(tree, 'Resume');
    expect(m.playSegments).toHaveBeenCalledTimes(2);
    expect(m.playSegments.mock.calls[1][0]).toEqual(SOS_15WPM.slice(4)); // next tone after index 3

    await press(tree, 'Stop');
    expect(flat(tree)).toContain('Play');
    expect(isDisabled(tree, 'Stop')).toBe(true);
  });

  it('returns to idle when the player reports it has finished', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'E');
    await press(tree, 'Play');
    expect(isDisabled(tree, 'Stop')).toBe(false);
    await emit('done', 1);
    expect(isDisabled(tree, 'Stop')).toBe(true);
    expect(isDisabled(tree, 'Play')).toBe(false);
  });

  it('changing the speed while playing carries on at the new speed', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'SOS');
    await press(tree, 'Play');
    await emit('segment', 2);
    await press(tree, 'Increase Speed'); // 15 -> 16 wpm, unit 75 ms
    expect(m.playSegments).toHaveBeenCalledTimes(2);
    expect(m.playSegments.mock.calls[1][0].slice(0, 3)).toEqual([75, 75, 75]);
    expect(useMorseStore.getState().wpm).toBe(16);
  });

  it('speed is limited to the supported range', async () => {
    useMorseStore.setState({ wpm: 40 });
    const tree = await open();
    expect(isDisabled(tree, 'Increase Speed')).toBe(true);
    await act(async () => { useMorseStore.setState({ wpm: 5 }); });
    expect(isDisabled(tree, 'Decrease Speed')).toBe(true);
  });

  it('shows a message when the phone cannot play (and does not pretend it played)', async () => {
    m.playSegments.mockResolvedValueOnce({ status: 'failed', message: 'None of the chosen outputs is available on this phone.' });
    const tree = await open();
    await type(tree, 'Text input', 'E');
    await press(tree, 'Play');
    expect(flat(tree)).toContain('None of the chosen outputs is available');
    expect(isDisabled(tree, 'Stop')).toBe(true);
  });

  it('tells you when an output is missing but still plays the rest', async () => {
    m.playSegments.mockResolvedValueOnce({ status: 'started', unsupported: ['flashlight'] });
    const tree = await open();
    await type(tree, 'Text input', 'E');
    await press(tree, 'Flashlight');
    await press(tree, 'Play');
    expect(flat(tree)).toContain('This phone has no flashlight');
  });

  it('refuses a message that is too long to play, instead of failing silently', async () => {
    useMorseStore.setState({ wpm: 5 });
    const tree = await open();
    await type(tree, 'Text input', 'SOS '.repeat(200));
    await press(tree, 'Play');
    expect(m.playSegments).not.toHaveBeenCalled();
    expect(flat(tree)).toContain('too long to play');
  });

  it('stops everything when the screen is closed', async () => {
    const tree = await open();
    await type(tree, 'Text input', 'E');
    await press(tree, 'Play');
    m.stopPlayback.mockClear();
    await act(async () => tree.unmount());
    expect(m.stopPlayback).toHaveBeenCalled();
  });
});

describe('Send by hand', () => {
  let now = 0;
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('turns the key on while pressed, off when released, and decodes your timing', async () => {
    const tree = await open();
    await tab(tree, 'Send');
    const key = nodesWithLabel(tree, 'Morse key. Press and hold to send.')[0];

    now = 1000;
    await act(async () => key.props.onPressIn());
    expect(m.keyDown).toHaveBeenCalledWith(600, { sound: true, flash: false, vibrate: false });
    now = 1080; // 80 ms = one unit at 15 wpm: a dot
    await act(async () => key.props.onPressOut());
    expect(m.keyUp).toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(300)); // 3+ units of silence ends the letter
    expect(flat(tree)).toContain('Decoded E');

    now = 1500; // 420 ms pause = more than 5 units: a new word
    await act(async () => key.props.onPressIn());
    now = 1800; // 300 ms = a dash
    await act(async () => key.props.onPressOut());
    await act(async () => jest.advanceTimersByTime(300));
    expect(flat(tree)).toContain('E T');
  });

  it('releases the key if you leave the screen while holding it', async () => {
    const tree = await open();
    await tab(tree, 'Send');
    const key = nodesWithLabel(tree, 'Morse key. Press and hold to send.')[0];
    await act(async () => key.props.onPressIn());
    m.keyUp.mockClear();
    await act(async () => tree.unmount());
    expect(m.keyUp).toHaveBeenCalled();
  });

  it('shows why when the chosen output is not available', async () => {
    m.keyDown.mockResolvedValueOnce({ status: 'started', unsupported: ['flashlight'] });
    const tree = await open();
    await tab(tree, 'Send');
    const key = nodesWithLabel(tree, 'Morse key. Press and hold to send.')[0];
    await act(async () => key.props.onPressIn());
    expect(flat(tree)).toContain('This phone has no flashlight');
  });
});

describe('Learn', () => {
  beforeEach(() => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
  });
  afterEach(() => jest.restoreAllMocks());

  const startLearning = async (tree: ReactTestRenderer) => {
    await tab(tree, 'Learn');
    await pressText(tree, 'Start learning');
  };

  it('shows the settings the reference screen has', async () => {
    const tree = await open();
    await tab(tree, 'Learn');
    const t = flat(tree);
    for (const s of ['Learning settings', 'Level', 'Custom', 'Normal', 'Silent mode', 'Listening exercise', 'Morse to text', 'Text to Morse', 'Both', 'Type answer', 'Select answer', 'Send by buttons', 'Start learning', 'History']) {
      expect(t).toContain(s);
    }
    expect(t).toContain('E, T (2 characters');
  });

  it('level buttons change the characters, within 1 and the top level', async () => {
    const tree = await open();
    await tab(tree, 'Learn');
    expect(isDisabled(tree, 'Lower level')).toBe(true);
    await press(tree, 'Higher level');
    expect(useMorseStore.getState().learn.level).toBe(2);
    expect(flat(tree)).toContain('E, T, I, A, N, M');
  });

  it('runs a full 10-question session, plays each code, scores it and saves it to history', async () => {
    const tree = await open();
    await startLearning(tree);
    expect(flat(tree)).toContain('Question 1 of 10');
    expect(m.playSegments).toHaveBeenCalledWith([80], 600, { sound: true, vibrate: false, flash: false }); // E = one dot
    // With Math.random fixed at 0 the questions alternate E, T, E, T ...
    for (let i = 1; i <= 10; i++) {
      await press(tree, `Answer ${i % 2 === 1 ? 'E' : 'T'}`);
      expect(flat(tree)).toContain('Correct!');
      await pressText(tree, i === 10 ? 'Finish' : 'Next');
    }
    expect(flat(tree)).toContain('Session finished');
    expect(flat(tree)).toContain('10 / 10');
    expect(flat(tree)).toContain('Perfect!');
    const h = useMorseStore.getState().history;
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ correct: 10, total: 10, level: 1, mode: 'normal' });
  });

  it('a wrong answer says so and shows the right one', async () => {
    const tree = await open();
    await startLearning(tree);
    await press(tree, 'Answer T'); // the question is E
    expect(flat(tree)).toContain('Not quite');
    expect(flat(tree)).toContain('E is .');
  });

  it('typed answers are accepted in any case', async () => {
    useMorseStore.getState().setLearn({ answer: 'type' });
    const tree = await open();
    await startLearning(tree);
    await type(tree, 'Type your answer', 'e');
    await pressText(tree, 'Check');
    expect(flat(tree)).toContain('Correct!');
  });

  it('answers sent with the buttons are keyed in dots and dashes', async () => {
    useMorseStore.getState().setLearn({ answer: 'button' }); // forces Text -> Morse
    const tree = await open();
    await startLearning(tree);
    expect(flat(tree)).toContain('Write the Morse code for this character.');
    await pressText(tree, 'Dot  .');
    await pressText(tree, 'Check');
    expect(flat(tree)).toContain('Correct!'); // E is a single dot
  });

  it('silent mode never plays sound; listening mode hides the code but plays it', async () => {
    useMorseStore.getState().setLearn({ mode: 'silent' });
    let tree = await open();
    await startLearning(tree);
    expect(m.playSegments).not.toHaveBeenCalled();
    expect(flat(tree)).toContain('Which character is this Morse code?');
    await act(async () => tree.unmount());

    useMorseStore.getState().setLearn({ mode: 'listening' });
    tree = await open();
    await startLearning(tree);
    expect(m.playSegments).toHaveBeenCalled();
    expect(flat(tree)).toContain('Listen. Which character do you hear?');
    expect(flat(tree)).not.toContain('Which character is this Morse code?');
  });

  it('history lists finished sessions and can be cleared', async () => {
    useMorseStore.getState().addRecord({ at: 1_700_000_000_000, level: 3, custom: false, mode: 'normal', direction: 'both', answer: 'select', correct: 8, total: 10 });
    const tree = await open();
    await tab(tree, 'Learn');
    await pressText(tree, 'History');
    expect(flat(tree)).toContain('8 of 10 correct (80%)');
    expect(flat(tree)).toContain('Level 3');
    await press(tree, 'Clear history');
    expect(flat(tree)).toContain('No practice sessions yet');
    expect(useMorseStore.getState().history).toEqual([]);
  });
});

describe('Codes', () => {
  it('lists the Morse table, filters it, and plays a row', async () => {
    const tree = await open();
    await tab(tree, 'Codes');
    expect(flat(tree)).toContain('.-'); // the pattern for A is shown
    expect(nodesWithLabel(tree, 'Play A').length).toBeGreaterThan(0);
    await press(tree, 'Play K');
    expect(m.playSegments.mock.calls[0][0]).toEqual([240, 80, 80, 80, 240]); // -.-
    await type(tree, 'Search', 'k');
    expect(nodesWithLabel(tree, 'Play A')).toHaveLength(0);
    expect(nodesWithLabel(tree, 'Play K').length).toBeGreaterThan(0);
    await type(tree, 'Search', 'zzz');
    expect(flat(tree)).toContain('No character or code matches');
  });

  it('shows Q-codes with their meaning, searches them and plays the three letters', async () => {
    const tree = await open();
    await tab(tree, 'Codes');
    await pressText(tree, 'Q-codes');
    expect(flat(tree)).toContain('QRA');
    expect(flat(tree)).toContain('What is the name (or call sign) of your station?');
    await type(tree, 'Search', 'position');
    expect(flat(tree)).toContain('QTH');
    expect(flat(tree)).not.toContain('QRA');
    m.playSegments.mockClear();
    await press(tree, 'Play QTH');
    // QTH = --.-  -  ....
    const tones = m.playSegments.mock.calls[0][0].filter((_: number, i: number) => i % 2 === 0);
    expect(tones).toHaveLength(9); // 4 + 1 + 4 tones
  });
});
