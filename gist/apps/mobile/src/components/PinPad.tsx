import { Pressable, View, Text as RNText } from 'react-native';
import * as Haptics from 'expo-haptics';
import { PIN_LENGTH } from '@gist/shared';
import { radius, space, useTheme } from '../theme';

/** On-screen keypad, so the PIN never goes through the system keyboard. */
export function PinPad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTheme();
  const press = (k: string) => {
    void Haptics.selectionAsync();
    if (k === '⌫') onChange(value.slice(0, -1));
    else if (value.length < PIN_LENGTH) onChange(value + k);
  };
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  return (
    <View style={{ gap: space(6) }}>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space(4) }} accessibilityLabel={`${value.length} of ${PIN_LENGTH} digits entered`}>
        {Array.from({ length: PIN_LENGTH }).map((_, i) => (
          <View key={i} style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: i < value.length ? t.primary : t.border }} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
        {keys.map((k, i) => (
          <View key={i} style={{ width: '33.33%', alignItems: 'center', padding: space(1.5) }}>
            {k ? (
              <Pressable
                onPress={() => press(k)}
                accessibilityRole="button"
                accessibilityLabel={k === '⌫' ? 'Delete' : k}
                style={({ pressed }) => ({ width: 72, height: 64, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? t.border : t.surface })}
              >
                <RNText style={{ fontSize: 26, color: t.text, fontWeight: '500' }}>{k}</RNText>
              </Pressable>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}
