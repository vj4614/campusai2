import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity,
  ActivityIndicator, Alert, Modal, TextInput,
  Switch, Animated,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Calendar } from 'react-native-calendars';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO, differenceInDays, addDays, isWithinInterval, startOfMonth, endOfMonth, isToday, isTomorrow, isBefore } from 'date-fns';
import { deadlinesApi } from '../../services/api';
import { useAppStore } from '../../store';
import { Colors, Spacing, Radius } from '../../theme';
import { DeadlineCard, EmptyState, SectionLabel } from '../../components/common';

// ─── Types ────────────────────────────────────────────────────
interface Deadline {
  id: string;
  label: string;
  due_date: string;
  due_end_date?: string;
  due_time?: string;
  deadline_type?: string;
  subject_code?: string;
  is_completed: boolean;
  is_manual: boolean;
}

const DEADLINE_TYPE_META: Record<string, { label: string; icon: string; color: string }> = {
  submission: { label: 'Submission',   icon: 'cloud-upload-outline', color: Colors.accent },
  exam:       { label: 'Exam',         icon: 'school-outline',       color: Colors.danger },
  holiday:    { label: 'Holiday',      icon: 'sunny-outline',        color: Colors.warning },
  event:      { label: 'Event',        icon: 'star-outline',         color: Colors.accent2 },
  other:      { label: 'Other',        icon: 'ellipse-outline',      color: Colors.textMuted },
};

// ─── Helper: generate all dates in a range ────────────────────
function getDatesInRange(start: string, end: string): string[] {
  const result: string[] = [];
  let current = parseISO(start);
  const endDate = parseISO(end);
  while (!isBefore(endDate, current)) {
    result.push(format(current, 'yyyy-MM-dd'));
    current = addDays(current, 1);
  }
  return result;
}

// ─── Helper: build markedDates for react-native-calendars ─────
function buildMarkedDates(
  deadlines: Deadline[],
  selectedDate: string,
  colorMap: Record<string, string>,
): Record<string, any> {
  // Use multi-period marking — supports range bands + stacking
  const marked: Record<string, { periods: any[]; selected?: boolean }> = {};

  const ensureDay = (d: string) => {
    if (!marked[d]) marked[d] = { periods: [] };
  };

  deadlines.forEach(dl => {
    const color = dl.subject_code ? (colorMap[dl.subject_code] || Colors.accent) : getTypeColor(dl.deadline_type);
    const isRange = dl.due_end_date && dl.due_end_date !== dl.due_date;
    const opacity = dl.is_completed ? '44' : 'cc';

    if (isRange) {
      const dates = getDatesInRange(dl.due_date, dl.due_end_date!);
      dates.forEach((date, i) => {
        ensureDay(date);
        marked[date].periods.push({
          startingDay: i === 0,
          endingDay: i === dates.length - 1,
          color: color + opacity,
        });
      });
    } else {
      ensureDay(dl.due_date);
      // Single day = tiny pill (start+end on same day)
      marked[dl.due_date].periods.push({
        startingDay: true,
        endingDay: true,
        color: dl.is_completed ? Colors.textMuted + '40' : color,
      });
    }
  });

  // Apply selected day
  ensureDay(selectedDate);
  (marked[selectedDate] as any).selected = true;

  return marked;
}

function getTypeColor(type?: string): string {
  return DEADLINE_TYPE_META[type || 'submission']?.color ?? Colors.accent;
}

// ─── Main Component ───────────────────────────────────────────
export default function CalendarScreen() {
  const { subjects } = useAppStore();
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    label: '',
    due_date: format(new Date(), 'yyyy-MM-dd'),
    due_end_date: '',
    subject_code: '',
    deadline_type: 'submission',
    isRange: false,
  });
  const [saving, setSaving] = useState(false);

  const colorMap: Record<string, string> = useMemo(() => {
    const m: Record<string, string> = {};
    subjects.forEach(s => { m[s.code] = s.color; });
    return m;
  }, [subjects]);

  const load = useCallback(async () => {
    try {
      const { data } = await deadlinesApi.list({});
      setDeadlines(data.deadlines || []);
    } catch (e) { console.warn(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, []);

  // ── Derived data ────────────────────────────────────────────
  const markedDates = useMemo(
    () => buildMarkedDates(deadlines, selected, colorMap),
    [deadlines, selected, colorMap]
  );

  const today = format(new Date(), 'yyyy-MM-dd');

  const selectedDeadlines = useMemo(() =>
    deadlines.filter(dl => {
      if (dl.due_end_date && dl.due_end_date !== dl.due_date) {
        // Range — selected date falls within it
        try {
          return isWithinInterval(parseISO(selected), {
            start: parseISO(dl.due_date),
            end: parseISO(dl.due_end_date),
          });
        } catch { return false; }
      }
      return dl.due_date === selected;
    }),
    [deadlines, selected]
  );

  const upcoming = useMemo(() =>
    deadlines
      .filter(dl => !dl.is_completed && dl.due_date >= today)
      .sort((a, b) => a.due_date.localeCompare(b.due_date)),
    [deadlines, today]
  );

  const overdue = useMemo(() =>
    deadlines.filter(dl => !dl.is_completed && dl.due_date < today),
    [deadlines, today]
  );

  // ── Actions ─────────────────────────────────────────────────
  const toggleComplete = async (dl: Deadline) => {
    try {
      await deadlinesApi.update(dl.id, { is_completed: !dl.is_completed });
      setDeadlines(prev => prev.map(d => d.id === dl.id ? { ...d, is_completed: !d.is_completed } : d));
    } catch {}
  };

  const deleteDeadline = (dl: Deadline) => {
    Alert.alert('Delete deadline', `Remove "${dl.label}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          await deadlinesApi.delete(dl.id);
          setDeadlines(prev => prev.filter(d => d.id !== dl.id));
        },
      },
    ]);
  };

  const openAddModal = (date?: string) => {
    setForm({
      label: '',
      due_date: date ?? selected,
      due_end_date: '',
      subject_code: '',
      deadline_type: 'submission',
      isRange: false,
    });
    setShowModal(true);
  };

  const saveDeadline = async () => {
    if (!form.label.trim() || !form.due_date) {
      Alert.alert('Required', 'Please enter a label and start date.'); return;
    }
    if (form.isRange && form.due_end_date && form.due_end_date < form.due_date) {
      Alert.alert('Invalid range', 'End date must be after start date.'); return;
    }
    setSaving(true);
    try {
      const { data } = await deadlinesApi.create({
        label: form.label.trim(),
        due_date: form.due_date,
        due_end_date: form.isRange && form.due_end_date ? form.due_end_date : undefined,
        subject_code: form.subject_code || undefined,
        deadline_type: form.deadline_type,
      });
      setDeadlines(prev => [...prev, data]);
      setShowModal(false);
    } catch (err: any) {
      Alert.alert('Failed', err?.response?.data?.detail || 'Could not save.');
    } finally { setSaving(false); }
  };

  // ── Render helpers ──────────────────────────────────────────
  const dayLabel = () => {
    if (selected === today) return "Today";
    if (selected === format(addDays(new Date(), 1), 'yyyy-MM-dd')) return "Tomorrow";
    return format(parseISO(selected), 'EEE, dd MMM');
  };

  if (loading) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.center}><ActivityIndicator color={Colors.accent} size="large" /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      {/* ── Top bar ──────────────────────────────────── */}
      <View style={s.topBar}>
        <View>
          <Text style={s.pageTitle}>Calendar</Text>
          <Text style={s.pageSub}>
            {upcoming.length} upcoming · {overdue.length > 0 ? `${overdue.length} overdue` : 'all clear'}
          </Text>
        </View>
        <TouchableOpacity style={s.addBtn} onPress={() => openAddModal()} activeOpacity={0.8}>
          <Ionicons name="add" size={22} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* ── Overdue alert ─────────────────────────────── */}
      {overdue.length > 0 && (
        <TouchableOpacity style={s.overdueBar} onPress={() => setSelected(overdue[0].due_date)}>
          <Ionicons name="alert-circle" size={15} color={Colors.danger} />
          <Text style={s.overdueText}>
            {overdue.length} overdue deadline{overdue.length > 1 ? 's' : ''} — tap to review
          </Text>
          <Ionicons name="chevron-forward" size={14} color={Colors.danger} />
        </TouchableOpacity>
      )}

      <ScrollView showsVerticalScrollIndicator={false} stickyHeaderIndices={[0]}>
        {/* ── Calendar (sticky) ──────────────────────── */}
        <View style={s.calendarWrapper}>
          <Calendar
            current={selected}
            onDayPress={(day: any) => setSelected(day.dateString)}
            markingType="multi-period"
            markedDates={markedDates}
            enableSwipeMonths
            theme={{
              backgroundColor: 'transparent',
              calendarBackground: 'transparent',
              textSectionTitleColor: Colors.textMuted,
              selectedDayBackgroundColor: Colors.accent,
              selectedDayTextColor: '#fff',
              todayTextColor: Colors.accent,
              todayBackgroundColor: Colors.accentLight,
              dayTextColor: Colors.textPrimary,
              textDisabledColor: Colors.textMuted + '60',
              arrowColor: Colors.accent,
              monthTextColor: Colors.textPrimary,
              textMonthFontWeight: '800',
              textDayFontSize: 14,
              textMonthFontSize: 16,
              textDayHeaderFontSize: 11,
              textDayHeaderFontWeight: '600',
              'stylesheet.day.multiperiod': {
                base: {
                  width: 34, height: 34,
                  alignItems: 'center', justifyContent: 'center',
                },
              },
            } as any}
            style={s.calendar}
          />
        </View>

        <View style={s.belowCalendar}>
          {/* ── Legend ──────────────────────────────── */}
          {subjects.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.legend} contentContainerStyle={s.legendContent}>
              {subjects.map(sub => (
                <View key={sub.id} style={s.legendItem}>
                  <View style={[s.legendDot, { backgroundColor: sub.color }]} />
                  <Text style={s.legendText}>{sub.short_name}</Text>
                </View>
              ))}
              {Object.entries(DEADLINE_TYPE_META).slice(1, 3).map(([key, meta]) => (
                <View key={key} style={s.legendItem}>
                  <Ionicons name={meta.icon as any} size={11} color={meta.color} />
                  <Text style={s.legendText}>{meta.label}</Text>
                </View>
              ))}
            </ScrollView>
          )}

          {/* ── Selected day panel ───────────────────── */}
          <View style={s.dayPanel}>
            <View style={s.dayPanelHeader}>
              <Text style={s.dayPanelTitle}>{dayLabel()}</Text>
              <TouchableOpacity style={s.addDayBtn} onPress={() => openAddModal(selected)}>
                <Ionicons name="add" size={15} color={Colors.accent} />
                <Text style={s.addDayText}>Add</Text>
              </TouchableOpacity>
            </View>
            {selectedDeadlines.length === 0 ? (
              <View style={s.noDayRow}>
                <Text style={s.noDayText}>Nothing due on this day</Text>
              </View>
            ) : (
              selectedDeadlines.map(dl => (
                <TouchableOpacity key={dl.id} onLongPress={() => deleteDeadline(dl)} delayLongPress={600}>
                  <DeadlineCard
                    deadline={dl}
                    subjectColor={dl.subject_code ? colorMap[dl.subject_code] : getTypeColor(dl.deadline_type)}
                    onPress={() => toggleComplete(dl)}
                  />
                </TouchableOpacity>
              ))
            )}
          </View>

          {/* ── Upcoming list ────────────────────────── */}
          {upcoming.length === 0 ? (
            <View style={s.allClearCard}>
              <Ionicons name="checkmark-circle" size={20} color={Colors.success} />
              <Text style={s.allClearText}>All caught up! No upcoming deadlines.</Text>
            </View>
          ) : (
            <>
              <SectionLabel text={`Upcoming (${upcoming.length})`} />
              {upcoming.map(dl => (
                <TouchableOpacity key={dl.id} onLongPress={() => deleteDeadline(dl)} delayLongPress={600}>
                  <DeadlineCard
                    deadline={dl}
                    subjectColor={dl.subject_code ? colorMap[dl.subject_code] : getTypeColor(dl.deadline_type)}
                    onPress={() => { setSelected(dl.due_date); toggleComplete(dl); }}
                  />
                </TouchableOpacity>
              ))}
            </>
          )}

          {/* ── Overdue ──────────────────────────────── */}
          {overdue.length > 0 && (
            <>
              <SectionLabel text={`Overdue (${overdue.length})`} />
              {overdue.map(dl => (
                <TouchableOpacity key={dl.id} onLongPress={() => deleteDeadline(dl)} delayLongPress={600}>
                  <DeadlineCard
                    deadline={dl}
                    subjectColor={dl.subject_code ? colorMap[dl.subject_code] : getTypeColor(dl.deadline_type)}
                    onPress={() => toggleComplete(dl)}
                  />
                </TouchableOpacity>
              ))}
            </>
          )}

          <View style={{ height: 40 }} />
        </View>
      </ScrollView>

      {/* ── Add deadline modal ─────────────────────── */}
      <Modal visible={showModal} transparent animationType="slide" onRequestClose={() => setShowModal(false)}>
        <TouchableOpacity style={s.overlay} activeOpacity={1} onPress={() => setShowModal(false)}>
          <View style={s.sheet} onStartShouldSetResponder={() => true}>
            <View style={s.sheetHandle} />
            <Text style={s.sheetTitle}>Add deadline</Text>

            {/* Label */}
            <Text style={s.fLabel}>Title *</Text>
            <TextInput
              style={s.input}
              value={form.label}
              onChangeText={v => setForm(f => ({ ...f, label: v }))}
              placeholder="e.g. Assignment 3 submission"
              placeholderTextColor={Colors.textMuted}
              autoFocus
            />

            {/* Type selector */}
            <Text style={s.fLabel}>Type</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: Spacing.md }}>
              {Object.entries(DEADLINE_TYPE_META).map(([key, meta]) => (
                <TouchableOpacity
                  key={key}
                  style={[s.typeChip, form.deadline_type === key && { backgroundColor: meta.color + '22', borderColor: meta.color }]}
                  onPress={() => setForm(f => ({ ...f, deadline_type: key }))}
                >
                  <Ionicons name={meta.icon as any} size={13} color={form.deadline_type === key ? meta.color : Colors.textMuted} />
                  <Text style={[s.typeChipText, form.deadline_type === key && { color: meta.color }]}>{meta.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Subject selector */}
            <Text style={s.fLabel}>Subject (optional)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: Spacing.md }}>
              {subjects.map(sub => (
                <TouchableOpacity
                  key={sub.id}
                  style={[s.subChip, form.subject_code === sub.code && { backgroundColor: sub.color + '22', borderColor: sub.color }]}
                  onPress={() => setForm(f => ({ ...f, subject_code: f.subject_code === sub.code ? '' : sub.code }))}
                >
                  <View style={[s.subDot, { backgroundColor: sub.color }]} />
                  <Text style={[s.subChipText, form.subject_code === sub.code && { color: sub.color }]}>{sub.short_name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Range toggle */}
            <View style={s.rangeRow}>
              <View>
                <Text style={s.fLabel}>Date range?</Text>
                <Text style={s.rangeHint}>For exams, project periods, etc.</Text>
              </View>
              <Switch
                value={form.isRange}
                onValueChange={v => setForm(f => ({ ...f, isRange: v }))}
                trackColor={{ false: Colors.border, true: Colors.accentLight }}
                thumbColor={form.isRange ? Colors.accent : Colors.textMuted}
              />
            </View>

            {/* Dates */}
            <View style={s.dateRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.fLabel}>{form.isRange ? 'Start date *' : 'Due date *'}</Text>
                <TextInput
                  style={s.input}
                  value={form.due_date}
                  onChangeText={v => setForm(f => ({ ...f, due_date: v }))}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="numbers-and-punctuation"
                />
              </View>
              {form.isRange && (
                <View style={{ flex: 1 }}>
                  <Text style={s.fLabel}>End date *</Text>
                  <TextInput
                    style={s.input}
                    value={form.due_end_date}
                    onChangeText={v => setForm(f => ({ ...f, due_end_date: v }))}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="numbers-and-punctuation"
                  />
                </View>
              )}
            </View>

            {/* Range preview */}
            {form.isRange && form.due_date && form.due_end_date && form.due_end_date >= form.due_date && (
              <View style={s.rangePreview}>
                <Ionicons name="calendar-outline" size={14} color={Colors.accent} />
                <Text style={s.rangePreviewText}>
                  {differenceInDays(parseISO(form.due_end_date), parseISO(form.due_date)) + 1} day period highlighted on calendar
                </Text>
              </View>
            )}

            <TouchableOpacity
              style={[s.saveBtn, saving && { opacity: 0.6 }]}
              onPress={saveDeadline}
              disabled={saving}
            >
              {saving
                ? <ActivityIndicator color="#fff" size="small" />
                : <Text style={s.saveBtnText}>Save deadline</Text>
              }
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg, paddingBottom: Spacing.sm,
  },
  pageTitle: { fontSize: 26, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.5 },
  pageSub: { fontSize: 12, color: Colors.textMuted, marginTop: 2 },
  addBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: Colors.accent, justifyContent: 'center', alignItems: 'center',
  },

  overdueBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: Spacing.xl, marginBottom: 6,
    backgroundColor: Colors.dangerLight, borderRadius: Radius.sm,
    borderWidth: 1, borderColor: Colors.danger + '30',
    paddingHorizontal: 12, paddingVertical: 8,
  },
  overdueText: { flex: 1, fontSize: 12, color: Colors.danger, fontWeight: '500' },

  calendarWrapper: {
    backgroundColor: Colors.bgCard,
    borderBottomWidth: 1, borderBottomColor: Colors.border,
  },
  calendar: { marginHorizontal: Spacing.md },

  belowCalendar: { paddingHorizontal: Spacing.xl },

  legend: { marginTop: Spacing.md, marginBottom: Spacing.sm },
  legendContent: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { fontSize: 11, color: Colors.textMuted, fontWeight: '500' },

  dayPanel: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginTop: Spacing.sm, marginBottom: Spacing.sm,
  },
  dayPanelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.sm },
  dayPanelTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  addDayBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8, backgroundColor: Colors.accentLight, borderRadius: Radius.sm, borderWidth: 1, borderColor: Colors.accentBorder },
  addDayText: { fontSize: 12, color: Colors.accent, fontWeight: '600' },
  noDayRow: { paddingVertical: Spacing.sm },
  noDayText: { fontSize: 13, color: Colors.textMuted },

  allClearCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: Colors.successLight, borderRadius: Radius.md,
    borderWidth: 1, borderColor: Colors.success + '30',
    padding: Spacing.md, marginVertical: Spacing.sm,
  },
  allClearText: { fontSize: 13, color: Colors.success, fontWeight: '500' },

  // ── Modal ──────────────────────────────────────────────────
  overlay: { flex: 1, backgroundColor: '#000000aa', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.bgCard,
    borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl,
    padding: Spacing.xl, paddingTop: 16,
  },
  sheetHandle: { width: 40, height: 4, backgroundColor: Colors.border, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  sheetTitle: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, marginBottom: Spacing.lg },
  fLabel: { fontSize: 11, fontWeight: '600', color: Colors.textMuted, marginBottom: 6, letterSpacing: 0.3, textTransform: 'uppercase' },
  input: {
    backgroundColor: Colors.bgInput, borderRadius: Radius.sm,
    borderWidth: 1, borderColor: Colors.border,
    paddingHorizontal: Spacing.md, paddingVertical: 10,
    color: Colors.textPrimary, fontSize: 14, marginBottom: Spacing.md,
  },
  typeChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border,
    paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, height: 32,
  },
  typeChipText: { fontSize: 12, fontWeight: '600', color: Colors.textMuted },
  subChip: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border,
    paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, height: 32,
  },
  subDot: { width: 7, height: 7, borderRadius: 4 },
  subChipText: { fontSize: 12, fontWeight: '600', color: Colors.textMuted },
  rangeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.md },
  rangeHint: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  dateRow: { flexDirection: 'row', gap: 10 },
  rangePreview: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: Colors.accentLight, borderRadius: Radius.sm,
    borderWidth: 1, borderColor: Colors.accentBorder,
    padding: 10, marginBottom: Spacing.md,
  },
  rangePreviewText: { fontSize: 12, color: Colors.accent, fontWeight: '500' },
  saveBtn: {
    backgroundColor: Colors.accent, borderRadius: Radius.md,
    height: 50, justifyContent: 'center', alignItems: 'center', marginTop: Spacing.sm,
  },
  saveBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
