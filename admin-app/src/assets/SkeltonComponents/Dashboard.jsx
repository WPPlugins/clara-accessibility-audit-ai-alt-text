/**
 * The Dashboard's loading state.
 *
 * Traces the real layout — a heading, the audit and alt-text cards side by
 * side, then the credits row — so the page does not jump when it arrives.
 */

import {
  BlockStack,
  Box,
  Card,
  InlineGrid,
  SkeletonBodyText,
  SkeletonDisplayText,
} from '@shopify/polaris';

const CardSkeleton = () => (
  <Card>
    <BlockStack gap="400">
      <SkeletonDisplayText size="small" />
      <SkeletonBodyText lines={4} />
      <Box width="140px">
        <SkeletonDisplayText size="small" />
      </Box>
    </BlockStack>
  </Card>
);

const DashboardSkeleton = () => (
  <BlockStack gap="400">
    <Box paddingBlockEnd="100">
      <BlockStack gap="200">
        <SkeletonDisplayText size="medium" />
        <SkeletonBodyText lines={1} />
      </BlockStack>
    </Box>

    <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
      <CardSkeleton />
      <CardSkeleton />
    </InlineGrid>

    <Card>
      <BlockStack gap="200">
        <SkeletonDisplayText size="small" />
        <SkeletonBodyText lines={1} />
      </BlockStack>
    </Card>
  </BlockStack>
);

export default DashboardSkeleton;
