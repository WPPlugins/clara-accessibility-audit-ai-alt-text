/**
 * Dashboard.
 *
 * The plugin does two things — audits pages and describes images — so the
 * dashboard answers the two questions a site owner opens it with: what did the
 * last audit find, and how much of the Media Library still has no alt text.
 * Both draw on the same AI credits, so the balance sits beside them.
 *
 * Every number comes from the `dashboard` endpoint
 * (Clara_Audit_Rest_Admin::dashboard); nothing here is computed from settings.
 */

import PropTypes from 'prop-types';
import {
  Badge,
  BlockStack,
  Box,
  Button,
  Card,
  InlineGrid,
  InlineStack,
  ProgressBar,
  Text,
} from '@shopify/polaris';
import { router } from '@inertiajs/react';

import Layout from '../../Layouts/Layout.jsx';

const formatNumber = (value) => new Intl.NumberFormat().format(Number(value) || 0);

// Stored in UTC as "Y-m-d H:i:s"; shown in the viewer's own calendar.
const formatDate = (value) => {
  if (!value) {
    return '';
  }

  const date = new Date(String(value).replace(' ', 'T') + 'Z');

  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
};

// The same score bands as the reports table, so a report reads the same in both.
const scoreTone = (score) => {
  if (score === null || score === undefined) {
    return undefined;
  }

  if (score > 80) {
    return 'success';
  }

  return score >= 60 ? 'warning' : 'critical';
};

function AuditCard({ total, latest }) {
  return (
    <Card>
      <BlockStack gap="400">
        <InlineStack align="space-between" blockAlign="center">
          <Text as="h2" variant="headingMd">Accessibility audits</Text>
          {total > 0 && <Text as="span" tone="subdued">{formatNumber(total)} saved</Text>}
        </InlineStack>

        {latest ? (
          <BlockStack gap="300">
            <InlineStack gap="200" blockAlign="center">
              <Text as="span" variant="bodyMd" fontWeight="semibold">Latest score</Text>
              <Badge tone={scoreTone(latest.score)}>
                {latest.score === null ? 'Not scored' : `${latest.score} / 100`}
              </Badge>
            </InlineStack>

            <Text as="p" variant="bodyMd" breakWord>{latest.url}</Text>

            <InlineStack gap="400">
              <Text as="span" tone="subdued">{formatNumber(latest.errors_count)} errors</Text>
              <Text as="span" tone="subdued">{formatNumber(latest.warnings_count)} alerts</Text>
              <Text as="span" tone="subdued">{formatDate(latest.created_at)}</Text>
            </InlineStack>

            <InlineStack gap="200">
              <Button variant="primary" onClick={() => router.visit('/Reports')}>View reports</Button>
            </InlineStack>
          </BlockStack>
        ) : (
          <BlockStack gap="300">
            <Text as="p" tone="subdued">
              No audits yet. An audit checks a page of your site for the problems a visitor using
              assistive technology would run into — errors, contrast failures, structure and ARIA issues.
            </Text>
            <InlineStack>
              <Button variant="primary" onClick={() => router.visit('/Reports')}>Run your first audit</Button>
            </InlineStack>
          </BlockStack>
        )}
      </BlockStack>
    </Card>
  );
}

AuditCard.propTypes = {
  total: PropTypes.number,
  latest: PropTypes.shape({
    url: PropTypes.string,
    score: PropTypes.number,
    errors_count: PropTypes.number,
    warnings_count: PropTypes.number,
    created_at: PropTypes.string,
  }),
};

function AltTextCard({ total, missing, described }) {
  const withAlt = Math.max(0, total - missing);
  const percent = total > 0 ? Math.round((100 * withAlt) / total) : 0;

  return (
    <Card>
      <BlockStack gap="400">
        <Text as="h2" variant="headingMd">AI alt text</Text>

        {total > 0 ? (
          <BlockStack gap="300">
            <InlineStack align="space-between">
              <Text as="span" variant="bodyMd" fontWeight="semibold">
                {formatNumber(withAlt)} of {formatNumber(total)} images have alt text
              </Text>
              <Text as="span" tone="subdued">{percent}%</Text>
            </InlineStack>

            <ProgressBar progress={percent} size="small" tone={missing > 0 ? 'highlight' : 'success'} />

            <InlineStack gap="400">
              <Text as="span" tone={missing > 0 ? 'critical' : 'subdued'}>{formatNumber(missing)} missing</Text>
              <Text as="span" tone="subdued">{formatNumber(described)} written by AI</Text>
            </InlineStack>

            <InlineStack>
              <Button variant={missing > 0 ? 'primary' : 'secondary'} onClick={() => router.visit('/AltTags')}>
                {missing > 0 ? 'Describe images' : 'Review alt text'}
              </Button>
            </InlineStack>
          </BlockStack>
        ) : (
          <Text as="p" tone="subdued">
            Your Media Library has no images yet. Images you upload will appear on the AI Image Alt Text screen.
          </Text>
        )}
      </BlockStack>
    </Card>
  );
}

AltTextCard.propTypes = {
  total: PropTypes.number,
  missing: PropTypes.number,
  described: PropTypes.number,
};

function CreditsCard({ remaining, allowance, unlimited, pricingVisible }) {
  return (
    <Card>
      <InlineStack align="space-between" blockAlign="center" gap="400">
        <BlockStack gap="100">
          <Text as="h2" variant="headingMd">AI credits</Text>
          <Text as="p" tone="subdued">
            {unlimited
              ? 'Unlimited while the plugin is free — audits and image descriptions cost nothing.'
              : `${formatNumber(remaining)} of ${formatNumber(allowance)} left this month. An audit uses 3, an image description 1.`}
          </Text>
        </BlockStack>
        {pricingVisible && (
          <Button onClick={() => router.visit('/Pricing')}>Plans & Licence</Button>
        )}
      </InlineStack>
    </Card>
  );
}

CreditsCard.propTypes = {
  remaining: PropTypes.number,
  allowance: PropTypes.number,
  unlimited: PropTypes.bool,
  pricingVisible: PropTypes.bool,
};

const Dashboard = ({
  audits = { total: 0, latest: null },
  images = { total: 0, missing: 0, described: 0 },
  credits = { remaining: 0, allowance: 0, unlimited: false },
  pricingVisible = false,
}) => (
  <Layout>
    <BlockStack gap="400">
      <Box paddingBlockEnd="100">
        <BlockStack gap="100">
          <Text as="h1" variant="headingLg">Find and fix accessibility problems on your site</Text>
          <Text as="p" tone="subdued">
            Audit your pages, then describe the images that are missing alt text.
          </Text>
        </BlockStack>
      </Box>

      <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
        <AuditCard total={audits.total} latest={audits.latest} />
        <AltTextCard total={images.total} missing={images.missing} described={images.described} />
      </InlineGrid>

      <CreditsCard
        remaining={credits.remaining}
        allowance={credits.allowance}
        unlimited={credits.unlimited}
        pricingVisible={pricingVisible}
      />

      <Text as="p" variant="bodySm" tone="subdued">
        Audits run on audit.accessify.app and image descriptions on api.accessify.app, only when you start
        them. The plugin&apos;s readme lists exactly what each one sends.
      </Text>
    </BlockStack>
  </Layout>
);

Dashboard.propTypes = {
  audits: PropTypes.shape({
    total: PropTypes.number,
    latest: PropTypes.object,
  }),
  images: PropTypes.shape({
    total: PropTypes.number,
    missing: PropTypes.number,
    described: PropTypes.number,
  }),
  credits: PropTypes.shape({
    remaining: PropTypes.number,
    allowance: PropTypes.number,
    unlimited: PropTypes.bool,
  }),
  pricingVisible: PropTypes.bool,
};

export default Dashboard;
