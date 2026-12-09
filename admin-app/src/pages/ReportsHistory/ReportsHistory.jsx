import React, { useState, useEffect, useRef } from "react";
import {
  Card,
  IndexTable,
  Text,
  Badge,
  Button,
  InlineStack,
  BlockStack,
  Box,
  Icon,
  TextField,
  Select,
  Grid,
  Divider,
  Pagination,
  SkeletonBodyText,
} from "@shopify/polaris";
import {
  ExportIcon,
  ViewIcon,
  PlusCircleIcon,
  SearchIcon,
  CalendarIcon,
  DeleteIcon,
} from "@shopify/polaris-icons";
import Layout from "../../Layouts/Layout.jsx";
import { router } from "@inertiajs/react";
import axios from "axios";
import { pricingVisible } from "../../shim/routes";
import AuditReportView from "../../Components/AuditReport/AuditReportView.jsx";
import { downloadAuditReportPdf } from "../../utils/auditReportPdf.js";
import AuditYourWebsite from "../Audit/Audit.jsx";

/*
 * WORDPRESS: DeepAuditAppBanner is not ported. It cross-sells a Shopify App
 * Store listing, which is not something to put in front of a WordPress site
 * owner — they cannot install it, and wordpress.org would be right to object.
 */

const formatDate = (value) => {
  if (!value) return "";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
};

const scoreTone = (score) => {
  if (score == null) return "info";
  if (score > 80) return "success";
  if (score > 60) return "attention";
  return "critical";
};

const ReportsHistory = ({ reports = {}, filters = {}, planDetail, initialView = "list" }) => {
  // "list" shows the reports table; "audit" shows the scanner on the same page.
  const [view, setView] = useState(initialView === "audit" ? "audit" : "list");
  const [activeReport, setActiveReport] = useState(null);
  const [loadingId, setLoadingId] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [error, setError] = useState(null);

  // Keep the view in sync when navigating in via the nav links (?view=audit).
  useEffect(() => {
    setView(initialView === "audit" ? "audit" : "list");
  }, [initialView]);

  const [search, setSearch] = useState(filters.q || "");
  const [scoreBand, setScoreBand] = useState(filters.score || "");
  const [from, setFrom] = useState(filters.from || "");
  const [to, setTo] = useState(filters.to || "");
  // Tracks Inertia filter-refetch so we can show a spinner instead of the
  // "Run your first audit" empty state during the in-flight gap.
  const [isFiltering, setIsFiltering] = useState(false);

  const rows = Array.isArray(reports.data) ? reports.data : [];

  const buildFilterPayload = () => ({
    ...(search ? { q: search } : {}),
    ...(scoreBand ? { score: scoreBand } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  });

  const fireFilters = () => {
    router.get("/Reports", buildFilterPayload(), {
      preserveState: true,
      preserveScroll: true,
      replace: true,
      onStart: () => setIsFiltering(true),
      onFinish: () => setIsFiltering(false),
    });
  };

  const isFirstRun = useRef(true);
  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return undefined;
    }
    // Flip the loading flag immediately so the spinner shows during the debounce
    // window too — not just while the network request is in flight.
    setIsFiltering(true);
    const t = setTimeout(fireFilters, 350);
    return () => clearTimeout(t);
  }, [search, scoreBand, from, to]);

  /*
   * WORDPRESS: pages are numbers here, not URLs.
   *
   * Laravel's paginator hands the Shopify page a whole `next_page_url` to
   * visit. There is no such URL to visit in this app — a page is a fragment
   * and its props come from one REST endpoint — so the page number goes back
   * through the same filter re-fetch the search box uses.
   */
  const goToPage = (page) => {
    setIsFiltering(true);
    router.get("/Reports", { ...buildFilterPayload(), page }, {
      preserveState: true,
      preserveScroll: true,
      replace: true,
      onFinish: () => setIsFiltering(false),
    });
  };

  const resetFilters = () => {
    setSearch("");
    setScoreBand("");
    setFrom("");
    setTo("");
  };

  const handleSearchKey = (e) => {
    if (e.key === "Enter") fireFilters();
  };

  const handleView = async (id) => {
    setLoadingId(id);
    setError(null);
    try {
      const res = await axios.get(`/audit-reports/${id}`);
      setActiveReport(res.data.report);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Failed to load report");
    } finally {
      setLoadingId(null);
    }
  };

  const handleDownload = async (id) => {
    setDownloadingId(id);
    setError(null);
    try {
      const res = await axios.get(`/audit-reports/${id}`);
      await downloadAuditReportPdf(res.data.report);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Failed to download report");
    } finally {
      setDownloadingId(null);
    }
  };

  /*
   * WORDPRESS: reports can be deleted.
   *
   * On Shopify the rows are the vendor's storage problem. Here each one is a
   * full WAVE payload in a longtext in the site owner's own database, growing
   * by one per audit for ever, with no way to clear a mistaken run, a staging
   * URL or a year of noise except phpMyAdmin. It is also the only honest
   * answer when a report captured page content the owner would rather not
   * keep.
   *
   * Confirmed in the browser rather than with a modal: this is one row, the
   * action is named on the button, and a dialog for every single delete is the
   * kind of friction people learn to click through without reading.
   */
  const handleDelete = async (id, url) => {
    if (!window.confirm(`Delete the audit report for ${url}? This cannot be undone.`)) {
      return;
    }

    setDeletingId(id);
    setError(null);

    try {
      await axios.post("/audit-reports/delete", { ids: [id] });
      router.reload({ only: ["reports"] });
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Failed to delete report");
    } finally {
      setDeletingId(null);
    }
  };

  // Returning from the embedded scanner: go back to the table and refresh it
  // so any audit just saved shows up.
  const handleAuditExit = () => {
    setView("list");
    router.reload({ only: ["reports"] });
  };

  // Embedded scanner (same page) — opened via "New audit" / "Start an audit".
  if (view === "audit") {
    return <AuditYourWebsite planDetail={planDetail} onExit={handleAuditExit} />;
  }

  if (activeReport) {
    return (
      <AuditReportView
        report={activeReport}
        onBack={() => setActiveReport(null)}
        backLabel="Back to Reports"
      />
    );
  }

  const isEmpty = rows.length === 0 && !search && !scoreBand && !from && !to;

  const goAudit = () => setView("audit");
  const goPricing = () => router.visit("/Pricing");

  return (
    <Box padding={{ xs: "100", sm: "100", md: "0", lg: "0" }}>
      <Card padding="0">
        {/* ---------- header (title + New audit CTA) ---------- */}
        <Box paddingBlockStart="400" paddingBlockEnd="400" paddingInlineStart="500" paddingInlineEnd="500">
          <InlineStack align="space-between" blockAlign="center" wrap gap="300">
            <BlockStack gap="100">
              <Text variant="headingLg" as="h2">Reports History</Text>
              <Text variant="bodySm" tone="subdued" as="p">
                View and manage all your past accessibility audits.
              </Text>
            </BlockStack>
            <Button variant="primary" icon={PlusCircleIcon} onClick={goAudit}>
              New audit
            </Button>
          </InlineStack>
        </Box>

        <Divider />

        {error && (
          <Box paddingBlockStart="300" paddingBlockEnd="300" paddingInlineStart="500" paddingInlineEnd="500">
            <div className="p-3 bg-red-50 border border-red-100 rounded text-sm text-red-700">
              {error}
            </div>
          </Box>
        )}

        {/* ---------- filters ---------- */}
        {(!isEmpty || isFiltering) && (
          <>
            <style>{`
              .reports-history-filters input[type="date"]::-webkit-calendar-picker-indicator {
                position: absolute;
                inset: 0;
                width: 100%;
                height: 100%;
                opacity: 0;
                cursor: pointer;
                background: transparent;
              }
              .reports-history-filters input[type="date"]::-webkit-inner-spin-button,
              .reports-history-filters input[type="date"]::-webkit-clear-button {
                display: none;
              }
            `}</style>
            <Box paddingBlockStart="400" paddingBlockEnd="400" paddingInlineStart="500" paddingInlineEnd="500">
              <div className="reports-history-filters">
                <Grid columns={{ xs: 1, sm: 2, md: 4, lg: 4 }}>
                  <Grid.Cell>
                    <TextField
                      label="Search URL"
                      placeholder="e.g. /contact/"
                      value={search}
                      onChange={setSearch}
                      onKeyDown={handleSearchKey}
                      clearButton
                      onClearButtonClick={() => setSearch("")}
                      prefix={<Icon source={SearchIcon} />}
                      autoComplete="off"
                    />
                  </Grid.Cell>
                  <Grid.Cell>
                    <Select
                      label="Score"
                      options={[
                        { label: "All Scores", value: "" },
                        { label: "High (>80)", value: "high" },
                        { label: "Medium (60-80)", value: "medium" },
                        { label: "Low (<60)", value: "low" },
                        { label: "Incomplete", value: "none" },
                      ]}
                      value={scoreBand}
                      onChange={setScoreBand}
                    />
                  </Grid.Cell>
                  <Grid.Cell>
                    <TextField
                      label="From Date"
                      type="date"
                      value={from}
                      onChange={setFrom}
                      autoComplete="off"
                      suffix={<Icon source={CalendarIcon} tone="subdued" />}
                    />
                  </Grid.Cell>
                  <Grid.Cell>
                    <div className="flex items-end h-full gap-2">
                      <div className="flex-1">
                        <TextField
                          label="To Date"
                          type="date"
                          value={to}
                          onChange={setTo}
                          autoComplete="off"
                          suffix={<Icon source={CalendarIcon} tone="subdued" />}
                        />
                      </div>
                      {(search || scoreBand || from || to) && (
                        <div className="mb-1">
                          <Button onClick={resetFilters}>Clear</Button>
                        </div>
                      )}
                    </div>
                  </Grid.Cell>
                </Grid>
              </div>
            </Box>
            <Divider />
          </>
        )}

        <style>{`
          .reports-history-table .Polaris-IndexTable__Table {
            width: 100%;
            table-layout: auto;
          }
          .reports-history-table .Polaris-IndexTable__Table thead th,
          .reports-history-table .Polaris-IndexTable__Table tbody td {
            white-space: nowrap;
          }
          .reports-history-table .Polaris-IndexTable__Table thead th:first-of-type,
          .reports-history-table .Polaris-IndexTable__Table tbody td:first-of-type {
            width: 100%;
            white-space: normal;
          }
          .reports-history-table .Polaris-IndexTable__Table thead th:not(:first-of-type),
          .reports-history-table .Polaris-IndexTable__Table tbody td:not(:first-of-type) {
            padding-left: 40px;
            padding-right: 0;
            width: 1%;
          }
          .reports-history-table .Polaris-IndexTable__Table thead th:last-of-type,
          .reports-history-table .Polaris-IndexTable__Table tbody td:last-of-type {
            padding-right: 32px;
          }
        `}</style>

        {isFiltering ? (
          <Box paddingBlockStart="300" paddingBlockEnd="300" paddingInlineStart="500" paddingInlineEnd="500">
            <BlockStack gap="0">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "40px",
                    padding: "16px 0",
                    borderBottom: i < 3 ? "1px solid var(--p-color-border-subdued)" : "none",
                  }}
                >
                  <div style={{ flex: 1, minWidth: 0 }}><SkeletonBodyText lines={1} /></div>
                  <div style={{ width: "48px", flexShrink: 0 }}><SkeletonBodyText lines={1} /></div>
                  <div style={{ width: "32px", flexShrink: 0 }}><SkeletonBodyText lines={1} /></div>
                  <div style={{ width: "40px", flexShrink: 0 }}><SkeletonBodyText lines={1} /></div>
                  <div style={{ width: "40px", flexShrink: 0 }}><SkeletonBodyText lines={1} /></div>
                  <div style={{ width: "150px", flexShrink: 0 }}><SkeletonBodyText lines={1} /></div>
                  <div style={{ width: "150px", flexShrink: 0 }}><SkeletonBodyText lines={1} /></div>
                </div>
              ))}
            </BlockStack>
          </Box>
        ) : rows.length > 0 ? (
          <div className="reports-history-table">
            <IndexTable
              resourceName={{ singular: "report", plural: "reports" }}
              itemCount={rows.length}
              selectable={false}
              headings={[
                { title: "URL" },
                { title: "Score" },
                { title: "Errors" },
                { title: "Warnings" },
                { title: "Features" },
                { title: "Date" },
                { title: "Actions" },
              ]}
            >
              {rows.map((row, index) => (
                <IndexTable.Row id={String(row.id)} key={row.id} position={index}>
                  <IndexTable.Cell>
                    <Text as="span" fontWeight="medium" truncate>{row.url}</Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    {row.score != null ? (
                      <Badge tone={scoreTone(row.score)}>{`${row.score}%`}</Badge>
                    ) : (
                      <Text as="span" tone="subdued">—</Text>
                    )}
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span" tone={row.errors_count > 0 ? "critical" : "subdued"} fontWeight="medium">
                      {row.errors_count}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span" tone={row.warnings_count > 0 ? "caution" : "subdued"}>
                      {row.warnings_count}
                    </Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span" tone="subdued">{row.features_count}</Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <Text as="span" tone="subdued">{formatDate(row.created_at)}</Text>
                  </IndexTable.Cell>
                  <IndexTable.Cell>
                    <InlineStack gap="200" wrap={false}>
                      <Button
                        size="micro"
                        icon={ViewIcon}
                        onClick={() => handleView(row.id)}
                        loading={loadingId === row.id}
                        disabled={!!loadingId || !!downloadingId}
                      >
                        View
                      </Button>
                      <Button
                        size="micro"
                        icon={ExportIcon}
                        variant="primary"
                        onClick={() => handleDownload(row.id)}
                        loading={downloadingId === row.id}
                        disabled={!!loadingId || !!downloadingId}
                      >
                        Download
                      </Button>
                      {/* WORDPRESS: these rows are the site owner's own. */}
                      <Button
                        size="micro"
                        icon={DeleteIcon}
                        tone="critical"
                        accessibilityLabel={`Delete the report for ${row.url}`}
                        onClick={() => handleDelete(row.id, row.url)}
                        loading={deletingId === row.id}
                        disabled={!!loadingId || !!downloadingId || !!deletingId}
                      >
                        Delete
                      </Button>
                    </InlineStack>
                  </IndexTable.Cell>
                </IndexTable.Row>
              ))}
            </IndexTable>
          </div>
        ) : isEmpty ? (
          <Box padding="800">
            <BlockStack gap="400" inlineAlign="center">
              <Box
                style={{
                  background: "#F3F4F6",
                  borderRadius: "9999px",
                  padding: "12px",
                  width: "48px",
                  height: "48px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon source={SearchIcon} tone="subdued" />
              </Box>
              <BlockStack gap="100" inlineAlign="center">
                <Text variant="headingMd" as="h3" alignment="center">
                  Run your first audit
                </Text>
                <div className="max-w-[480px] mx-auto text-gray-500">
                  <Text tone="subdued" as="p" alignment="center">
                    Audits you run will appear here so you can review and download them later.
                  </Text>
                </div>
              </BlockStack>
              <div className="mt-1">
                <InlineStack gap="200" align="center">
                  {/* WORDPRESS: nothing to price while the app is given away. */}
                  {pricingVisible() && <Button onClick={goPricing}>View pricing</Button>}
                  <Button variant="primary" onClick={goAudit}>Start an audit</Button>
                </InlineStack>
              </div>
            </BlockStack>
          </Box>
        ) : (
          <Box padding="800">
            <BlockStack gap="200" inlineAlign="center">
              <Box
                style={{
                  background: "#F3F4F6",
                  borderRadius: "9999px",
                  padding: "12px",
                  width: "48px",
                  height: "48px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon source={SearchIcon} tone="subdued" />
              </Box>
              <Text variant="headingMd" as="h3" alignment="center">No matching reports</Text>
              <Text tone="subdued" as="p" alignment="center">
                Try adjusting the filters or clearing them to see all reports.
              </Text>
              <div className="mt-1">
                <Button onClick={resetFilters}>Clear filters</Button>
              </div>
            </BlockStack>
          </Box>
        )}

        {/* ---------- footer (count + pagination) ---------- */}
        {!isFiltering && !isEmpty && rows.length > 0 && (
          <>
            <Divider />
            <Box paddingBlockStart="300" paddingBlockEnd="300" paddingInlineStart="500" paddingInlineEnd="500">
              {/* Count sits on the left; pagination stays centered in the footer */}
              <div className="relative flex items-center justify-center min-h-[32px] gap-3">
                <div className="absolute left-0">
                  <Text variant="bodySm" tone="subdued" as="p">
                    {reports?.total != null
                      ? `Showing ${rows.length} of ${reports.total} reports`
                      : `Showing ${rows.length} reports`}
                  </Text>
                </div>
                {reports?.last_page > 1 ? (
                  <Pagination
                    hasPrevious={reports.current_page > 1}
                    onPrevious={() => goToPage(reports.current_page - 1)}
                    hasNext={reports.current_page < reports.last_page}
                    onNext={() => goToPage(reports.current_page + 1)}
                  />
                ) : null}
              </div>
            </Box>
          </>
        )}
      </Card>
    </Box>
  );
};

ReportsHistory.layout = (page) => <Layout>{page}</Layout>;

export default ReportsHistory;
