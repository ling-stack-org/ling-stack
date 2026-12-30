import { StyleSheet } from "react-native";
import type { MobileThemeTokens } from "../../theme/mobile-theme";

export function createStyles(theme: MobileThemeTokens) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background.app },
    header: { minHeight: 54, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", borderBottomWidth: StyleSheet.hairlineWidth, borderColor: theme.border.hairline, backgroundColor: theme.background.panel },
    back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    title: { fontSize: 18, fontWeight: "600", color: theme.text.strong },
    protocols: { flexDirection: "row", padding: 4, gap: 4, backgroundColor: theme.background.subtle, borderRadius: 12 },
    tab: { flex: 1, alignItems: "center", justifyContent: "center", minHeight: 44, borderRadius: 9 },
    selectedTab: { backgroundColor: theme.background.panel, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border.default },
    body: { padding: 16, paddingBottom: 40, gap: 12 },
    card: { padding: 18, borderRadius: 16, gap: 13, backgroundColor: theme.background.panel, marginBottom: 6 },
    heading: { fontSize: 19, fontWeight: "700", color: theme.text.strong },
    hint: { fontSize: 13, lineHeight: 19, color: theme.text.muted },
    inputs: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 12 },
    full: { width: "100%", gap: 5 }, half: { width: "48%", gap: 5 },
    label: { fontSize: 14, fontWeight: "600", color: theme.text.default },
    input: { height: 44, borderRadius: 9, borderWidth: 1, borderColor: theme.border.default, color: theme.text.strong, paddingHorizontal: 12, fontSize: 16 },
    read: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: theme.action.accent },
    write: { minHeight: 46, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: theme.status.warning },
    shareButtons: { flexDirection: "row", gap: 12 },
    eventSync: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border.hairline, paddingTop: 8 },
    share: { minHeight: 44, justifyContent: "center" },
    shareText: { color: theme.action.accent, fontSize: 15, fontWeight: "600" },
    readText: { fontSize: 16, fontWeight: "600", color: theme.action.foreground },
    writeText: { fontSize: 16, fontWeight: "600", color: theme.text.strong },
    error: { fontSize: 14, color: theme.status.danger },
    result: { padding: 16, borderRadius: 12, backgroundColor: theme.background.panel, gap: 5 },
    resultHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    target: { flex: 1, fontSize: 15, fontWeight: "600", color: theme.text.strong },
    value: { fontSize: 28, fontWeight: "700", fontVariant: ["tabular-nums"], color: theme.text.strong },
  });
}
