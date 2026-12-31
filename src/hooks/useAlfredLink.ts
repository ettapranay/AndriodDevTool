import { useEffect } from 'react';
import { Linking } from 'react-native';
import { parseAlfredLink } from '../core/alfred/activation';
import { useAlfredUi } from '../store/alfredStores';

/**
 * Opens Alfred's voice screen when the Quick Settings tile or the app-icon shortcut launches the app (androidcheck://alfred).
 * It only shows the screen. It never starts the microphone: the user has to tap the mic button.
 */
export function useAlfredLink(): void {
  useEffect(() => {
    const open = (url: string | null | undefined) => {
      if (parseAlfredLink(url)) useAlfredUi.getState().show('voice');
    };
    Linking.getInitialURL().then(open).catch(() => {});
    const sub = Linking.addEventListener('url', e => open(e.url));
    return () => sub.remove();
  }, []);
}
