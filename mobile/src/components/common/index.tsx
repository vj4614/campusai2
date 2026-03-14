import React from 'react';
import {
  View, Text, TouchableOpacity, StyleSheet,
  ActivityIndicator, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Radius, Spacing, FILE_TYPE_META } from '../../theme';
import { FileRecord, Deadline, Subject } from '../../store';
import { format, isToday, isTomorrow, differenceInDays, parseISO, isBefore } from 'date-fns';

// ─── Screen Header ────────────────────────────────────────────
export function ScreenHeader({
  title, subtitle, right,
}: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <View style={hdr.wrap}>
      <View style={{ flex: 1 }}>
        <Text style={hdr.title}>{title}</Text>
        {subtitle ? <Text style={hdr.sub}>{subtitle}</Text> : null}
      </View>
      {right}
    </View>
  );
}
const hdr = StyleSheet.create({
  wrap: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.lg, paddingBottom: Spacing.md, flexDirection: 'row', alignItems: 'flex-end' },
  title: { fontSize: 26, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.5 },
  sub: { fontSize: 13, color: Colors.textMuted, marginTop: 3 },
});

// ─── Subject Badge / Chip ─────────────────────────────────────
export function SubjectChip({ code, color, small }: { code: string; color?: string; small?: boolean }) {
  const bg = (color || Colors.accent) + '25';
  const text = color || Colors.accent;
  return (
    <View style={[chip.wrap, { backgroundColor: bg, borderColor: (color || Colors.accent) + '50' }, small && chip.small]}>
      <Text style={[chip.text, { color: text }, small && chip.textSmall]}>{code}</Text>
    </View>
  );
}
const chip = StyleSheet.create({
  wrap: { borderRadius: Radius.sm, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 3 },
  small: { paddingHorizontal: 6, paddingVertical: 2 },
  text: { fontSize: 11, fontWeight: '700' },
  textSmall: { fontSize: 10 },
});

// ─── File Type Badge ──────────────────────────────────────────
export function FileTypeBadge({ type, small }: { type: string; small?: boolean }) {
  const meta = FILE_TYPE_META[type] || FILE_TYPE_META.other;
  return (
    <View style={[badge.wrap, { backgroundColor: meta.bg }, small && badge.small]}>
      <Text style={[badge.text, { color: meta.color }, small && badge.textSmall]}>{meta.label}</Text>
    </View>
  );
}
const badge = StyleSheet.create({
  wrap: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  small: { paddingHorizontal: 6, paddingVertical: 2 },
  text: { fontSize: 11, fontWeight: '600' },
  textSmall: { fontSize: 10 },
});

// ─── File Card ────────────────────────────────────────────────
export function FileCard({
  file, subjectColor, onPress,
}: { file: FileRecord; subjectColor?: string; onPress?: () => void }) {
  const meta = FILE_TYPE_META[file.file_type] || FILE_TYPE_META.other;
  const isImage = file.mime_type?.startsWith('image/');
  return (
    <TouchableOpacity style={fc.card} onPress={onPress} activeOpacity={0.7}>
      <View style={[fc.iconWrap, { backgroundColor: meta.bg }]}>
        <Ionicons name={meta.icon as any} size={20} color={meta.color} />
      </View>
      <View style={fc.body}>
        <Text style={fc.name} numberOfLines={1}>{file.display_name}</Text>
        {file.summary ? <Text style={fc.summary} numberOfLines={1}>{file.summary}</Text> : null}
        <View style={fc.row}>
          {file.subject_code ? (
            <SubjectChip code={file.subject_code} color={subjectColor} small />
          ) : null}
          <FileTypeBadge type={file.file_type} small />
          <Text style={fc.date}>{format(parseISO(file.created_at), 'dd MMM')}</Text>
        </View>
      </View>
      {file.needs_review ? (
        <View style={fc.reviewDot}>
          <Ionicons name="alert-circle" size={16} color={Colors.warning} />
        </View>
      ) : null}
    </TouchableOpacity>
  );
}
const fc = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.bgCard, borderRadius: Radius.md,
    borderWidth: 1, borderColor: Colors.border,
    padding: Spacing.md, marginBottom: 8,
  },
  iconWrap: { width: 42, height: 42, borderRadius: Radius.sm, justifyContent: 'center', alignItems: 'center', marginRight: 12 },
  body: { flex: 1 },
  name: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary, marginBottom: 3 },
  summary: { fontSize: 12, color: Colors.textMuted, marginBottom: 5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  date: { fontSize: 10, color: Colors.textMuted, marginLeft: 'auto' },
  reviewDot: { marginLeft: 8 },
});

// ─── Deadline Card ────────────────────────────────────────────
const DL_TYPE_ICON: Record<string, string> = {
  submission: 'cloud-upload-outline',
  exam:       'school-outline',
  holiday:    'sunny-outline',
  event:      'star-outline',
  other:      'ellipse-outline',
};

export function DeadlineCard({
  deadline, subjectColor, onPress,
}: { deadline: any; subjectColor?: string; onPress?: () => void }) {
  const due = parseISO(deadline.due_date);
  const dueEnd = deadline.due_end_date ? parseISO(deadline.due_end_date) : null;
  const isRange = dueEnd && deadline.due_end_date !== deadline.due_date;
  const days = differenceInDays(due, new Date());
  const isOverdue = days < 0 && !deadline.is_completed;

  let urgencyColor = Colors.success;
  let urgencyBg = Colors.successLight;
  let urgencyLabel = days > 1 ? `${days}d left` : '1d left';

  if (deadline.is_completed) {
    urgencyColor = Colors.textMuted; urgencyBg = Colors.bgCard2; urgencyLabel = 'Done';
  } else if (isOverdue) {
    urgencyColor = Colors.danger; urgencyBg = Colors.dangerLight;
    urgencyLabel = `${Math.abs(days)}d ago`;
  } else if (isToday(due)) {
    urgencyColor = Colors.danger; urgencyBg = Colors.dangerLight; urgencyLabel = 'Today';
  } else if (isTomorrow(due)) {
    urgencyColor = Colors.warning; urgencyBg = Colors.warningLight; urgencyLabel = 'Tomorrow';
  } else if (days <= 3) {
    urgencyColor = Colors.warning; urgencyBg = Colors.warningLight; urgencyLabel = `${days}d`;
  }

  const accentColor = subjectColor || Colors.accent;
  const typeIcon = DL_TYPE_ICON[deadline.deadline_type || 'submission'] as any;

  return (
    <TouchableOpacity
      style={[dc.card, deadline.is_completed && dc.completed, { borderLeftColor: accentColor }]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      {/* Type icon */}
      <View style={[dc.typeIcon, { backgroundColor: accentColor + '18' }]}>
        <Ionicons name={typeIcon} size={15} color={accentColor} />
      </View>

      <View style={dc.body}>
        <Text style={[dc.label, deadline.is_completed && dc.labelDone]} numberOfLines={1}>
          {deadline.label}
        </Text>
        <View style={dc.meta}>
          {deadline.subject_code && (
            <SubjectChip code={deadline.subject_code} color={subjectColor} small />
          )}
          {isRange ? (
            <View style={dc.rangeTag}>
              <Ionicons name="calendar-outline" size={10} color={Colors.textMuted} />
              <Text style={dc.dateText}>
                {format(due, 'dd MMM')} – {format(dueEnd!, 'dd MMM')}
              </Text>
            </View>
          ) : (
            <Text style={dc.dateText}>{format(due, 'dd MMM yyyy')}</Text>
          )}
          {deadline.due_time && deadline.due_time !== '23:59:00' && (
            <Text style={dc.timeText}>{deadline.due_time.slice(0, 5)}</Text>
          )}
        </View>
      </View>

      <View style={[dc.badge, { backgroundColor: urgencyBg }]}>
        <Text style={[dc.badgeText, { color: urgencyColor }]}>{urgencyLabel}</Text>
      </View>
    </TouchableOpacity>
  );
}
const dc = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.bgCard, borderRadius: Radius.md,
    borderWidth: 1, borderColor: Colors.border, borderLeftWidth: 3,
    padding: Spacing.md, marginBottom: 8, gap: 10,
  },
  completed: { opacity: 0.4 },
  typeIcon: { width: 32, height: 32, borderRadius: 8, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  body: { flex: 1 },
  label: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary, marginBottom: 5 },
  labelDone: { textDecorationLine: 'line-through', color: Colors.textMuted },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  rangeTag: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.bgCard2, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 },
  dateText: { fontSize: 11, color: Colors.textMuted },
  timeText: { fontSize: 11, color: Colors.textMuted },
  badge: { borderRadius: Radius.sm, paddingHorizontal: 9, paddingVertical: 4, flexShrink: 0 },
  badgeText: { fontSize: 11, fontWeight: '700' },
});

// ─── Empty State ──────────────────────────────────────────────
export function EmptyState({
  icon, title, subtitle, action, actionLabel,
}: { icon: string; title: string; subtitle?: string; action?: () => void; actionLabel?: string }) {
  return (
    <View style={es.wrap}>
      <View style={es.iconWrap}>
        <Ionicons name={icon as any} size={32} color={Colors.textMuted} />
      </View>
      <Text style={es.title}>{title}</Text>
      {subtitle ? <Text style={es.sub}>{subtitle}</Text> : null}
      {action ? (
        <TouchableOpacity style={es.btn} onPress={action}>
          <Text style={es.btnText}>{actionLabel || 'Get started'}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
const es = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xxl, paddingVertical: Spacing.xxxl },
  iconWrap: { width: 72, height: 72, borderRadius: Radius.xl, backgroundColor: Colors.bgCard, borderWidth: 1, borderColor: Colors.border, justifyContent: 'center', alignItems: 'center', marginBottom: Spacing.lg },
  title: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center', marginBottom: 8 },
  sub: { fontSize: 14, color: Colors.textMuted, textAlign: 'center', lineHeight: 22 },
  btn: { marginTop: Spacing.lg, backgroundColor: Colors.accentLight, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.accentBorder, paddingHorizontal: Spacing.xl, paddingVertical: 12 },
  btnText: { fontSize: 14, fontWeight: '600', color: Colors.accent },
});

// ─── Loading Skeleton ─────────────────────────────────────────
export function Skeleton({ width, height, style }: { width?: any; height: number; style?: ViewStyle }) {
  return (
    <View style={[{ width: width || '100%', height, backgroundColor: Colors.bgCard2, borderRadius: Radius.sm }, style]} />
  );
}

// ─── Section Label ─────────────────────────────────────────────
export function SectionLabel({ text, right }: { text: string; right?: React.ReactNode }) {
  return (
    <View style={sl.row}>
      <Text style={sl.text}>{text}</Text>
      {right}
    </View>
  );
}
const sl = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, marginTop: Spacing.lg },
  text: { fontSize: 11, fontWeight: '700', color: Colors.textMuted, letterSpacing: 0.6, textTransform: 'uppercase' },
});
