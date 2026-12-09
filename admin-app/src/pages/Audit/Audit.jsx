import React, { useMemo, useRef, useState, useEffect } from "react";
import {
  RewardIcon,
  ArrowRightIcon,
  ArrowLeftIcon,
  ClipboardChecklistIcon,
  ConfettiIcon,
  GlobeFilledIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  LockIcon,
  SearchIcon,
} from "@shopify/polaris-icons";
import { Autocomplete, Icon, Card, Banner, Button } from "@shopify/polaris";
import Layout from "../../Layouts/Layout.jsx";
import { router } from "@inertiajs/react";
import AuditSkeleton from '../../assets/SkeltonComponents/Audit';
import axios from 'axios';
import { downloadAuditReportPdf } from "../../utils/auditReportPdf.js";

/*
 * WORDPRESS: the two AI-credit banners are not ported.
 *
 * Both are Crisp-driven promotions — "message support to claim 30 free AI
 * credits", on a countdown. There is no Crisp in wp-admin (see shim/crisp.js)
 * and no one on the other end to grant the credits, so the banners would be
 * offering something that cannot be delivered.
 */


const CustomBeatLoader = ({ color = "#ffffff", size = 8 }) => (
  <>
    <style>
      {`
                @keyframes beat {
                    50% { transform: scale(0.75); opacity: 0.2; }
                    100% { transform: scale(1); opacity: 1; }
                }
                .beat-loader span {
                    background-color: ${color};
                    width: ${size}px;
                    height: ${size}px;
                    margin: 2px;
                    border-radius: 50%;
                    display: inline-block;
                    animation: beat 0.7s infinite linear;
                }
                .beat-loader span:nth-of-type(2) {
                    animation-delay: 0.35s;
                }
            `}
    </style>
    <div className="beat-loader">
      <span></span>
      <span></span>
      <span></span>
    </div>
  </>
);

const SelectorModal = ({ isOpen, onClose, selectors = [], issueTitle }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-50 transition-opacity"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-lg shadow-xl w-full max-w-2xl max-h-[80vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center p-4 border-b border-gray-200">
          <h3 className="font-semibold text-gray-800">{issueTitle}</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-2xl"
          >
            &times;
          </button>
        </div>
        <div className="p-6 overflow-y-auto bg-gray-50">
          <ul className="space-y-3">
            {selectors.map((selector, index) => (
              <li
                key={index}
                className="bg-white border border-gray-200 p-3 rounded-md"
              >
                <code className="text-sm text-gray-700 break-all">
                  {selector}
                </code>
              </li>
            ))}
          </ul>
        </div>
        <div className="p-4 border-t border-gray-200 bg-white text-right rounded-b-lg">
          <p className="text-sm text-gray-600">
            {selectors.length} selectors found
          </p>
        </div>
      </div>
    </div>
  );
};

const ReportCategory = ({ title, count, children, isOpen, onToggle }) => (
  <div className="border border-gray-200 rounded-lg bg-white">
    <button
      onClick={onToggle}
      className="w-full flex justify-between items-center p-4 hover:bg-gray-50"
    >
      <div className="flex items-center space-x-3">
        <span
          className={`h-2 w-2 rounded-full ${count > 0 ? "bg-red-500" : "bg-green-500"
            }`}
        ></span>
        <span className="font-semibold text-gray-800">{title}</span>
      </div>
      <div className="flex items-center space-x-3">
        <span className="text-sm font-bold text-gray-700 bg-gray-100 px-3 py-1 rounded-full">
          {count}
        </span>
        {isOpen ? (
          <Icon source={ChevronUpIcon} />
        ) : (
          <Icon source={ChevronDownIcon} />
        )}
      </div>
    </button>
    {isOpen && (
      <div className="border-t border-gray-200 divide-y divide-gray-100">
        {children}
      </div>
    )}
  </div>
);

const ReportIssueItem = ({ tag, name, count, onViewSelectors }) => (
  <div className="flex justify-between items-center p-4 bg-white hover:bg-gray-50">
    <div className="flex flex-col sm:flex-row sm:items-center sm:space-x-3">
      <p className="text-sm text-gray-800 font-medium">{name}</p>
      <span className="font-mono text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded w-fit mt-1 sm:mt-0">
        {tag}
      </span>
    </div>
    <div className="flex items-center space-x-4">
      <span className="text-sm text-gray-500">
        {count} {count > 1 ? "occurrences" : "occurrence"}
      </span>
      {count > 0 && (
        <button
          onClick={onViewSelectors}
          className="text-sm font-semibold text-black bg-white border border-gray-300 px-3 py-1 rounded-md hover:bg-gray-100"
        >
          View Selectors
        </button>
      )}
    </div>
  </div>
);

const AuditYourWebsite = ({ planDetail, onExit }) => {
  const [isLoading, setIsLoading] = useState(false);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);

  // WORDPRESS: the site's own published pages and posts, grouped by post type.
  // A URL can only be audited if it is in this list, so the audit can never be
  // pointed at somebody else's site. Shape: { domain, groups: [{title, options}] }.
  const [resources, setResources] = useState({ domain: null, groups: [] });
  const [resourcesLoading, setResourcesLoading] = useState(true);
  const [selectedUrl, setSelectedUrl] = useState("");

  /*
   * WORDPRESS: one searchable dropdown, not a search box above a dropdown.
   *
   * The list holds fifty entries per post type. On Shopify that cap is fine —
   * App Store requirement 2.2.1 means a merchant may only audit store data
   * reached through Shopify's own APIs, so the list IS the permitted set.
   * WordPress has no such rule: the restriction bought nothing and cost a site
   * with four hundred pages any way of reaching page fifty-one, with nothing
   * saying the list stopped. So typing narrows it server-side.
   *
   * That search started life as a separate field sitting above the dropdown,
   * which left two controls for one decision: a box that changed the list
   * without saying so, and a list that did not look like it was being filtered.
   * A combobox is the same feature with one control — you type in the field you
   * are choosing from, and what you picked is what it shows.
   *
   * What keeps this safe is the same thing that always did —
   * Clara_Audit_Audit_Service::validate_url() refuses anything that is not on
   * this site — not the shortness of the list.
   */
  const [resourceSearch, setResourceSearch] = useState("");

  // What the combobox field displays: the query while typing, the chosen page's
  // title once something is picked.
  const [inputText, setInputText] = useState("");

  // The first page is selected once, on first load, so the screen opens ready
  // to audit. After that, filtering must never silently change the choice.
  const defaultApplied = useRef(false);

  useEffect(() => {
    let active = true;

    // Debounced, because this fires on every keystroke and each one is a
    // database query on the merchant's own site.
    const timer = setTimeout(async () => {
      try {
        setResourcesLoading(true);

        const { data } = await axios.get('/store/resources', {
          params: resourceSearch ? { search: resourceSearch } : undefined,
        });

        if (!active) return;

        const payload = data && Array.isArray(data.groups) ? data : { domain: null, groups: [] };
        setResources(payload);

        /*
         * Default to the first page, once.
         *
         * This used to re-pick the first option whenever the current selection
         * fell out of the list — which was right for a dropdown filtered by a
         * separate box, and wrong for a combobox: every keystroke narrows the
         * list, so an explicit choice would be replaced by whatever happened to
         * match next, without the merchant touching it.
         */
        const offered = payload.groups.flatMap((g) => g.options || []);

        if (!defaultApplied.current && offered.length) {
          defaultApplied.current = true;
          setSelectedUrl(offered[0].value);
          setInputText(offered[0].label);
        }
      } catch (err) {
        if (active) setResources({ domain: null, groups: [] });
        console.error("Failed to load store resources:", err);
      } finally {
        if (active) setResourcesLoading(false);
      }
    }, resourceSearch ? 300 : 0);

    return () => { active = false; clearTimeout( timer ); };
  }, [resourceSearch]);

  /*
   * Typing is a search, not a choice.
   *
   * The selection is cleared as soon as the field is edited, so the Analyze
   * button (which requires selectedUrl) cannot fire against a page the field is
   * no longer showing. Picking one puts its title back in the field.
   */
  const handlePageSearch = (value) => {
    setInputText(value);
    setResourceSearch(value);
    setSelectedUrl("");
  };

  const handlePageSelect = (selected) => {
    const value = selected[0] || "";
    const chosen = resources.groups
      .flatMap((g) => g.options || [])
      .find((o) => o.value === value);

    setSelectedUrl(value);
    setInputText(chosen ? chosen.label : value);

    // Drop the filter, so reopening the list shows everything again rather
    // than whatever the last query happened to leave behind.
    setResourceSearch("");
  };

  const [isDownloading, setIsDownloading] = useState(false);

  const handleContactUs = () => {
    window.$crisp.push(["do", "chat:open"]);
    console.log("Contact Us button clicked");
  }

  const [openCategories, setOpenCategories] = useState({
    errors: false,
    contrast: false,
    alerts: true,
    features: true,
    structural: false,
    aria: false,
  });

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentSelectors, setCurrentSelectors] = useState([]);
  const [currentIssueTitle, setCurrentIssueTitle] = useState("");

  const handleViewSelectors = (selectors, title) => {
    setCurrentSelectors(selectors || []);
    setCurrentIssueTitle(title);
    setIsModalOpen(true);
  };

  const toggleCategory = (category) => {
    setOpenCategories((prev) => ({ ...prev, [category]: !prev[category] }));
  };

  // Generate and download the PDF report using the shared generator
  // (also used by the Reports History page).
  const handleDownloadPdf = async () => {
    if (!report || isDownloading) return;
    setIsDownloading(true);
    try {
      await downloadAuditReportPdf(report);
    } catch (err) {
      console.error("PDF generation failed:", err);
    } finally {
      setIsDownloading(false);
    }
  };

  const [monthlyQuotaRemaining, setMonthlyQuotaRemaining] = useState(planDetail.data?.monthly_quota_remaining || 0);

  const [isCreditsAvail, setIsCreditsAvail] = useState((monthlyQuotaRemaining >= 3));

  const UpgradeBanner = () => {
    return (
      <Banner icon={LockIcon}>
        <p>
          {/* Audits are a metered service — the page is fetched and checked on
              audit.accessify.app — so running out of credits is the only thing
              that stops one. No plan is required to audit at all. */}
          {!isCreditsAvail
            ? "You’ve reached your credit limit. Please upgrade your plan to continue auditing your website."
            : ""}
          {" "}
          <Button
            variant="plain"
            size="slim"
            onClick={() => router.visit("/Pricing")}
          >
            Upgrade Now
          </Button>
        </p>
      </Banner>
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isCreditsAvail) return;
    if (!selectedUrl) {
      setError("Please choose a page from your site to audit.");
      return;
    }

    setIsLoading(true);
    setError(null);
    setReport(null);

    try {
      /*
       * WORDPRESS: one call to the plugin instead of three to three places.
       *
       * The Shopify flow is: the browser calls the audit API directly, then
       * posts the report back to be saved, then calls a third endpoint to
       * deduct credits. Anyone who can open devtools can run the first step
       * and skip the third, and if the save fails the merchant is charged for
       * a report they never receive.
       *
       * Here the server charges, audits, stores and — if any of that fails —
       * refunds, in a single request. See Clara_Audit_Audit_Service::run().
       */
      const { data } = await axios.post('/audit/run', { url: selectedUrl });

      if (data.success) {
        setReport(data.report);

        // The server returns what is actually left rather than the page
        // guessing; two tabs open at once would otherwise disagree.
        setMonthlyQuotaRemaining(data.credits.remaining);
        setIsCreditsAvail(data.credits.remaining >= 3);
      }
      else {
        throw new Error(data.message || "Failed to analyze website");
      }
    } catch (err) {
      setError(err.message);
      console.error("API Error:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const resetForm = () => {
    setReport(null);
    setSelectedUrl(resources.groups?.[0]?.options?.[0]?.value || "");
    setError(null);
    setIsCreditsAvail((monthlyQuotaRemaining >= 3));
  };

  const icons = useMemo(
    () => [
      <Icon source={ClipboardChecklistIcon} />,
      <Icon source={ConfettiIcon} />,
      <Icon source={RewardIcon} />,
      <Icon source={ClipboardChecklistIcon} />,
      <Icon source={ConfettiIcon} />,
    ],
    []
  );

  // Add a new state to control header/footer visibility
  const [hideHeaderFooter, setHideHeaderFooter] = useState(false);

  // Effect to hide header/footer when report is available
  useEffect(() => {
    if (report) {
      // Hide header and footer
      document.body.classList.add("report-view-mode");
      setHideHeaderFooter(true);
    } else {
      // Show header and footer
      document.body.classList.remove("report-view-mode");
      setHideHeaderFooter(false);
    }

    // Cleanup function
    return () => {
      document.body.classList.remove("report-view-mode");
    };
  }, [report]);

  if (report) {
    return (
      <div className="w-full min-h-screen bg-gray-50 py-10 px-4 sm:px-6 lg:px-8">
        {hideHeaderFooter && (
          <style>
            {`
                    header, footer {
                        display: none !important;
                    }
                `}
          </style>
        )}

        <SelectorModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          selectors={currentSelectors}
          issueTitle={currentIssueTitle}
        />
        <div className="max-w-7xl mx-auto">
          <div className="flex justify-between items-start mb-4">
            <div>
              <div className="flex items-center gap-2 mb-4">
                {/* Fresh-scan report → only "Scan Again". The "View from Reports"
                    flow uses the separate AuditReportView, which shows "Back to
                    Reports". (App 2.2.1 report-view UX request.) */}
                <button
                  onClick={resetForm}
                  className="flex items-center text-sm text-600 font-semibold bg-white border border-gray-300 px-3 py-1.5 rounded-md hover:bg-blue-50"
                >
                  <Icon source={ArrowLeftIcon} />
                  Scan Again
                </button>
              </div>
              <h1 className="text-xl font-bold text-700">
                Accessibility Analysis
              </h1>
            </div>
            <button
              onClick={handleDownloadPdf}
              disabled={isDownloading}
              className="flex items-center gap-2 text-sm font-semibold text-white bg-blue-600 px-4 py-2 rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
            >
              {isDownloading ? (
                <>
                  <CustomBeatLoader color="#ffffff" size={6} />
                  Generating...
                </>
              ) : (
                <>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                    />
                  </svg>
                  Download
                </>
              )}
            </button>
          </div>

          <div className="bg-white rounded-xl border border-gray-200 shadow-sm">
            {/* Report Header */}
            <div className="flex justify-between items-center p-4 border-b border-gray-200">
              <p className="text-sm text-gray-600 truncate">
                Report for:{" "}
                <span className="font-semibold text-black">
                  {report.statistics.pageurl}
                </span>
              </p>
              <div className="flex items-center space-x-4">
                <div className="relative group">
                  <div className="relative w-14 h-14">
                    <svg
                      className="w-full h-full transform -rotate-90"
                      viewBox="0 0 36 36"
                    >
                      <path
                        d="M18 2.0845
                                a 15.9155 15.9155 0 0 1 0 31.831
                                a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke="#E5E7EB"
                        strokeWidth="3"
                      />
                      <path
                        d="M18 2.0845
                                a 15.9155 15.9155 0 0 1 0 31.831
                                a 15.9155 15.9155 0 0 1 0 -31.831"
                        fill="none"
                        stroke={
                          report.statistics.score > 80
                            ? "#10B981"
                            : report.statistics.score > 60
                              ? "#F59E0B"
                              : "#EF4444"
                        }
                        strokeWidth="3"
                        strokeDasharray={`${report.statistics.score}, 100`}
                        className="transition-all duration-1000 ease-out"
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute inset-0 flex items-center justify-center">
                      <span
                        className={`text-sm font-bold ${report.statistics.score > 80
                            ? "text-green-600"
                            : report.statistics.score > 60
                              ? "text-yellow-600"
                              : "text-red-600"
                          }`}
                      >
                        {report.statistics.score}%
                      </span>
                    </div>
                  </div>
                  {/* Anchored to the ring's right edge: centred, it reached past the
                      card and gave the whole screen a horizontal scrollbar. */}
                  <div className="absolute -top-8 right-0 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-200 px-2 py-1 bg-gray-800 text-white text-xs rounded whitespace-nowrap">
                    Accessibility score
                    <div className="absolute w-2 h-2 bg-gray-800 transform rotate-45 -bottom-1 right-6"></div>
                  </div>
                </div>
              </div>
            </div>

            {/* Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-x divide-gray-200">
              <div className="p-4 text-center">
                <p className="text-2xl font-bold">
                  {report.statistics.wave.error.count}
                </p>
                <p className="text-sm text-gray-500">Errors</p>
              </div>
              <div className="p-4 text-center">
                <p className="text-2xl font-bold">
                  {report.statistics.wave.contrast.count}
                </p>
                <p className="text-sm text-gray-500">Contrast Errors</p>
              </div>
              <div className="p-4 text-center">
                <p className="text-2xl font-bold">
                  {report.statistics.wave.alert.count}
                </p>
                <p className="text-sm text-gray-500">Alerts</p>
              </div>
              <div className="p-4 text-center">
                <p className="text-2xl font-bold">
                  {report.statistics.wave.feature.count}
                </p>
                <p className="text-sm text-gray-500">Features</p>
              </div>
              <div className="p-4 text-center">
                <p className="text-2xl font-bold">
                  {report.statistics.wave.structure.count}
                </p>
                <p className="text-sm text-gray-500">Structural</p>
              </div>
              <div className="p-4 text-center">
                <p className="text-2xl font-bold">
                  {report.statistics.wave.aria.count}
                </p>
                <p className="text-sm text-gray-500">ARIA</p>
              </div>
            </div>

            {/* Detailed Report */}
            <div className="p-6 bg-gray-50/50 space-y-4 rounded-b-xl">
              <h2 className="text-base font-semibold text-black">
                Detailed Analysis Report
              </h2>

              {/* Categories Accordion */}
              <div className="space-y-2">
                <ReportCategory
                  title="Errors"
                  count={report.categories.error.count}
                  isOpen={openCategories.errors}
                  onToggle={() => toggleCategory("errors")}
                >
                  {Object.entries(report.categories.error.items).length > 0 ? (
                    Object.entries(report.categories.error.items).map(
                      ([key, item]) => (
                        <ReportIssueItem
                          key={key}
                          tag={item.id}
                          name={item.description}
                          count={item.count}
                          onViewSelectors={() =>
                            handleViewSelectors(
                              item.selectors,
                              item.description
                            )
                          }
                        />
                      )
                    )
                  ) : (
                    <p className="p-4 text-sm text-green-700 bg-green-50">
                      All checks passed.
                    </p>
                  )}
                </ReportCategory>

                <ReportCategory
                  title="Contrast Errors"
                  count={report.categories.contrast.count}
                  isOpen={openCategories.contrast}
                  onToggle={() => toggleCategory("contrast")}
                >
                  {Object.entries(report.categories.contrast.items).length >
                    0 ? (
                    Object.entries(report.categories.contrast.items).map(
                      ([key, item]) => (
                        <ReportIssueItem
                          key={key}
                          tag={item.id}
                          name={item.description}
                          count={item.count}
                          onViewSelectors={() =>
                            handleViewSelectors(
                              item.selectors,
                              item.description
                            )
                          }
                        />
                      )
                    )
                  ) : (
                    <p className="p-4 text-sm text-green-700 bg-green-50">
                      All checks passed.
                    </p>
                  )}
                </ReportCategory>

                <ReportCategory
                  title="Alerts"
                  count={report.categories.alert.count}
                  isOpen={openCategories.alerts}
                  onToggle={() => toggleCategory("alerts")}
                >
                  {Object.entries(report.categories.alert.items).length > 0 ? (
                    Object.entries(report.categories.alert.items).map(
                      ([key, item]) => (
                        <ReportIssueItem
                          key={key}
                          tag={item.id}
                          name={item.description}
                          count={item.count}
                          onViewSelectors={() =>
                            handleViewSelectors(
                              item.selectors,
                              item.description
                            )
                          }
                        />
                      )
                    )
                  ) : (
                    <p className="p-4 text-sm text-gray-500">
                      No alerts found.
                    </p>
                  )}
                </ReportCategory>

                <ReportCategory
                  title="Features"
                  count={report.categories.feature.count}
                  isOpen={openCategories.features}
                  onToggle={() => toggleCategory("features")}
                >
                  {Object.entries(report.categories.feature.items).map(
                    ([key, item]) => (
                      <ReportIssueItem
                        key={key}
                        tag={item.id}
                        name={item.description}
                        count={item.count}
                        onViewSelectors={() =>
                          handleViewSelectors(item.selectors, item.description)
                        }
                      />
                    )
                  )}
                </ReportCategory>

                <ReportCategory
                  title="Structural Elements"
                  count={report.categories.structure.count}
                  isOpen={openCategories.structural}
                  onToggle={() => toggleCategory("structural")}
                >
                  {Object.entries(report.categories.structure.items).length >
                    0 ? (
                    Object.entries(report.categories.structure.items).map(
                      ([key, item]) => (
                        <ReportIssueItem
                          key={key}
                          tag={item.id}
                          name={item.description}
                          count={item.count}
                          onViewSelectors={() =>
                            handleViewSelectors(
                              item.selectors,
                              item.description
                            )
                          }
                        />
                      )
                    )
                  ) : (
                    <p className="p-4 text-sm text-gray-500">
                      No structural issues to display.
                    </p>
                  )}
                </ReportCategory>

                <ReportCategory
                  title="ARIA"
                  count={report.categories.aria.count}
                  isOpen={openCategories.aria}
                  onToggle={() => toggleCategory("aria")}
                >
                  {Object.entries(report.categories.aria.items).length > 0 ? (
                    Object.entries(report.categories.aria.items).map(
                      ([key, item]) => (
                        <ReportIssueItem
                          key={key}
                          tag={item.id}
                          name={item.description}
                          count={item.count}
                          onViewSelectors={() =>
                            handleViewSelectors(
                              item.selectors,
                              item.description
                            )
                          }
                        />
                      )
                    )
                  ) : (
                    <p className="p-4 text-sm text-gray-500">
                      No ARIA issues to display.
                    </p>
                  )}
                </ReportCategory>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // const [loading, SetLoading] = useState(true);

  // useEffect(() => {
  //   const timer = setTimeout(() => SetLoading(false), 200);
  //   return () => clearTimeout(timer);
  // }, [loading]);

  // if (loading) return <AuditSkeleton />;

  return (
    <>
      {!isCreditsAvail && (
        <div className="mb-4">
          <div className="mb-4">
            <UpgradeBanner />
          </div>
          {/* WORDPRESS: AICreditsBannerWithTimer removed — see the import note. */}
        </div>
      )}

      <Card>
        {onExit && (
          <div className="mb-2">
            <button
              onClick={onExit}
              className="flex items-center text-sm text-600 font-semibold bg-white border border-gray-300 px-3 py-1.5 rounded-md hover:bg-blue-50"
            >
              <Icon source={ArrowLeftIcon} />
              Back to Reports
            </button>
          </div>
        )}
        <div
          className={`relative ${!isCreditsAvail
              ? "cursor-not-allowed pointer-events-none opacity-60"
              : ""
            }`}
        >
          {/* Top Section with Visual Elements */}
          <div className="flex flex-col items-center text-center bg-white pt-6">
            {/* <div className="relative mb-6">
              <div className="absolute inset-0 bg-gray-100 rounded-full w-24 h-24 mx-auto transform rotate-6"></div>
              <div className="relative w-24 h-24 mx-auto flex items-center justify-center" style={{padding: '15px'}}>
                <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M13.5 6.50024C13.5 7.32867 12.8284 8.00024 12 8.00024C11.1716 8.00024 10.5 7.32867 10.5 6.50024C10.5 5.67182 11.1716 5.00024 12 5.00024C12.8284 5.00024 13.5 5.67182 13.5 6.50024Z" fill="#0F0F0F"/>
                  <path d="M6.05132 8.68402C5.87667 9.20796 6.15983 9.77428 6.68377 9.94893C6.85906 10.0071 7.03576 10.0613 7.21265 10.1143C7.5363 10.2114 7.98911 10.3408 8.50746 10.4704C9.08908 10.6158 9.78094 10.7687 10.4783 10.8727C10.4323 11.7654 10.3205 12.4059 10.2166 12.8309L8.10557 17.053C7.85858 17.547 8.05881 18.1477 8.55279 18.3947C9.04677 18.6417 9.64744 18.4414 9.89443 17.9475L12 13.7363L14.1056 17.9475C14.3526 18.4414 14.9532 18.6417 15.4472 18.3947C15.9412 18.1477 16.1414 17.547 15.8944 17.053L13.7834 12.8309C13.6795 12.4059 13.5677 11.7654 13.5217 10.8727C14.2191 10.7687 14.9109 10.6158 15.4925 10.4704C16.0109 10.3408 16.4637 10.2114 16.7873 10.1143C16.963 10.0616 17.1384 10.0077 17.3125 9.95015C17.8261 9.77972 18.1201 9.19822 17.9487 8.68402C17.7741 8.16012 17.2078 7.87697 16.6839 8.05151C16.5277 8.10318 16.3703 8.15138 16.2127 8.19867C15.9113 8.28907 15.4891 8.40969 15.0075 8.5301C14.0216 8.77657 12.8709 9.00024 12 9.00024C11.1291 9.00024 9.97843 8.77657 8.99254 8.5301C8.51089 8.40969 8.0887 8.28907 7.78735 8.19867C7.63167 8.15196 7.47632 8.10404 7.32186 8.05342C6.80235 7.88161 6.22544 8.16164 6.05132 8.68402Z" fill="#0F0F0F"/>
                  <path fillRule="evenodd" clipRule="evenodd" d="M23 12.0002C23 18.0754 18.0751 23.0002 12 23.0002C5.92487 23.0002 1 18.0754 1 12.0002C1 5.92511 5.92487 1.00024 12 1.00024C18.0751 1.00024 23 5.92511 23 12.0002ZM3.00683 12.0002C3.00683 16.967 7.03321 20.9934 12 20.9934C16.9668 20.9934 20.9932 16.967 20.9932 12.0002C20.9932 7.03345 16.9668 3.00707 12 3.00707C7.03321 3.00707 3.00683 7.03345 3.00683 12.0002Z" fill="#0F0F0F"/>
                </svg>
              </div>
            </div> */}

            <div className="max-w-3xl mx-auto px-4 relative z-10">
              <h1 className="text-2xl md:text-3xl font-bold text-gray-900 mb-3">
                Audit Your Website Accessibility
              </h1>
              <p className="text-gray-600 text-base max-w-xl mx-auto">
                Get an instant accessibility audit of your website to identify
                issues and improve accessibility.
              </p>
            </div>

            {/*
              * A plain rule, not a gradient.
              *
              * This was `h-1 bg-gradient-to-r from-gray-100 via-gray-300
              * to-gray-100`, and it drew nothing. Tailwind's gradient utilities
              * resolve through `--tw-gradient-from-position` and friends, which
              * preflight defines and this build does not have — so the whole
              * `background-image` was invalid and computed to `none`. What was
              * left was four invisible pixels holding 68px of empty page open
              * between the heading and the form, which is most of what made
              * this screen look unfinished.
              */}
            <div className="mt-6 w-full max-w-md mx-auto">
              <div className="h-px bg-gray-200"></div>
            </div>
          </div>

          {/* Form Section */}
          <div className="max-w-2xl mx-auto px-4 pt-6 pb-8">
            <div className="bg-white rounded-xl p-6 border border-gray-200">
              <div className="flex items-start mb-6">
                <div className="mr-4 mt-0.5">
                  <div className="bg-gray-100 p-2 rounded-lg">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-5 w-5 text-gray-700"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">
                    Site Page Scanner
                  </h2>
                  <p className="text-gray-500 text-sm mt-1">
                    Get a comprehensive accessibility report for any page on your site
                  </p>
                </div>
              </div>

              <form className="space-y-5" onSubmit={handleSubmit}>
                {/*
                  * WORDPRESS: one combobox — see the note on resourceSearch.
                  *
                  * The URL sits below this block rather than in the field's own
                  * `helpText`, because Polaris opens the list under the whole
                  * activator — label, input and help text together. With the URL
                  * inside, the list hung 25px clear of the field it belongs to,
                  * with the help text stranded in the gap and the Analyze button
                  * half behind it. Outside, the list is flush: measured 0px.
                  */}
                <div>
                <Autocomplete
                  options={resources.groups}
                  selected={selectedUrl ? [selectedUrl] : []}
                  onSelect={handlePageSelect}
                  loading={resourcesLoading}
                  listTitle="Pages and posts"
                  emptyState={
                    <div className="px-4 py-3 text-sm text-gray-500">
                      No pages or posts match that title.
                    </div>
                  }
                  textField={
                    <Autocomplete.TextField
                      label="Page to audit"
                      value={inputText}
                      onChange={handlePageSearch}
                      prefix={<Icon source={SearchIcon} tone="base" />}
                      placeholder="Search your pages and posts by title…"
                      clearButton
                      onClearButtonClick={() => handlePageSearch("")}
                      autoComplete="off"
                      disabled={!isCreditsAvail || isLoading}
                    />
                  }
                />

                {(selectedUrl || resources.domain) && (
                  <p className="mt-1 text-sm text-gray-500 break-all">
                    {selectedUrl || `Scanning pages on ${resources.domain}`}
                  </p>
                )}
                </div>

                {!resourcesLoading && resources.groups.length === 0 && (
                  <Banner tone="warning">
                    We couldn&apos;t load your pages. Please reload the screen and try again.
                  </Banner>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-5 py-2.5 text-sm font-medium rounded-lg flex items-center bg-gray-900 text-white hover:bg-gray-800 disabled:bg-gray-400 transition-colors"
                    disabled={isLoading || !isCreditsAvail || resourcesLoading || resources.groups.length === 0 || !selectedUrl}
                  >
                    {isLoading ? (
                      <CustomBeatLoader color="#ffffff" size={8} />
                    ) : (
                      <>
                        Analyze Page
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="h-4 w-4 ml-2"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M14 5l7 7m0 0l-7 7m7-7H3"
                          />
                        </svg>
                      </>
                    )}
                  </button>
                </div>
              </form>

              {isLoading && (
                <div className="mt-6 p-4 bg-gray-50 rounded-lg border border-gray-100">
                  <div className="text-gray-700 flex items-center justify-center gap-2 text-sm">
                    <div className="flex space-x-1">
                      <div
                        className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce"
                        style={{ animationDelay: "0ms" }}
                      ></div>
                      <div
                        className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce"
                        style={{ animationDelay: "200ms" }}
                      ></div>
                      <div
                        className="w-1.5 h-1.5 bg-gray-500 rounded-full animate-bounce"
                        style={{ animationDelay: "400ms" }}
                      ></div>
                    </div>
                    Scanning page for accessibility issues...
                  </div>
                </div>
              )}

              {error && (
                <div className="mt-6 p-4 bg-red-50 rounded-lg border border-red-100">
                  <div className="flex items-start">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-5 w-5 text-red-500 mr-2 mt-0.5"
                      viewBox="0 0 20 20"
                      fill="currentColor"
                    >
                      <path
                        fillRule="evenodd"
                        d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z"
                        clipRule="evenodd"
                      />
                    </svg>
                    <p className="text-red-700 text-sm">
                      {error.includes("Failed to get accessibility report")
                        ? "Website scan failed. Please check the URL and try again."
                        : error}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </Card>
    </>
  );
};
AuditYourWebsite.layout = (page) => <Layout>{page}</Layout>;

export default AuditYourWebsite;
