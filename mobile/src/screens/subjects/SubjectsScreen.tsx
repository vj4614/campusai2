import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, ScrollView, StyleSheet,
  TouchableOpacity, RefreshControl, ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { subjectsApi } from '../../services/api';
import { useAppStore } from '../../store';
import { Colors, Spacing, Radius, FILE_TYPE_META } from '../../theme';
import { EmptyState } from '../../components/common';

export default function SubjectsScreen() {
  const navigation = useNavigation<any>();
  const { subjects, setSubjects } = useAppStore();
  const [loading, setLoading] = useState(subjects.length === 0);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await subjectsApi.list();
      setSubjects(data.subjects || []);
    } catch (e) { console.warn(e); }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  useEffect(() => { if (subjects.length === 0) load(); }, []);

  const totalFiles = subjects.reduce((sum, s) => sum + (s.file_count || 0), 0);

  if (loading) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.center}><ActivityIndicator color={Colors.accent} size="large" /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.safe}>
      {/* ── Header ──────────────────────────────────── */}
      <View style={s.header}>
        <View>
          <Text style={s.title}>Subjects</Text>
          <Text style={s.sub}>{subjects.length} subjects · {totalFiles} files total</Text>
        </View>
      </View>

      {/* ── Subject color bar (mini overview) ─────── */}
      {subjects.length > 0 && (
        <View style={s.colorBar}>
          {subjects.map(sub => (
            <View
              key={sub.id}
              style={[s.colorBarSegment, { backgroundColor: sub.color, flex: Math.max(sub.file_count, 1) }]}
            />
          ))}
        </View>
      )}

      <ScrollView
        contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={Colors.accent} />}
        showsVerticalScrollIndicator={false}
      >
        {subjects.length === 0 ? (
          <EmptyState
            icon="library-outline"
            title="No subjects yet"
            subtitle="Go through onboarding to add your semester subjects."
          />
        ) : (
          subjects.map((sub, index) => {
            // File count progress (relative to most-files subject)
            const maxFiles = Math.max(...subjects.map(s => s.file_count || 0), 1);
            const progress = (sub.file_count || 0) / maxFiles;

            return (
              <TouchableOpacity
                key={sub.id}
                style={s.card}
                onPress={() => navigation.navigate('SubjectDetail', { subject: sub })}
                activeOpacity={0.72}
              >
                {/* Left accent */}
                <View style={[s.accentLine, { backgroundColor: sub.color }]} />

                {/* Badge */}
                <View style={[s.badge, { backgroundColor: sub.color + '1a' }]}>
                  <Text style={[s.badgeCode, { color: sub.color }]}>{sub.short_name}</Text>
                </View>

                {/* Info */}
                <View style={s.info}>
                  <Text style={s.subjectName} numberOfLines={1}>{sub.name}</Text>
                  <View style={s.metaRow}>
                    <Text style={s.metaText}>{sub.code}</Text>
                    {sub.credits ? (
                      <View style={s.metaTag}>
                        <Text style={s.metaTagText}>{sub.credits} cr</Text>
                      </View>
                    ) : null}
                    {sub.slot_info ? (
                      <Text style={s.metaText} numberOfLines={1}>{sub.slot_info}</Text>
                    ) : null}
                  </View>
                  {/* Progress bar */}
                  <View style={s.progressTrack}>
                    <View style={[s.progressFill, { width: `${progress * 100}%` as any, backgroundColor: sub.color }]} />
                  </View>
                </View>

                {/* File count */}
                <View style={s.fileCount}>
                  <Text style={[s.fileNum, { color: sub.color }]}>{sub.file_count}</Text>
                  <Text style={s.fileLabel}>files</Text>
                </View>

                <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
              </TouchableOpacity>
            );
          })
        )}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.bg },
  scroll: { paddingHorizontal: Spacing.xl, paddingTop: Spacing.sm },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  header: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.lg, paddingBottom: Spacing.sm,
  },
  title: { fontSize: 26, fontWeight: '800', color: Colors.textPrimary, letterSpacing: -0.5 },
  sub: { fontSize: 12, color: Colors.textMuted, marginTop: 3 },

  // Color bar overview
  colorBar: {
    flexDirection: 'row', height: 3, marginHorizontal: Spacing.xl,
    borderRadius: 2, overflow: 'hidden', marginBottom: Spacing.md, gap: 2,
  },
  colorBarSegment: { height: '100%', borderRadius: 2 },

  card: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: Colors.bgCard, borderRadius: Radius.lg,
    borderWidth: 1, borderColor: Colors.border,
    marginBottom: 10, overflow: 'hidden',
    paddingRight: Spacing.md, paddingVertical: Spacing.md,
    gap: 10,
  },
  accentLine: { width: 3, alignSelf: 'stretch', borderRadius: 0 },
  badge: {
    width: 48, height: 48, borderRadius: 10,
    justifyContent: 'center', alignItems: 'center', flexShrink: 0,
  },
  badgeCode: { fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
  info: { flex: 1 },
  subjectName: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' },
  metaText: { fontSize: 11, color: Colors.textMuted },
  metaTag: { backgroundColor: Colors.bgCard2, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  metaTagText: { fontSize: 10, color: Colors.textMuted, fontWeight: '600' },
  progressTrack: { height: 3, backgroundColor: Colors.border, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 2 },
  fileCount: { alignItems: 'center', flexShrink: 0, minWidth: 36 },
  fileNum: { fontSize: 20, fontWeight: '800', lineHeight: 22 },
  fileLabel: { fontSize: 9, color: Colors.textMuted, fontWeight: '600' },
});
