/**
 * Plans & Licence's loading state.
 *
 * Three cards, measured at 135 · 188 · 134 on a real install: the current plan
 * with its badge and re-check buttons, the licence key form, and the block
 * below it.
 *
 * Note what this deliberately does not draw: a row of purchasable plans. The
 * screen only offers those when `Clara_Audit_Plans::pricing_visible()` says so,
 * and while every install is served the complimentary plan it says no — see
 * CLARA_AUDIT_COMPLIMENTARY_PLAN in the main plugin file. Drawing plan cards that the
 * page then does not render would be a placeholder advertising something that
 * is not there.
 */

import { Box, Card, InlineStack, SkeletonBodyText, SkeletonDisplayText } from '@shopify/polaris';

const PricingSkeleton = () => (
  <Box padding={{ xs: '100', sm: '100', md: '0', lg: '0' }}>
    {/* Your plan: heading with a badge beside it, a sub-line, buttons opposite. */}
    <Box paddingBlockEnd="400">
      <Card>
        <InlineStack align="space-between" blockAlign="center" gap="300">
          <Box style={{ width: 300 }}>
            <InlineStack gap="200" blockAlign="center">
              <Box style={{ width: 96 }}><SkeletonDisplayText size="small" /></Box>
              <Box style={{ width: 72 }}><SkeletonDisplayText size="small" /></Box>
            </InlineStack>

            <Box paddingBlockStart="300"><SkeletonBodyText lines={1} /></Box>
          </Box>

          <Box style={{ width: 180 }}>
            <SkeletonDisplayText size="small" />
          </Box>
        </InlineStack>
      </Card>
    </Box>

    {/* The licence key form: label, field, and the note under it. */}
    <Box paddingBlockEnd="400">
      <Card>
        <SkeletonDisplayText size="small" />
        <Box paddingBlockStart="300"><SkeletonBodyText lines={1} /></Box>
        <Box paddingBlockStart="300"><SkeletonDisplayText size="medium" /></Box>
        <Box paddingBlockStart="300"><SkeletonBodyText lines={1} /></Box>
      </Card>
    </Box>

    <Card>
      <SkeletonDisplayText size="small" />
      <Box paddingBlockStart="300"><SkeletonBodyText lines={4} /></Box>
      <Box paddingBlockStart="300"><SkeletonDisplayText size="small" /></Box>
    </Card>
  </Box>
);

export default PricingSkeleton;
