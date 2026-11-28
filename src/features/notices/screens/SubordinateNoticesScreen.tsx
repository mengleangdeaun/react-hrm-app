import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
    View,
    ScrollView,
    Pressable,
    RefreshControl,
    Alert,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { startOfWeek, endOfWeek, startOfMonth, subWeeks } from 'date-fns';
import * as Haptics from 'expo-haptics';
import { AppText as Text } from '../../../components/AppText';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { noticeApi, Subordinate, SubordinateNotice } from '../../../api/notice';
import { NativeDatePickerField } from '../../../components/common/NativeDatePickerField';
import { ListSkeleton } from '../../../components/common/Skeletons';
import { EmptyState } from '../../../components/common/EmptyState';
import { AppBottomSheet } from '../../../components/common/AppBottomSheet';
import { AppCard } from '../../../components/common/AppCard';
import { AppButton } from '../../../components/common/AppButton';
import { AppInput } from '../../../components/common/AppInput';
import { queryKeys } from '../../../api/queryKeys';
import {
    Plus,
    Award,
    AlertCircle,
    TrendingUp,
    Calendar,
    FileText,
    Search,
} from 'lucide-react-native';
import { format, formatDateDisplay } from '../../../utils/dateTime';

import { useTranslation } from '../../../context/LanguageContext';
import { HeaderIconButton } from '../../../components/common/AppHeader';
import { AppShell } from '../../../components/common/AppShell';

const PAGE_SIZE = 15; // Same page size as the PWA
type DateRangeId = 'all' | 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month';

/** `start_date`/`end_date` (yyyy-MM-dd) for a preset, weeks starting Monday like the PWA. */
function rangeFor(id: DateRangeId): { start_date?: string; end_date?: string } {
    const day = (d: Date) => format(d, 'yyyy-MM-dd');
    const now = new Date();
    switch (id) {
        case 'today':
            return { start_date: day(now), end_date: day(now) };
        case 'yesterday': {
            const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
            return { start_date: day(y), end_date: day(y) };
        }
        case 'this_week':
            return { start_date: day(startOfWeek(now, { weekStartsOn: 1 })), end_date: day(now) };
        case 'last_week': {
            const lastWeek = subWeeks(now, 1);
            return {
                start_date: day(startOfWeek(lastWeek, { weekStartsOn: 1 })),
                end_date: day(endOfWeek(lastWeek, { weekStartsOn: 1 })),
            };
        }
        case 'this_month':
            return { start_date: day(startOfMonth(now)), end_date: day(now) };
        default:
            return {};
    }
}

export const SubordinateNoticesScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
    const { t } = useTranslation();
    const { theme } = useUnistyles();
    const styles = stylesheet;

    const CATEGORY_FILTERS = [
        { id: 'all', label: t('all_notices', 'All Notices') },
        { id: 'positive', label: t('positive', 'Positive') },
        { id: 'negative', label: t('warnings', 'Warnings') },
        { id: 'progress', label: t('progress', 'Progress') },
    ];

    const queryClient = useQueryClient();

    const [selectedSubordinateId, setSelectedSubordinateId] = useState<number | null>(null);
    const [selectedCategory, setSelectedCategory] = useState<string>('all');
    const [dateRange, setDateRange] = useState<DateRangeId>('all');
    const [searchText, setSearchText] = useState('');
    const [search, setSearch] = useState('');

    // Query the server once typing pauses, not on every keystroke
    useEffect(() => {
        const id = setTimeout(() => setSearch(searchText.trim()), 400);
        return () => clearTimeout(id);
    }, [searchText]);

    const DATE_RANGES: { id: DateRangeId; label: string }[] = [
        { id: 'all', label: t('all', 'All') },
        { id: 'today', label: t('today', 'Today') },
        { id: 'yesterday', label: t('yesterday', 'Yesterday') },
        { id: 'this_week', label: t('this_week', 'This Week') },
        { id: 'last_week', label: t('last_week', 'Last Week') },
        { id: 'this_month', label: t('this_month', 'This Month') },
    ];

    // Create Notice Modal State
    const [createModalVisible, setCreateModalVisible] = useState<boolean>(false);
    const [formSubordinateId, setFormSubordinateId] = useState<number | null>(null);
    const [formType, setFormType] = useState<'positive' | 'negative' | 'progress'>('positive');
    const [formDate, setFormDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
    const [formComment, setFormComment] = useState<string>('');

    // 1. Fetch Subordinates
    const { data: subordinates = [] } = useQuery<Subordinate[]>({
        queryKey: queryKeys.notifications.subordinates,
        queryFn: async () => {
            const res = await noticeApi.getSubordinates();
            return Array.isArray(res) ? res : Array.isArray(res?.data) ? res.data : [];
        },
    });

    // 2. Fetch Notices Feed, a page at a time (the server returns 10 per page unless asked)
    const {
        data,
        isLoading,
        isRefetching,
        isFetchingNextPage,
        hasNextPage,
        fetchNextPage,
        refetch,
    } = useInfiniteQuery({
        queryKey: [
            ...queryKeys.notifications.subordinateNotices(selectedSubordinateId ?? undefined, selectedCategory),
            dateRange,
            search,
        ],
        queryFn: async ({ pageParam }) => {
            const params: any = { page: pageParam, per_page: PAGE_SIZE, ...rangeFor(dateRange) };
            if (selectedSubordinateId) params.employee_id = selectedSubordinateId;
            if (selectedCategory !== 'all') params.type = selectedCategory;
            if (search) params.search = search;

            const res = await noticeApi.getNotices(params);
            const items: SubordinateNotice[] = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
            return {
                items,
                page: pageParam,
                lastPage: Number(res?.meta?.last_page ?? pageParam),
                total: Number(res?.meta?.total ?? res?.metrics?.total ?? items.length),
            };
        },
        initialPageParam: 1,
        getNextPageParam: (last) => (last.page < last.lastPage ? last.page + 1 : undefined),
    });

    const notices = useMemo(() => data?.pages.flatMap((p) => p.items) ?? [], [data]);
    const totalCount = data?.pages[0]?.total ?? 0;

    const onEndReached = useCallback(() => {
        if (hasNextPage && !isFetchingNextPage) fetchNextPage();
    }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

    // 3. Create Notice Mutation
    const createMutation = useMutation({
        mutationFn: noticeApi.createNotice,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['subordinateNotices'] });
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            Alert.alert(
                t('notice_recorded', 'Notice Recorded'),
                t('notice_logged_desc', 'Subordinate notice logged successfully.')
            );
            setCreateModalVisible(false);
            setFormComment('');
        },
        onError: (err: any) => {
            const msg = err?.response?.data?.message || err?.message || t('fail_record_notice', 'Failed to record notice.');
            Alert.alert(t('error', 'Error'), msg);
        },
    });

    const onRefresh = async () => {
        await Promise.all([
            refetch(),
            queryClient.invalidateQueries({ queryKey: queryKeys.notifications.subordinates }),
        ]);
    };

    const handleCreateNotice = () => {
        if (!formSubordinateId) {
            Alert.alert(t('required', 'Required'), t('select_subordinate_member', 'Please select a subordinate team member.'));
            return;
        }
        if (!formComment.trim()) {
            Alert.alert(t('required', 'Required'), t('provide_notice_comments', 'Please provide detailed notice comments.'));
            return;
        }

        createMutation.mutate({
            employee_id: formSubordinateId,
            type: formType,
            notice_date: formDate,
            comment: formComment.trim(),
        });
    };

    const getTypeStyle = (type: string) => {
        switch (type) {
            case 'positive':
                return {
                    bg: theme.colors.status.successSubtle,
                    border: theme.colors.status.successBorder,
                    color: theme.colors.status.success,
                    label: t('positive_conduct', 'POSITIVE CONDUCT'),
                    Icon: Award,
                };
            case 'negative':
                return {
                    bg: theme.colors.status.dangerSubtle,
                    border: theme.colors.status.dangerBorder,
                    color: theme.colors.status.danger,
                    label: t('warning_notice', 'WARNING / NOTICE'),
                    Icon: AlertCircle,
                };
            default:
                return {
                    bg: theme.colors.status.infoSubtle,
                    border: theme.colors.status.infoBorder,
                    color: theme.colors.status.info,
                    label: t('progress_milestone', 'PROGRESS / MILESTONE'),
                    Icon: TrendingUp,
                };
        }
    };

    const renderNoticeItem = useCallback(
        ({ item }: { item: SubordinateNotice }) => {
            const typeObj = getTypeStyle(item.type);
            const TypeIcon = typeObj.Icon;
            const employeeName = item.employee?.full_name || t('subordinate', 'Subordinate');
            const creatorName = item.creator?.full_name || t('manager', 'Manager');

            return (
                <AppCard style={styles.noticeCard}>
                    <View style={styles.cardHeader}>
                        <View style={styles.userGroup}>
                            <View style={styles.userAvatar}>
                                <Text style={styles.userAvatarText}>
                                    {employeeName.charAt(0).toUpperCase()}
                                </Text>
                            </View>
                            <View style={styles.userTextGroup}>
                                <Text style={styles.userName}>{employeeName}</Text>
                                <Text style={styles.userCode}>{item.employee?.employee_id || ''}</Text>
                            </View>
                        </View>

                        <View
                            style={[
                                styles.typeBadge,
                                { backgroundColor: typeObj.bg, borderColor: typeObj.border },
                            ]}
                        >
                            <TypeIcon color={typeObj.color} size={12} />
                            <Text style={[styles.typeBadgeText, { color: typeObj.color }]}>
                                {typeObj.label}
                            </Text>
                        </View>
                    </View>

                    <Text style={styles.commentText}>{item.comment}</Text>

                    <View style={styles.cardFooter}>
                        <Text style={styles.creatorText}>{t('logged_by', 'Logged by')} {creatorName}</Text>
                        <View style={styles.dateGroup}>
                            <Calendar color={theme.colors.textSecondary} size={12} />
                            <Text style={styles.dateText}>{formatDateDisplay(item.notice_date || item.created_at, 'standard', 'Recent')}</Text>
                        </View>
                    </View>
                </AppCard>
            );
        },
        [theme, styles, t]
    );

    const keyExtractor = useCallback((item: SubordinateNotice) => String(item.id), []);

    const listHeader = (
        <View>
            <AppInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder={t('search_subordinates', 'Search personnel name...')}
                icon={<Search color={theme.colors.textSecondary} size={18} />}
                autoCorrect={false}
            />

            {/* Date range presets */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryBar}>
                {DATE_RANGES.map((range) => (
                    <Pressable
                        key={range.id}
                        style={({ pressed }: { pressed: boolean }) => [
                            styles.categoryChip,
                            dateRange === range.id && styles.categoryChipActive,
                            pressed && { opacity: 0.8 },
                        ]}
                        onPress={() => setDateRange(range.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: dateRange === range.id }}
                    >
                        <Text
                            style={[
                                styles.categoryChipText,
                                dateRange === range.id && styles.categoryChipTextActive,
                            ]}
                        >
                            {range.label}
                        </Text>
                    </Pressable>
                ))}
            </ScrollView>

            {/* Horizontal Subordinates Selector */}
            {subordinates.length > 0 && (
                <View style={styles.subordinateSection}>
                    <Text style={styles.sectionLabel}>{t('team_members_count', `Team Members (${subordinates.length})`)}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.subordinateCarousel}>
                        <Pressable
                            style={({ pressed }: { pressed: boolean }) => [
                                styles.subordinateChip,
                                selectedSubordinateId === null && styles.subordinateChipSelected,
                                pressed && { opacity: 0.8, transform: [{ scale: 0.96 }] },
                            ]}
                            onPress={() => setSelectedSubordinateId(null)}
                            accessibilityRole="button"
                        >
                            <Text
                                style={[
                                    styles.subordinateChipText,
                                    selectedSubordinateId === null && styles.subordinateChipTextSelected,
                                ]}
                            >
                                {t('all_subordinates', 'All Subordinates')}
                            </Text>
                        </Pressable>

                        {subordinates.map((sub) => {
                            const isSelected = selectedSubordinateId === sub.id;
                            return (
                                <Pressable
                                    key={sub.id}
                                    style={({ pressed }: { pressed: boolean }) => [
                                        styles.subordinateChip,
                                        isSelected && styles.subordinateChipSelected,
                                        pressed && { opacity: 0.8, transform: [{ scale: 0.96 }] },
                                    ]}
                                    onPress={() => setSelectedSubordinateId(sub.id)}
                                    accessibilityRole="button"
                                >
                                    <Text
                                        style={[
                                            styles.subordinateChipText,
                                            isSelected && styles.subordinateChipTextSelected,
                                        ]}
                                    >
                                        {sub.full_name}
                                    </Text>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                </View>
            )}

            {/* Category Filters */}
            <View style={styles.categoryBar}>
                {CATEGORY_FILTERS.map((cat) => (
                    <Pressable
                        key={cat.id}
                        style={({ pressed }: { pressed: boolean }) => [
                            styles.categoryChip,
                            selectedCategory === cat.id && styles.categoryChipActive,
                            pressed && { opacity: 0.8, transform: [{ scale: 0.96 }] },
                        ]}
                        onPress={() => setSelectedCategory(cat.id)}
                        accessibilityRole="button"
                    >
                        <Text
                            style={[
                                styles.categoryChipText,
                                selectedCategory === cat.id && styles.categoryChipTextActive,
                            ]}
                        >
                            {cat.label}
                        </Text>
                    </Pressable>
                ))}
            </View>

            {!isLoading && notices.length > 0 && (
                <Text variant="caption" color="secondary" style={styles.totalText}>
                    {t('notices_total', '{{count}} notices', { count: totalCount })}
                </Text>
            )}
        </View>
    );

    const emptyComponent = useCallback(() => {
        if (isLoading) {
            return <ListSkeleton count={3} />;
        }
        return (
            <EmptyState
                icon={<FileText color={theme.colors.textSecondary} size={36} />}
                title={t('no_team_notices', 'No Team Notices Recorded')}
                description={t('no_team_notices_desc', 'No behavioral or progress notices found for this selection.')}
                actionTitle={t('log_notice', 'Log New Notice')}
                onAction={() => setCreateModalVisible(true)}
            />
        );
    }, [isLoading, theme, t]);

    const headerRight = (
        <HeaderIconButton
            icon={<Plus color={theme.colors.brand} size={20} />}
            onPress={() => {
                if (subordinates.length > 0 && !formSubordinateId) {
                    setFormSubordinateId(subordinates[0].id);
                }
                setCreateModalVisible(true);
            }}
            accessibilityLabel="Create notice"
        />
    );

    return (
        <AppShell
            title={t('team_subordinate_notices', 'Team Subordinate Notices')}
            onBack={() => navigation.goBack()}
            headerRight={headerRight}
            scrollable={false}
        >
            <View style={{ flex: 1 }}>
                <FlashList
                    data={isLoading ? [] : notices}
                    renderItem={renderNoticeItem}
                    keyExtractor={keyExtractor}
                    ListHeaderComponent={listHeader}
                    ListEmptyComponent={emptyComponent}
                    ListFooterComponent={isFetchingNextPage ? <ListSkeleton count={1} /> : null}
                    onEndReached={onEndReached}
                    onEndReachedThreshold={0.5}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{ paddingBottom: 24 }}
                    refreshControl={
                        <RefreshControl
                            refreshing={isRefetching && !isFetchingNextPage}
                            onRefresh={onRefresh}
                            tintColor={theme.colors.brand}
                        />
                    }
                />
            </View>

            {/* Log New Notice Modal */}
            <AppBottomSheet
                visible={createModalVisible}
                onClose={() => setCreateModalVisible(false)}
                title={t('log_subordinate_notice', 'Log Subordinate Notice')}
                footer={
                    <AppButton
                        title={t('record_subordinate_notice', 'Record Subordinate Notice')}
                        onPress={handleCreateNotice}
                        loading={createMutation.isPending}
                        fullWidth
                    />
                }
            >
                {/* Select Subordinate */}
                <Text style={styles.inputLabel}>{t('target_team_member', 'Target Team Member')}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.subPickerRow}>
                    {subordinates.map((sub) => {
                        const isSelected = formSubordinateId === sub.id;
                        return (
                            <Pressable
                                key={sub.id}
                                style={({ pressed }: { pressed: boolean }) => [
                                    styles.subPickerChip,
                                    isSelected && styles.subPickerChipSelected,
                                    pressed && { opacity: 0.8, transform: [{ scale: 0.96 }] },
                                ]}
                                onPress={() => setFormSubordinateId(sub.id)}
                                accessibilityRole="button"
                            >
                                <Text
                                    style={[
                                        styles.subPickerText,
                                        isSelected && styles.subPickerTextSelected,
                                    ]}
                                >
                                    {sub.full_name}
                                </Text>
                            </Pressable>
                        );
                    })}
                </ScrollView>

                {/* Select Type */}
                <Text style={styles.inputLabel}>{t('notice_type', 'Notice Type')}</Text>
                <View style={styles.typeSelectorRow}>
                    {(['positive', 'negative', 'progress'] as const).map((tType) => {
                        const isSelected = formType === tType;
                        return (
                            <Pressable
                                key={tType}
                                style={({ pressed }: { pressed: boolean }) => [
                                    styles.typeOption,
                                    isSelected && styles.typeOptionSelected,
                                    pressed && { opacity: 0.8, transform: [{ scale: 0.96 }] },
                                ]}
                                onPress={() => setFormType(tType)}
                                accessibilityRole="button"
                            >
                                <Text
                                    style={[
                                        styles.typeOptionText,
                                        isSelected && styles.typeOptionTextSelected,
                                    ]}
                                >
                                    {tType.toUpperCase()}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>

                {/* Incident / Notice Date */}
                <NativeDatePickerField
                    label={t('notice_incident_date', 'Notice / Incident Date')}
                    value={formDate}
                    onChange={setFormDate}
                />

                {/* Notice Comment */}
                <AppInput
                    label={t('notice_details_comments', 'Notice Details / Comments')}
                    value={formComment}
                    onChangeText={setFormComment}
                    placeholder={t('describe_notice_placeholder', 'Describe employee feedback, praise, or warning details...')}
                    multiline
                    numberOfLines={4}
                />
            </AppBottomSheet>
        </AppShell>
    );
};

const stylesheet = StyleSheet.create((theme) => ({
    safeArea: {
        flex: 1,
        backgroundColor: theme.colors.background,
    },
    topBar: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: theme.spacing.md + 4,
        paddingVertical: theme.spacing.md,
    },
    iconCircle: {
        width: 40,
        height: 40,
        borderRadius: theme.borderRadius.md,
        backgroundColor: theme.colors.surfaceSubtle,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: theme.colors.border,
    },
    headerTitle: {
        color: theme.colors.textPrimary,
        fontSize: 18,
        fontWeight: '700',
    },
    addBtn: {
        width: 40,
        height: 40,
        borderRadius: theme.borderRadius.md,
        backgroundColor: theme.colors.primary,
        justifyContent: 'center',
        alignItems: 'center',
        ...theme.shadows.sm,
    },
    container: {
        flex: 1,
    },
    scrollContent: {
        flexGrow: 1,
        paddingHorizontal: theme.spacing.md + 4,
        paddingBottom: theme.spacing.lg,
    },
    subordinateSection: {
        marginBottom: theme.spacing.md,
    },
    sectionLabel: {
        fontSize: 12,
        fontWeight: '700',
        color: theme.colors.textSecondary,
        textTransform: 'uppercase',
        marginBottom: theme.spacing.xs,
    },
    subordinateCarousel: {
        flexDirection: 'row',
    },
    subordinateChip: {
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.xs + 4,
        borderRadius: theme.borderRadius.md,
        backgroundColor: theme.colors.surfaceSubtle,
        borderWidth: 1,
        borderColor: theme.colors.border,
        marginRight: theme.spacing.xs + 2,
    },
    subordinateChipSelected: {
        backgroundColor: theme.colors.primary,
        borderColor: theme.colors.primary,
    },
    subordinateChipText: {
        fontSize: 12,
        fontWeight: '600',
        color: theme.colors.textSecondary,
    },
    subordinateChipTextSelected: {
        color: theme.colors.onSolid,
        fontWeight: '700',
    },
    categoryBar: {
        flexDirection: 'row',
        gap: theme.spacing.xs + 2,
        marginBottom: theme.spacing.md,
    },
    totalText: {
        marginBottom: theme.spacing.sm,
    },
    categoryChip: {
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.xs + 2,
        borderRadius: theme.borderRadius.md,
        backgroundColor: theme.colors.surfaceSubtle,
        borderWidth: 1,
        borderColor: theme.colors.border,
    },
    categoryChipActive: {
        backgroundColor: theme.colors.primary,
        borderColor: theme.colors.primary,
    },
    categoryChipText: {
        fontSize: 12,
        fontWeight: '600',
        color: theme.colors.textSecondary,
    },
    categoryChipTextActive: {
        color: theme.colors.onSolid,
    },
    loadingContainer: {
        paddingVertical: theme.spacing.xxl,
        alignItems: 'center',
    },
    emptyCard: {
        backgroundColor: theme.colors.surface,
        borderRadius: theme.borderRadius.lg,
        padding: theme.spacing.cardPadding,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: theme.colors.border,
    },
    emptyTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: theme.colors.textPrimary,
        marginTop: theme.spacing.md,
    },
    emptySub: {
        fontSize: 12,
        color: theme.colors.textSecondary,
        marginTop: 2,
    },
    noticeCard: {
        backgroundColor: theme.colors.surface,
        borderRadius: theme.borderRadius.lg,
        padding: theme.spacing.cardPadding,
        marginBottom: theme.spacing.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        ...theme.shadows.sm,
    },
    cardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: theme.spacing.sm,
    },
    userGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
        marginRight: theme.spacing.xs,
    },
    userAvatar: {
        width: 36,
        height: 36,
        borderRadius: theme.borderRadius.md,
        backgroundColor: theme.colors.primary,
        justifyContent: 'center',
        alignItems: 'center',
    },
    userAvatarText: {
        fontSize: 15,
        fontWeight: '800',
        color: theme.colors.onSolid,
    },
    userTextGroup: {
        marginLeft: theme.spacing.sm,
    },
    userName: {
        fontSize: 14,
        fontWeight: '700',
        color: theme.colors.textPrimary,
    },
    userCode: {
        fontSize: 11,
        color: theme.colors.textSecondary,
    },
    typeBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: theme.spacing.sm,
        paddingVertical: theme.spacing.xs,
        borderRadius: theme.borderRadius.full,
        borderWidth: 1,
    },
    typeBadgeText: {
        fontSize: 10,
        fontWeight: '800',
        marginLeft: 4,
    },
    commentText: {
        fontSize: 13,
        color: theme.colors.textPrimary,
        lineHeight: 19,
        marginBottom: theme.spacing.sm + 2,
    },
    cardFooter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: theme.spacing.xs + 2,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
    },
    creatorText: {
        fontSize: 11,
        color: theme.colors.textSecondary,
        fontWeight: '600',
    },
    dateGroup: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    dateText: {
        fontSize: 11,
        color: theme.colors.textSecondary,
        marginLeft: 4,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    modalSheet: {
        backgroundColor: theme.colors.surface,
        borderTopLeftRadius: theme.borderRadius.lg + 4,
        borderTopRightRadius: theme.borderRadius.lg + 4,
        padding: theme.spacing.lg,
        maxHeight: '85%',
    },
    modalScrollContent: {
        paddingBottom: theme.spacing.md,
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: theme.spacing.md,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: theme.colors.textPrimary,
    },
    inputLabel: {
        fontSize: 12,
        fontWeight: '700',
        color: theme.colors.textSecondary,
        textTransform: 'uppercase',
        marginBottom: theme.spacing.xs,
        marginTop: theme.spacing.sm,
    },
    subPickerRow: {
        flexDirection: 'row',
        marginBottom: theme.spacing.xs,
    },
    subPickerChip: {
        paddingHorizontal: theme.spacing.md,
        paddingVertical: theme.spacing.xs + 2,
        borderRadius: theme.borderRadius.md,
        backgroundColor: theme.colors.surfaceSubtle,
        borderWidth: 1,
        borderColor: theme.colors.border,
        marginRight: theme.spacing.xs + 2,
    },
    subPickerChipSelected: {
        backgroundColor: theme.colors.primary,
        borderColor: theme.colors.primary,
    },
    subPickerText: {
        fontSize: 12,
        color: theme.colors.textSecondary,
    },
    subPickerTextSelected: {
        color: theme.colors.onSolid,
        fontWeight: '700',
    },
    typeSelectorRow: {
        flexDirection: 'row',
        gap: theme.spacing.sm,
        marginBottom: theme.spacing.xs,
    },
    typeOption: {
        flex: 1,
        paddingVertical: theme.spacing.xs + 4,
        alignItems: 'center',
        backgroundColor: theme.colors.surfaceSubtle,
        borderRadius: theme.borderRadius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
    },
    typeOptionSelected: {
        backgroundColor: theme.colors.primary,
        borderColor: theme.colors.primary,
    },
    typeOptionText: {
        fontSize: 11,
        fontWeight: '700',
        color: theme.colors.textSecondary,
    },
    typeOptionTextSelected: {
        color: theme.colors.onSolid,
    },
    textArea: {
        backgroundColor: theme.colors.surfaceSubtle,
        borderRadius: theme.borderRadius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        color: theme.colors.textPrimary,
        padding: theme.spacing.md,
        height: 100,
        textAlignVertical: 'top',
        marginBottom: theme.spacing.lg,
    },
    submitBtn: {
        backgroundColor: theme.colors.primary,
        height: 52,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
        width: '100%',
    },
    submitBtnText: {
        color: theme.colors.onSolid,
        fontWeight: '700',
        fontSize: 15,
    },
}));
