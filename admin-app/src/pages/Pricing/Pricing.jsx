/**
 * Plans and licence.
 *
 * A port of the Shopify app's Pricing page, with the half that cannot exist on
 * WordPress replaced rather than removed.
 *
 * What could not be ported: Shopify bills for the app. `activatePlan()` there
 * asks App Bridge for a session token and redirects the embedded iframe into
 * Shopify's billing flow, and `activate/free/plan` switches the merchant back
 * to the free tier. Neither has an equivalent here — a wordpress.org plugin
 * cannot take payment inside wp-admin, and there is no host to bill through.
 *
 * So the cards still show the same plans, from the same translation file, and
 * the buttons link out to accessify.app. What comes back is a licence key,
 * which is what the panel above the cards is for. Everything downstream —
 * credits, audits, alt text — reads the plan that key resolves to.
 *
 * Also not ported: the legacy grandfathered-pricing table. It exists to show an
 * old price to a Shopify customer whose recurring charge predates the July 2026
 * increase, which is a fact about Shopify's billing records. No WordPress
 * install has one.
 *
 * And not ported: the testimonials carousel. Every quote in it is a Shopify App
 * Store review of the Shopify app — named merchants, a "1K+" customer count and
 * a 5.0 rating that belong to a different listing. Reprinting them beside a
 * WordPress plugin's prices presents another product's reviews as this one's,
 * which is misleading however true each quote is on its own. The component is
 * still in the tree for whenever there are reviews of this plugin to show.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  ButtonGroup,
  Card,
  Checkbox,
  Grid,
  InlineStack,
  Text,
  TextField,
} from '@shopify/polaris';
import { useTranslation } from 'react-i18next';
import ReusablePricing from '../../assets/Components/ReusablePricing';
import Layout from '../../Layouts/Layout.jsx';
import { router, usePage } from '@inertiajs/react';
import { pricingVisible } from '../../shim/routes';
import axios from 'axios';


/**
 * The plan id behind each card, in the order the translation file lists them.
 *
 * The cards come from `t('Pricing').cards`, which is shared with the Shopify
 * app and carries no ids — only titles. Rather than matching on a display
 * string a translator may change, the position is mapped once, here.
 */
const MONTHLY_PLAN_IDS = ['standard_monthly', 'advanced_monthly', 'enterprise_monthly', 'unlimited_monthly'];
const ANNUAL_PLAN_IDS = ['standard_annual', 'advanced_annual', 'enterprise_annual', 'unlimited_annual'];

/**
 * Format an ISO date for display, tolerating whatever the licence server sends.
 */
const formatDate = (value) => {
  if (!value) return '';

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleDateString();
};

/* ------------------------------------------------------------------ *
 * Licence panel
 * ------------------------------------------------------------------ */

/**
 * Where a key is entered, and what the current one is doing.
 *
 * This is the piece with no Shopify counterpart: there, the plan is whatever
 * Shopify says the merchant is being charged for and the app never asks. Here
 * the key is the only link between a payment on accessify.app and this install.
 */
const LicencePanel = ({ license, plan, accountUrl }) => {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const submit = useCallback(
    async (action) => {
      const trimmed = key.trim();

      if (action === 'activate' && !trimmed) {
        setError('Enter the licence key from your Accessify account.');

        return;
      }

      setBusy(true);
      setError(null);
      setNotice(null);

      try {
        const { data } = await axios.post('/license', {
          action,
          ...(action === 'activate' ? { key: trimmed } : {}),
        });

        setKey('');
        setNotice(data?.message || 'Done.');

        // The plan, the credit allowance and every gate downstream move with
        // the licence, so re-fetch rather than patching one prop.
        router.reload();
      } catch (err) {
        setError(err?.message || 'Could not save the licence.');
      } finally {
        setBusy(false);
      }
    },
    [key]
  );

  const connected = !!license?.connected;
  const valid = !!license?.valid;

  return (
    <Box paddingBlockEnd="400">
      <Card>
        <BlockStack gap="400">
          <InlineStack align="space-between" blockAlign="center" wrap gap="300">
            <BlockStack gap="100">
              <InlineStack gap="200" blockAlign="center">
                <Text variant="headingMd" as="h2">Your plan</Text>

                {connected ? (
                  <Badge tone={valid ? 'success' : 'critical'}>
                    {valid ? plan?.plan_name || 'Active' : 'Not active'}
                  </Badge>
                ) : plan?.credits_unmetered ? (
                  /*
                   * WORDPRESS: "Free" would be true and misleading here — it
                   * means "holds no licence", and next to a banner saying
                   * every feature is unlocked it reads as a restriction. Name
                   * what the site is actually being served instead.
                   */
                  <Badge tone="success">{plan?.plan_name || 'Unlimited'}</Badge>
                ) : (
                  <Badge>Free</Badge>
                )}
              </InlineStack>

              <Text variant="bodySm" tone="subdued" as="p">
                {plan?.credits_unmetered
                  ? 'AI credits are unlimited on this site.'
                  : `${plan?.credits_remaining ?? 0} of ${plan?.credits_allowance ?? 0} AI credits left this month.`}
              </Text>
            </BlockStack>

            {connected && (
              <InlineStack gap="200">
                <Button onClick={() => router.reload()} disabled={busy}>Re-check</Button>
                <Button tone="critical" onClick={() => submit('deactivate')} loading={busy}>
                  Remove licence
                </Button>
              </InlineStack>
            )}
          </InlineStack>

          {/* A key the server has explicitly rejected. */}
          {connected && !valid && license?.message && (
            <Banner tone="critical" title="This licence is not active">
              <p>{license.message}</p>
            </Banner>
          )}

          {/*
            A licence that could not be checked, not one that failed. The plan
            keeps working for a fortnight — see Clara_Audit_License_Service — so
            this is information, not an alarm.
          */}
          {connected && valid && license?.last_error && (
            <Banner tone="warning" title="Could not reach accessify.app">
              <p>{license.last_error} Your plan keeps working while we retry.</p>
            </Banner>
          )}

          {error && <Banner tone="critical"><p>{error}</p></Banner>}
          {notice && <Banner tone="success"><p>{notice}</p></Banner>}

          {connected ? (
            <InlineStack gap="400" wrap>
              <Text variant="bodySm" tone="subdued" as="span">
                Key: <code>{license.masked_key}</code>
              </Text>

              {license.expires_at && (
                <Text variant="bodySm" tone="subdued" as="span">
                  Renews {formatDate(license.expires_at)}
                </Text>
              )}

              {license.sites && (
                <Text variant="bodySm" tone="subdued" as="span">
                  {`Sites: ${license.sites.used ?? '?'} of ${license.sites.limit ?? '?'}`}
                </Text>
              )}
            </InlineStack>
          ) : (
            <TextField
              label="Licence key"
              value={key}
              onChange={setKey}
              autoComplete="off"
              placeholder="ACC-XXXX-XXXX-XXXX"
              disabled={busy}
              helpText={
                <>
                  {'Bought a plan already? Your key is in your '}
                  <a href={accountUrl} target="_blank" rel="noopener noreferrer">
                    Accessify account
                  </a>
                  .
                </>
              }
              connectedRight={
                <Button variant="primary" onClick={() => submit('activate')} loading={busy}>
                  Activate
                </Button>
              }
            />
          )}
        </BlockStack>
      </Card>
    </Box>
  );
};

/* ------------------------------------------------------------------ *
 * What deleting the plugin does
 * ------------------------------------------------------------------ */

/**
 * The one thing WordPress cannot decide for a merchant.
 *
 * `uninstall.php` keeps everything unless this is ticked, because deleting and
 * reinstalling is a common way to fix a broken update and must not cost anyone
 * their configuration. But "keep everything" with no way to say otherwise
 * leaves a merchant who genuinely wants a clean removal editing the database
 * by hand, so the choice lives here.
 */
const DataRemoval = ({ enabled }) => {
  const [checked, setChecked] = useState(!!enabled);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);

  const change = useCallback(async (next) => {
    setChecked(next);
    setBusy(true);
    setNotice(null);

    try {
      const { data } = await axios.post('/data-removal', { enabled: next });

      setNotice(data?.message || null);
    } catch (error) {
      // Put the box back: the setting did not change, and a tick that silently
      // did nothing is worse than no tick at all.
      setChecked(!next);
      setNotice(error?.message || 'Could not save that.');
    } finally {
      setBusy(false);
    }
  }, []);

  return (
    <Box paddingBlockStart="400">
      <Card>
        <BlockStack gap="300">
          <Text variant="headingMd" as="h2">If you delete this plugin</Text>

          <Checkbox
            label="Also delete my settings, audit reports and alt-text history"
            helpText={
              'Off by default — deleting and reinstalling is a common way to fix a broken '
              + 'update, and it should not cost you your configuration. Alt text is never '
              + 'deleted: it lives where WordPress keeps alt text, not in this plugin.'
            }
            checked={checked}
            disabled={busy}
            onChange={change}
          />

          {notice && <Text variant="bodySm" tone="subdued" as="p">{notice}</Text>}
        </BlockStack>
      </Card>
    </Box>
  );
};

/* ------------------------------------------------------------------ *
 * Page
 * ------------------------------------------------------------------ */

const Pricing = ({
  license = {},
  plan = {},
  purchaseUrl = '',
  accountUrl = '',
  removeDataOnUninstall = false,
}) => {
  const { t } = useTranslation();
  const { url } = usePage();

  const [planDuration, setPlanDuration] = useState(() => {
    try {
      const stored = typeof window !== 'undefined' ? window.localStorage.getItem('planDuration') : null;
      return stored === 'monthly' ? 'monthly' : 'yearly';
    } catch {
      return 'yearly';
    }
  });

  const handlePlanDuration = (index) => {
    if (planDuration !== index) {
      setPlanDuration(index);
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem('planDuration', index);
        } catch (e) { void e; }
      }
    }
  };

  /*
   * A paying merchant should land on the cards their own plan is on.
   *
   * The Shopify page only does this for annual plans, so a monthly subscriber
   * opens the yearly cards and finds none of them marked as theirs — the one
   * question this screen exists to answer. Both directions are handled here.
   * Only an explicit choice already in storage outranks it.
   */
  useEffect(() => {
    if (!plan?.is_paid) {
      return;
    }

    const wanted = plan.interval === 'ANNUAL' ? 'yearly' : 'monthly';

    setPlanDuration((previous) => {
      if (previous === wanted) {
        return previous;
      }

      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          if (window.localStorage.getItem('planDuration')) {
            return previous;
          }

          window.localStorage.setItem('planDuration', wanted);
        }
      } catch (e) { void e; }

      return wanted;
    });
  }, [plan?.is_paid, plan?.interval, url]);

  /**
   * Open the checkout for one plan.
   *
   * A new tab, deliberately: wp-admin is where the merchant is working, and
   * navigating it away to a payment page loses whatever else they had open.
   */
  const choosePlan = useCallback(
    (planId) => {
      if (!purchaseUrl) {
        return;
      }

      const target = new URL(purchaseUrl, window.location.origin);
      target.searchParams.set('plan', planId);

      window.open(target.toString(), '_blank', 'noopener,noreferrer');
    },
    [purchaseUrl]
  );

  const currentPlanId = plan?.plan_id || 'free';

  /**
   * Button label and state for one plan card.
   */
  const cardProps = useCallback(
    (planId) => {
      const isCurrent = currentPlanId === planId;

      return {
        buttonText: isCurrent ? 'Current Plan' : 'Choose Plan',
        isDisable: isCurrent,
        action: () => choosePlan(planId),
      };
    },
    [currentPlanId, choosePlan]
  );

  const { cards, ButtonGroup: BtnGroup } = t('Pricing', { returnObjects: true });

  const planIds = planDuration === 'monthly' ? MONTHLY_PLAN_IDS : ANNUAL_PLAN_IDS;
  const planCards = planDuration === 'monthly' ? cards.monthlyPlan : cards.yearlyPlan;

  const paidCards = useMemo(
    () =>
      planIds.map((planId, index) => (
        <Box key={planId}>
          <ReusablePricing
            {...planCards[index]}
            {...cardProps(planId)}
            discountBtnAction={planDuration === 'monthly' ? () => handlePlanDuration('yearly') : undefined}
          />
        </Box>
      )),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [planIds, planCards, cardProps, planDuration]
  );

  /*
   * WORDPRESS: the screen is unlisted while the app is given away.
   *
   * The route stays registered so a bookmark still works, so this is the one
   * way anybody reaches it — and showing them a table of prices for something
   * they already have, free, would be the wrong answer to a reasonable
   * question. The licence panel stays: a key bought before the giveaway is
   * still worth entering, because it is what takes effect the day the giveaway
   * ends.
   */
  if (!pricingVisible()) {
    return (
      <Box style={{ marginTop: "-5px" }} className="mb-4">
        <Box paddingBlockEnd="400">
          <Banner tone="success" title="Everything is free right now">
            <BlockStack gap="200">
              <p>
                Every feature is available on this site, with unlimited AI credits for
                audits and alt text. There is nothing to buy and nothing to upgrade to.
              </p>
              <p>
                If you already hold a licence key you can still enter it below. It will be
                recorded now and take effect if paid plans return.
              </p>
            </BlockStack>
          </Banner>
        </Box>

        <LicencePanel license={license} plan={plan} accountUrl={accountUrl} />

        <DataRemoval enabled={removeDataOnUninstall} />
      </Box>
    );
  }

  return (
    <Box style={{ marginTop: "-5px" }} className="mb-4">
      <LicencePanel license={license} plan={plan} accountUrl={accountUrl} />

      <Box className="flex justify-center mb-4">
        <ButtonGroup variant="segmented">
          <Button size="large" pressed={planDuration === "monthly"} onClick={() => handlePlanDuration("monthly")}>
            {BtnGroup.Monthly}
          </Button>

          <Button size="large" pressed={planDuration === "yearly"} onClick={() => handlePlanDuration("yearly")}>
            <InlineStack gap={100} blockAlign='center'>
              {BtnGroup.Yearly}
              <Badge size="small" tone='info'>{BtnGroup.Off}</Badge>
            </InlineStack>
          </Button>
        </ButtonGroup>
      </Box>

      <Box className="my-4">
        <Grid columns={{ xs: 1, sm: 1, md: 2, lg: 4 }} gap="300" alignItems="end">
          {paidCards}
        </Grid>
      </Box>

      <Grid columns={{ xs: 1, sm: 1, md: 1, lg: 1 }}>
        <Box>
          <ReusablePricing
            {...cards.freePlan[0]}
            buttonText={currentPlanId === 'free' ? 'Current Plan' : 'Included'}
            isDisable
          />
        </Box>
      </Grid>

      <DataRemoval enabled={removeDataOnUninstall} />

      {/* WORDPRESS: the testimonials carousel ends here — see the note above. */}
    </Box>
  );
};

Pricing.layout = (page) => <Layout>{page}</Layout>;

export default Pricing;
