/**
 * Reports History's loading state.
 *
 * The page is a support card and then one `Card padding="0"` holding a header
 * row — title, sub-line, and the "Run an audit" button — a divider, and the
 * table of past reports.
 *
 * Measured on a real install: 76px for the support card and 221px for the card
 * below it. The second is the one figure here that is not fixed, because the
 * table is as tall as the install has reports; 221 is what an install with a
 * short list comes to, and a skeleton that guesses long would leave a hole on
 * every site that has barely started.
 */

import { Box, Card, Divider, InlineStack, SkeletonBodyText, SkeletonDisplayText } from '@shopify/polaris';

const ReportsSkeleton = () => (
  <Box padding={{ xs: '100', sm: '100', md: '0', lg: '0' }}>
    {/* The support card above the table. */}
    <Box paddingBlockEnd="300">
      <Card>
        <SkeletonBodyText lines={2} />
      </Card>
    </Box>

    <Card padding="0">
      {/*
       * The header row. Title and sub-line on the left, the audit button on the
       * right, which is why this is a stack rather than plain body text.
       */}
      <Box paddingBlockStart="400" paddingBlockEnd="400" paddingInlineStart="500" paddingInlineEnd="500">
        <InlineStack align="space-between" blockAlign="center" gap="300">
          <Box style={{ width: 240 }}>
            <SkeletonDisplayText size="small" />
            <Box paddingBlockStart="200"><SkeletonBodyText lines={1} /></Box>
          </Box>

          <Box style={{ width: 132 }}>
            <SkeletonDisplayText size="small" />
          </Box>
        </InlineStack>
      </Box>

      <Divider />

      {/* Six rows, measured against a real list. */}
      <Box paddingBlockStart="400" paddingBlockEnd="400" paddingInlineStart="500" paddingInlineEnd="500">
        <SkeletonBodyText lines={6} />
      </Box>
    </Card>
  </Box>
);

export default ReportsSkeleton;
