import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../src/theme/ThemeProvider';

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 24, left: 0, right: 0, bottom: 16 },
};

const mounted: ReactTestRenderer[] = [];

// Unmount everything after each test so hook timers and listeners are cleaned up like in the app.
afterEach(() => {
  while (mounted.length) {
    const t = mounted.pop()!;
    act(() => t.unmount());
  }
});

/** Renders a screen inside the same providers the app uses, and waits for async native reads to settle. */
export async function renderScreen(node: React.ReactElement): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <SafeAreaProvider initialMetrics={metrics}>
        <ThemeProvider>{node}</ThemeProvider>
      </SafeAreaProvider>,
    );
  });
  mounted.push(tree);
  await act(async () => {
    await Promise.resolve();
  });
  return tree;
}

/** All visible text in the rendered tree, joined. */
export function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: any) => {
    if (n == null) return;
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n.children) walk(n.children);
  };
  walk(tree.toJSON());
  return out.join(' | ');
}
