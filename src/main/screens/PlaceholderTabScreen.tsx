import { StyleSheet, Text, View } from 'react-native';

import { SectionCard } from '../components/SectionCard';
import { theme } from '../styles/theme';

type PlaceholderTabScreenProps = {
  title: string;
  summary: string;
};

/**
 * 아직 상세 기능을 만들지 않은 탭에 임시 안내를 보여주는 화면이다.
 */
export function PlaceholderTabScreen({ title, summary }: PlaceholderTabScreenProps) {
  return (
    <View style={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        {title}
      </Text>
      <SectionCard style={styles.panel}>
        <Text style={styles.summary}>{summary}</Text>
      </SectionCard>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: theme.layout.sectionGap,
  },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.title,
    lineHeight: theme.lineHeight.title,
    fontWeight: theme.fontWeight.bold,
  },
  panel: {
    minHeight: 78,
    justifyContent: 'center',
  },
  summary: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.regular,
  },
});
