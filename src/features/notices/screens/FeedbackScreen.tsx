import React, { useState } from 'react';
import { View, Pressable, Alert } from 'react-native';
import { AppText as Text } from '../../../components/AppText';
import { Send, MessageSquare, ThumbsUp, ThumbsDown } from 'lucide-react-native';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';
import { AppShell } from '../../../components/common/AppShell';
import { AppCard } from '../../../components/common/AppCard';
import { AppInput } from '../../../components/common/AppInput';
import { AppButton } from '../../../components/common/AppButton';
import { useTranslation } from '../../../context/LanguageContext';
import { profileApi } from '../../../api/profile';
import { getApiErrorMessage } from '../../../api/client';

type FeedbackType = 'positive' | 'negative';
const MESSAGE_MAX = 1000; // Same limit as the PWA form

export const FeedbackScreen: React.FC<{ navigation: any }> = ({ navigation }) => {
    const { t } = useTranslation();
    const { theme } = useUnistyles();
    const styles = stylesheet;

    const [type, setType] = useState<FeedbackType>('positive');
    const [message, setMessage] = useState('');
    const [recommendation, setRecommendation] = useState('');
    const [messageError, setMessageError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const handleSubmit = async () => {
        const trimmed = message.trim();
        if (!trimmed) {
            setMessageError(t('feedback_message_required', 'Please enter your feedback message'));
            return;
        }
        if (trimmed.length > MESSAGE_MAX) {
            setMessageError(t('message_max_length', 'Message cannot exceed {{max}} characters', { max: MESSAGE_MAX }));
            return;
        }
        setMessageError(null);

        setIsSubmitting(true);
        try {
            await profileApi.submitCompanyFeedback({
                type,
                message: trimmed,
                recommendation: recommendation.trim() || undefined,
            });
            Alert.alert(
                t('feedback_submitted', 'Feedback Submitted!'),
                t('feedback_submitted_desc', 'Thank you for your valuable feedback. HR management will review it shortly.'),
                [{ text: t('ok', 'OK'), onPress: () => navigation.goBack() }]
            );
        } catch (err: any) {
            Alert.alert(
                t('error', 'Error'),
                getApiErrorMessage(err, t('submit_feedback_failed', 'Failed to submit feedback. Please try again.'))
            );
        } finally {
            setIsSubmitting(false);
        }
    };

    const typeOption = (value: FeedbackType, label: string, Icon: typeof ThumbsUp) => {
        const selected = type === value;
        const tone = value === 'positive' ? 'success' : 'danger';
        return (
            <Pressable
                key={value}
                onPress={() => setType(value)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={label}
                style={({ pressed }: { pressed: boolean }) => [
                    styles.typeOption,
                    selected && {
                        backgroundColor: theme.colors.status[`${tone}Subtle`],
                        borderColor: theme.colors.status[`${tone}Border`],
                    },
                    pressed && { opacity: 0.8 },
                ]}
            >
                <Icon size={20} color={selected ? theme.colors.statusText[tone] : theme.colors.textSecondary} />
                <Text variant="label" style={{ color: selected ? theme.colors.statusText[tone] : theme.colors.textSecondary }}>
                    {label}
                </Text>
            </Pressable>
        );
    };

    return (
        <AppShell title={t('company_feedback', 'Company Feedback')} onBack={() => navigation.goBack()}>
            <AppCard variant="surface" style={styles.card}>
                <View style={styles.headerInfoRow}>
                    <View style={styles.iconBadge}>
                        <MessageSquare color={theme.colors.statusText.info} size={20} />
                    </View>
                    <View style={styles.headerTextWrapper}>
                        <Text variant="h3">{t('your_voice_matters', 'Your Voice Matters')}</Text>
                        <Text variant="bodySmall" color="secondary">
                            {t('feedback_anonymous_desc', 'Your feedback is completely anonymous and helps us improve.')}
                        </Text>
                    </View>
                </View>

                <Text variant="label" style={styles.question}>
                    {t('categorize_feedback', 'How would you categorize your feedback?')}
                </Text>
                <View style={styles.typeRow} accessibilityRole="radiogroup">
                    {typeOption('positive', t('positive', 'Positive'), ThumbsUp)}
                    {typeOption('negative', t('negative', 'Negative'), ThumbsDown)}
                </View>

                <AppInput
                    label={t('feedback_message', 'Feedback Message')}
                    value={message}
                    onChangeText={(text) => {
                        setMessage(text);
                        if (messageError) setMessageError(null);
                    }}
                    placeholder={t('feedback_placeholder', "Tell us what's on your mind...")}
                    multiline
                    numberOfLines={5}
                    error={messageError}
                    helperText={`${message.trim().length}/${MESSAGE_MAX}`}
                />

                <AppInput
                    label={t('recommendation', 'Recommendation')}
                    value={recommendation}
                    onChangeText={setRecommendation}
                    placeholder={t('recommendation_placeholder', "Any suggestions for improvement? We'd love to hear your ideas.")}
                    multiline
                    numberOfLines={3}
                />

                <View style={styles.submitWrapper}>
                    <AppButton
                        title={t('submit_feedback', 'Submit Feedback')}
                        onPress={handleSubmit}
                        loading={isSubmitting}
                        icon={<Send color={theme.colors.onSolid} size={18} />}
                    />
                </View>
            </AppCard>
        </AppShell>
    );
};

const stylesheet = StyleSheet.create((theme) => ({
    card: {
        marginTop: theme.spacing.xs,
    },
    headerInfoRow: {
        flexDirection: 'row',
        gap: theme.spacing.md,
        alignItems: 'center',
        marginBottom: theme.spacing.xl,
    },
    iconBadge: {
        width: 44,
        height: 44,
        borderRadius: theme.borderRadius.md,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: theme.colors.status.infoSubtle,
    },
    headerTextWrapper: {
        flex: 1,
    },
    question: {
        marginBottom: theme.spacing.sm,
    },
    typeRow: {
        flexDirection: 'row',
        gap: theme.spacing.md,
        marginBottom: theme.spacing.lg,
    },
    typeOption: {
        flex: 1,
        minHeight: theme.sizes.touchTargetMin,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: theme.spacing.sm,
        paddingVertical: theme.spacing.md,
        borderRadius: theme.borderRadius.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface,
    },
    submitWrapper: {
        marginTop: theme.spacing.xs,
    },
}));
