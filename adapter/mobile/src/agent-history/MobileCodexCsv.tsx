import { useMemo } from 'react'
import { FlatList, ScrollView, Text, View } from 'react-native'
import { detectCsvDelimiter } from '../../../src/shared/file-preview/csv-delimiter-detection'
import { parseCsv } from '../../../src/shared/file-preview/csv-parse'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { spacing } from '../theme/mobile-theme'

export function MobileCodexCsv({
  path,
  text,
  source
}: {
  path: string
  text: string
  source: React.ReactNode
}) {
  const colors = useMobileColors()
  const data = useMemo(() => {
    try {
      return parseCsv(text, detectCsvDelimiter(path, text), { maxCells: 100000, maxColumns: 128 })
    } catch {
      return null
    }
  }, [path, text])
  if (!data || !data.rows.length) {
    return source
  }
  return (
    <ScrollView horizontal>
      <FlatList
        data={data.rows}
        keyExtractor={(_, i) => String(i)}
        stickyHeaderIndices={[0]}
        renderItem={({ item, index }) => (
          <View
            style={{
              flexDirection: 'row',
              backgroundColor: index % 2 ? colors.bgBase : colors.bgPanel
            }}
          >
            {item.map((field, column) => (
              <Text
                key={column}
                selectable
                style={{
                  width: 150,
                  padding: spacing.sm,
                  color: colors.textPrimary,
                  fontWeight: index === 0 ? '600' : '400'
                }}
              >
                {field}
              </Text>
            ))}
          </View>
        )}
      />
    </ScrollView>
  )
}
