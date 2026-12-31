import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmationDialog } from '../../components/ConfirmationDialog';
import { StandardizedFormField } from '../../components/FormField';
import { ActionButton, AdaptiveCard, EmptyState, ResponsiveContainer, TabletSplitView } from '../../components/layout';
import { searchNotes, sortNotes } from '../../core/alfred/notesManager';
import { DEFAULT_CATEGORIES, makeId, Note } from '../../core/alfred/types';
import { relativeTime } from '../../core/alfred/uiModel';
import { alfredService } from '../../hooks/alfredRuntime';
import { useAlfredNotes, useAlfredSettings } from '../../store/alfredStores';
import { useScreenMargin, useWindowClass } from '../../theme/responsive';
import { inputStyle } from '../../components/FormField';
import { useTheme } from '../../theme/ThemeProvider';
import { borderWidth, elevationStyle, radius, spacing, TOUCH, typography } from '../../theme/tokens';
import { useNow } from './motion';
import { Banner, ChoiceChip } from './ui';

/** What the note form holds. Kept in the panel (not the form) so rotating or resizing never loses what was typed. */
type Draft = { open: boolean; editing: Note | null; reqId: string; title: string; content: string; category: string | null; error: string | null; saving: boolean };
const CLOSED: Draft = { open: false, editing: null, reqId: '', title: '', content: '', category: null, error: null, saving: false };

function NoteForm({ d, set, onSave, onCancel, onDelete }: { d: Draft; set: (p: Partial<Draft>) => void; onSave: () => void; onCancel: () => void; onDelete: () => void }) {
  const margin = useScreenMargin();
  const t = useTheme();
  const custom = useAlfredSettings(s => s.customCategories);
  const categories = useMemo(() => [...DEFAULT_CATEGORIES, ...custom], [custom]);
  return (
    <ScrollView contentContainerStyle={[styles.formBody, margin]} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={[typography.title, { color: t.text }]}>{d.editing ? 'Edit note' : 'New note'}</Text>
      <StandardizedFormField label="Title (optional)" value={d.title} onChangeText={v => set({ title: v })} placeholder="Leave empty to use the first words" maxLength={80} />
      <StandardizedFormField label="Note" value={d.content} onChangeText={v => set({ content: v, error: null })} placeholder="Write your note" multiline maxLength={4000} />
      <Text style={[typography.label, { color: t.textMuted }]}>Category (optional)</Text>
      <View style={styles.wrap}>
        <ChoiceChip label="None" selected={d.category == null} onPress={() => set({ category: null })} />
        {categories.map(c => (
          <ChoiceChip key={c} label={c} selected={d.category === c} onPress={() => set({ category: c })} />
        ))}
      </View>
      {d.error ? <Banner tone="danger" text={d.error} /> : null}
      <ActionButton label={d.saving ? 'Saving…' : 'Save note'} onPress={onSave} disabled={d.saving} />
      <ActionButton label="Cancel" tone="quiet" onPress={onCancel} />
      {d.editing ? <ActionButton label="Delete note" tone="danger" onPress={onDelete} /> : null}
    </ScrollView>
  );
}

const NoteCard = React.memo(function NoteCardView({ n, now, selected, onOpen, onFav, onDelete }: { n: Note; now: number; selected: boolean; onOpen: () => void; onFav: () => void; onDelete: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.card, elevationStyle(1, t.shadow), { backgroundColor: t.surface, borderColor: selected ? t.primary : t.border }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open note ${n.title}`} onPress={onOpen} style={styles.noteBody}>
        <Text style={[typography.heading, { color: t.text }]}>{n.title}</Text>
        {n.content && n.content !== n.title ? (
          <Text numberOfLines={3} style={[typography.body, { color: t.textMuted }]}>
            {n.content}
          </Text>
        ) : null}
        <Text style={[typography.label, { color: t.textMuted }]}>
          Updated {relativeTime(n.updatedAt, now)}
          {n.category ? ` · ${n.category}` : ''}
        </Text>
      </Pressable>
      <View style={styles.noteActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={n.favourite ? `Remove ${n.title} from favourites` : `Add ${n.title} to favourites`}
          accessibilityState={{ selected: n.favourite }}
          onPress={onFav}
          style={styles.iconHit}>
          <Text style={[styles.starText, { color: n.favourite ? t.warning : t.textMuted }]}>{n.favourite ? '★' : '☆'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={`Delete note ${n.title}`} onPress={onDelete} style={styles.iconHit}>
          <Text style={[typography.label, { color: t.danger }]}>Delete</Text>
        </Pressable>
      </View>
    </View>
  );
});

/** Alfred's notes: create, search, edit, favourite and delete. Saved on this phone only. On a tablet the editor sits beside the list. */
export function NotesPanel() {
  const margin = useScreenMargin();
  const t = useTheme();
  const w = useWindowClass();
  const insets = useSafeAreaInsets();
  const now = useNow();
  const notes = useAlfredNotes(s => s.items);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<Draft>(CLOSED);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [confirm, setConfirm] = useState<Note | null>(null);

  const shown = useMemo(() => (query.trim() ? searchNotes(notes, query) : sortNotes(notes)), [notes, query]);
  const patch = useCallback((p: Partial<Draft>) => setDraft(d => ({ ...d, ...p })), []);
  const close = useCallback(() => setDraft(CLOSED), []);
  const openNew = () => setDraft({ ...CLOSED, open: true, reqId: makeId('n') });
  const openEdit = useCallback((n: Note) => setDraft({ ...CLOSED, open: true, editing: n, reqId: n.id, title: n.title, content: n.content, category: n.category }), []);

  const save = async () => {
    const d = draftRef.current;
    if (d.saving) return;
    patch({ saving: true, error: null });
    const svc = alfredService();
    const r = d.editing ? await svc.updateNote({ id: d.editing.id, title: d.title, content: d.content, category: d.category }) : await svc.createNote({ title: d.title, content: d.content, category: d.category }, { id: d.reqId });
    if (!r.ok) {
      patch({ saving: false, error: r.error });
      return;
    }
    close(); // closes only after the note is really saved
  };
  const doDelete = async () => {
    const n = confirm;
    setConfirm(null);
    if (!n) return;
    await alfredService().deleteNote(n.id);
    if (draftRef.current.editing?.id === n.id) close();
  };
  const fav = useCallback((id: string) => {
    alfredService().toggleFavourite(id);
  }, []);
  const ask = useCallback((n: Note) => setConfirm(n), []);

  const list = (
    <ScrollView contentContainerStyle={[styles.listBody, margin]} keyboardShouldPersistTaps="handled">
      <ResponsiveContainer style={styles.stack}>
        <ActionButton label="Create note" onPress={openNew} />
        <TextInput
          accessibilityLabel="Search notes"
          value={query}
          onChangeText={setQuery}
          placeholder="Search your notes"
          placeholderTextColor={t.textMuted}
          style={inputStyle(t)}
        />
        {notes.length === 0 ? (
          <AdaptiveCard>
            <EmptyState title="You have no notes yet" message={'Tap Create note, or ask Alfred: "Note that I need a new charger".'} action={{ label: 'Create note', onPress: openNew }} />
          </AdaptiveCard>
        ) : shown.length === 0 ? (
          <AdaptiveCard>
            <EmptyState title={`No notes match "${query.trim()}"`} />
          </AdaptiveCard>
        ) : (
          shown.map(n => <NoteCard key={n.id} n={n} now={now} selected={draft.open && draft.editing?.id === n.id} onOpen={() => openEdit(n)} onFav={() => fav(n.id)} onDelete={() => ask(n)} />)
        )}
      </ResponsiveContainer>
    </ScrollView>
  );
  const form = <NoteForm d={draft} set={patch} onSave={save} onCancel={close} onDelete={() => draft.editing && ask(draft.editing)} />;

  return (
    <>
      {w.isWide ? (
        <TabletSplitView ratio={0.45} primary={list} secondary={draft.open ? form : <EmptyState title="Select a note to edit" message="Pick a note from the list, or create a new one." action={{ label: 'Create note', onPress: openNew }} />} />
      ) : (
        list
      )}
      {!w.isWide ? (
        <Modal visible={draft.open} animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
          <View style={[styles.fill, { backgroundColor: t.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>{form}</View>
        </Modal>
      ) : null}
      <ConfirmationDialog
        visible={confirm != null}
        title="Delete this note?"
        message={confirm ? `"${confirm.title}" will be deleted. This cannot be undone.` : undefined}
        confirmLabel="Delete"
        destructive
        onConfirm={doDelete}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  stack: { gap: spacing.md },
  listBody: { paddingVertical: spacing.lg, paddingBottom: spacing.xxl },
  formBody: { paddingVertical: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxl },
  noteBody: { flex: 1, gap: 4, minHeight: TOUCH, justifyContent: 'center' },
  noteActions: { alignItems: 'center', justifyContent: 'flex-start' },
  iconHit: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' },
  starText: { fontSize: 26 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  card: { flexDirection: 'row', gap: spacing.sm, borderWidth: borderWidth.thin, borderRadius: radius.lg, padding: spacing.md },
});
