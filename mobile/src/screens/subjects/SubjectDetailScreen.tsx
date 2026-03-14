import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, StyleSheet, TouchableOpacity,
  RefreshControl, ActivityIndicator, Alert, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { filesApi, deadlinesApi } from '../../services/api';
import { Colors, Spacing, Radius, FILE_TYPE_META } from '../../theme';
import { FileCard, DeadlineCard, EmptyState, SectionLabel } from '../../components/common';

const TABS = [
  { key: 'all',         label: 'All',        type: null,             icon: 'grid-outline' },
  { key: 'notes',       label: 'Notes',      type: 'notes',          icon: 'document-text-outline' },
  { key: 'assignment',  label: 'Assignments', type: 'assignment',    icon: 'clipboard-outline' },
  { key: 'lab',         label: 'Lab',        type: 'lab',            icon: 'flask-outline' },
  { key: 'other',       label: 'Other',      type: 'other',          icon: 'folder-outline' },
] as const;

type TabKey = typeof TABS[number]['key'];

export default function SubjectDetailScreen({ navigation, route }: any) {
  const { subject } = route.params;
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [files, setFiles] = useState<any[]>([]);
  const [deadlines, setDeadlines] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const fileType = TABS.find(t => t.key === activeTab)?.type ?? null;
      const [fRes, dRes] = await Promise.all([
        filesApi.list({ subject_id: subject.id, ...(fileType ? { file_type: fileType } : {}) }),
        deadlinesApi.list({ subject_code: subject.code }),
      ]);
      setFiles(fRes.data || []);
      setDeadlines(dRes.data?.deadlines || []);
    } catch (e) { console.warn(e); }
    finally { setLoading(false); setRefreshing(false); }
  }, [activeTab, subject.id]);

  useEffect(() => { setLoading(true); load(); }, [activeTab]);

  const openFile = async (file: any) => {
    try {
      const { data } = await filesApi.downloadUrl(file.id);
      await Linking.openURL(data.url);
    } catch { Alert.alert('Error', 'Could not open file.'); }
  };

  const toggleDeadline = async (dl: any) => {
    try {
      await deadlinesApi.update(dl.id, { is_completed: !dl.is_completed });
      setDeadlines(prev => prev.map(d => d.id === dl.id ? { ...d, is_completed: !d.is_completed } : d));
    } catch { Alert.alert('Error', 'Could not update deadline.'); }
  };

  const deleteFile = (file: any) => {
    Alert.alert('Delete file', `Delete "${file.display_name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          try {
            await filesApi.delete(file.id);
            setFiles(prev => prev.filter(f => f.id !== file.id));
          } catch { Alert.alert('Error', 'Delete failed.'); }
        },
      },
    ]);
  };

  const activeDeadlines = deadlines.filter(d => !d.is_completed);
  const completedDeadlines = deadlines.filter(d => d.is_completed);

  return (
    <SafeAreaView style={s.safe}>
      {/* ── Header ─────────────────────────────────────── */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={s.backBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="arrow-back" size={22} color={Colors.textSecondary} />
        </TouchableOpacity>
        <View style={[s.subjectBadge, { backgroundColor: subject.color + '22' }]}>
          <Text style={[s.subjectCode, { color: subject.color }]}>{subject.short_name}</Text>
        </View>
        <View style={s.headerMeta}>
          <Text style={s.subjectName} numberOfLines={1}>{subject.name}</Text>
          <Text style={s.subjectMeta}>
            {subject.code}
            {subject.credits ? ` · ${subject.credits} cr` : ''}
            {subject.slot_info ? ` · ${subject.slot_info}` : ''}
          </Text>
        </View>
        {/* File count badge */}
        <View style={s.fileCountBadge}>
          <Text style={s.fileCountNum}>{subject.file_count}</Text>
          <Text style={s.fileCountLabel}>files</Text>
        </View>
      </View>

      {/* ── Subject color accent bar ────────────────────── */}
      <View style={[s.accentBar, { backgroundColor: subject.color }]} />

      {/* ── Tab bar ─────────────────────────────────────── */}
      <View style={s.tabBarContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.tabBarContent}
          bounces={false}
        >
          {TABS.map(tab => {
            const isActive = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[
                  s.tabPill,
                  isActive && { backgroundColor: subject.color + '20', borderColor: subject.color },
                ]}
                onPress={() => setActiveTab(tab.key)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={tab.icon as any}
                  size={13}
                  color={isActive ? subject.color : Colors.textMuted}
                />
                <Text style={[s.tabLabel, isActive && { color: subject.color }]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* ── Content ─────────────────────────────────────── */}
      <ScrollView
        contentContainerStyle={s.scroll}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={Colors.accent} />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Deadlines — only on All tab */}
        {activeTab === 'all' && deadlines.length > 0 && (
          <>
            <SectionLabel text={`Deadlines (${activeDeadlines.length} active)`} />
            {activeDeadlines.map(dl => (
              <DeadlineCard
                key={dl.id}
                deadline={dl}
                subjectColor={subject.color}
                onPress={() => toggleDeadline(dl)}
              />
            ))}
            {completedDeadlines.length > 0 && (
              <>
                <SectionLabel text="Completed" />
                {completedDeadlines.map(dl => (
                  <DeadlineCard
                    key={dl.id}
                    deadline={dl}
                    subjectColor={subject.color}
                    onPress={() => toggleDeadline(dl)}
                  />
                ))}
              </>
            )}
          </>
        )}

        {/* Files section */}
        <SectionLabel
          text={activeTab === 'all' ? `Files (${files.length})` : TABS.find(t => t.key === activeTab)?.label ?? ''}
        />

        {loading ? (
          <View style={s.center}><ActivityIndicator color={subject.color} /></View>
        ) : files.length === 0 ? (
          <EmptyState
            icon={TABS.find(t => t.key === activeTab)?.icon ?? 'document-outline'}
            title="No files here"
            subtitle={
              activeTab === 'all'
                ? 'Upload files for this subject using the + button.'
                : `No ${TABS.find(t => t.key === activeTab)?.label.toLowerCase()} uploaded yet.`
            }
          />
        ) : (
          files.map(file => (
            <TouchableOpacity
              key={file.id}
              onLongPress={() => deleteFile(file)}
              delayLongPress={600}
            >
              <FileCard
                file={file}
                subjectColor={subject.color}
                onPress={() => openFile(file)}
              />
            </TouchableOpacity>
          ))
        )}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    gap: 10,
  },
  backBtn: { width: 34, height: 34, justifyContent: 'center', alignItems: 'center' },
  subjectBadge: {
    width: 42, height: 42, borderRadius: 10,
    justifyContent: 'center', alignItems: 'center',
    flexShrink: 0,
  },
  subjectCode: { fontSize: 13, fontWeight: '800', letterSpacing: 0.5 },
  headerMeta: { flex: 1 },
  subjectName: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  subjectMeta: { fontSize: 11, color: Colors.textMuted, marginTop: 2 },
  fileCountBadge: { alignItems: 'center', flexShrink: 0 },
  fileCountNum: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary, lineHeight: 22 },
  fileCountLabel: { fontSize: 9, color: Colors.textMuted, fontWeight: '600', letterSpacing: 0.3 },

  accentBar: { height: 2, opacity: 0.6 },

  // ── Tab bar — compact pill row ──────────────────────────────
  tabBarContainer: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  tabBarContent: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.xl,
    paddingVertical: 10,
    gap: 8,
    alignItems: 'center',
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,         // fixed compact pill — NOT Radius.full
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.bgCard,
    height: 32,               // explicit height so it never stretches
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
    lineHeight: 16,
  },

  scroll: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.sm },
  center: { paddingVertical: Spacing.xxl, alignItems: 'center' },
});
