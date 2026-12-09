import React, { useEffect, useState } from "react";
import { Icon } from "@shopify/polaris";
import { ArrowLeftIcon, ChevronDownIcon, ChevronUpIcon } from "@shopify/polaris-icons";
import { downloadAuditReportPdf } from "../../utils/auditReportPdf.js";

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
                <code className="text-sm text-gray-700 break-all">{selector}</code>
              </li>
            ))}
          </ul>
        </div>
        <div className="p-4 border-t border-gray-200 bg-white text-right rounded-b-lg">
          <p className="text-sm text-gray-600">{selectors.length} selectors found</p>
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
          className={`h-2 w-2 rounded-full ${count > 0 ? "bg-red-500" : "bg-green-500"}`}
        ></span>
        <span className="font-semibold text-gray-800">{title}</span>
      </div>
      <div className="flex items-center space-x-3">
        <span className="text-sm font-bold text-gray-700 bg-gray-100 px-3 py-1 rounded-full">
          {count}
        </span>
        {isOpen ? <Icon source={ChevronUpIcon} /> : <Icon source={ChevronDownIcon} />}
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

const renderCategory = (items, fallback, handleViewSelectors) => {
  const entries = Object.entries(items || {});
  if (entries.length === 0) {
    return <p className="p-4 text-sm text-gray-500">{fallback}</p>;
  }
  return entries.map(([key, item]) => (
    <ReportIssueItem
      key={key}
      tag={item.id}
      name={item.description}
      count={item.count}
      onViewSelectors={() => handleViewSelectors(item.selectors, item.description)}
    />
  ));
};

/**
 * Shared, read-only viewer for a single stored audit report.
 * Used by Reports History "View". Download uses the same jsPDF generator
 * as the live Audit page.
 */
const AuditReportView = ({ report, onBack, backLabel = "Back" }) => {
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
  const [isDownloading, setIsDownloading] = useState(false);

  const handleViewSelectors = (selectors, title) => {
    setCurrentSelectors(selectors || []);
    setCurrentIssueTitle(title);
    setIsModalOpen(true);
  };

  const toggleCategory = (category) => {
    setOpenCategories((prev) => ({ ...prev, [category]: !prev[category] }));
  };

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

  // Hide the app header/footer while a full report is on screen.
  useEffect(() => {
    document.body.classList.add("report-view-mode");
    return () => {
      document.body.classList.remove("report-view-mode");
    };
  }, []);

  if (!report) return null;

  const score = report.statistics?.score ?? 0;

  return (
    <div className="w-full min-h-screen bg-gray-50 py-10 px-4 sm:px-6 lg:px-8">
      <style>{`header, footer { display: none !important; }`}</style>

      <SelectorModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        selectors={currentSelectors}
        issueTitle={currentIssueTitle}
      />
      <div className="max-w-7xl mx-auto">
        <div className="flex justify-between items-start mb-4">
          <div>
            <button
              onClick={onBack}
              className="mb-4 flex items-center text-sm text-600 font-semibold bg-white border border-gray-300 px-3 py-1.5 rounded-md hover:bg-blue-50"
            >
              <Icon source={ArrowLeftIcon} />
              {backLabel}
            </button>
            <h1 className="text-xl font-bold text-700">Accessibility Analysis</h1>
          </div>
          <button
            onClick={handleDownloadPdf}
            disabled={isDownloading}
            className="flex items-center gap-2 text-sm font-semibold text-white bg-blue-600 px-4 py-2 rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
          >
            {isDownloading ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                </svg>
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
                {report.statistics?.pageurl}
              </span>
            </p>
            <div className="flex items-center space-x-4">
              <div className="relative group">
                <div className="relative w-14 h-14">
                  <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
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
                      stroke={score > 80 ? "#10B981" : score > 60 ? "#F59E0B" : "#EF4444"}
                      strokeWidth="3"
                      strokeDasharray={`${score}, 100`}
                      className="transition-all duration-1000 ease-out"
                      strokeLinecap="round"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span
                      className={`text-sm font-bold ${
                        score > 80
                          ? "text-green-600"
                          : score > 60
                          ? "text-yellow-600"
                          : "text-red-600"
                      }`}
                    >
                      {score}%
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
              <p className="text-2xl font-bold">{report.statistics?.wave?.error?.count ?? 0}</p>
              <p className="text-sm text-gray-500">Errors</p>
            </div>
            <div className="p-4 text-center">
              <p className="text-2xl font-bold">{report.statistics?.wave?.contrast?.count ?? 0}</p>
              <p className="text-sm text-gray-500">Contrast Errors</p>
            </div>
            <div className="p-4 text-center">
              <p className="text-2xl font-bold">{report.statistics?.wave?.alert?.count ?? 0}</p>
              <p className="text-sm text-gray-500">Alerts</p>
            </div>
            <div className="p-4 text-center">
              <p className="text-2xl font-bold">{report.statistics?.wave?.feature?.count ?? 0}</p>
              <p className="text-sm text-gray-500">Features</p>
            </div>
            <div className="p-4 text-center">
              <p className="text-2xl font-bold">{report.statistics?.wave?.structure?.count ?? 0}</p>
              <p className="text-sm text-gray-500">Structural</p>
            </div>
            <div className="p-4 text-center">
              <p className="text-2xl font-bold">{report.statistics?.wave?.aria?.count ?? 0}</p>
              <p className="text-sm text-gray-500">ARIA</p>
            </div>
          </div>

          {/* Detailed Report */}
          <div className="p-6 bg-gray-50/50 space-y-4 rounded-b-xl">
            <h2 className="text-base font-semibold text-black">Detailed Analysis Report</h2>

            <div className="space-y-2">
              <ReportCategory
                title="Errors"
                count={report.categories?.error?.count ?? 0}
                isOpen={openCategories.errors}
                onToggle={() => toggleCategory("errors")}
              >
                {renderCategory(report.categories?.error?.items, "All checks passed.", handleViewSelectors)}
              </ReportCategory>

              <ReportCategory
                title="Contrast Errors"
                count={report.categories?.contrast?.count ?? 0}
                isOpen={openCategories.contrast}
                onToggle={() => toggleCategory("contrast")}
              >
                {renderCategory(report.categories?.contrast?.items, "All checks passed.", handleViewSelectors)}
              </ReportCategory>

              <ReportCategory
                title="Alerts"
                count={report.categories?.alert?.count ?? 0}
                isOpen={openCategories.alerts}
                onToggle={() => toggleCategory("alerts")}
              >
                {renderCategory(report.categories?.alert?.items, "No alerts found.", handleViewSelectors)}
              </ReportCategory>

              <ReportCategory
                title="Features"
                count={report.categories?.feature?.count ?? 0}
                isOpen={openCategories.features}
                onToggle={() => toggleCategory("features")}
              >
                {renderCategory(report.categories?.feature?.items, "No features found.", handleViewSelectors)}
              </ReportCategory>

              <ReportCategory
                title="Structural Elements"
                count={report.categories?.structure?.count ?? 0}
                isOpen={openCategories.structural}
                onToggle={() => toggleCategory("structural")}
              >
                {renderCategory(report.categories?.structure?.items, "No structural issues to display.", handleViewSelectors)}
              </ReportCategory>

              <ReportCategory
                title="ARIA"
                count={report.categories?.aria?.count ?? 0}
                isOpen={openCategories.aria}
                onToggle={() => toggleCategory("aria")}
              >
                {renderCategory(report.categories?.aria?.items, "No ARIA issues to display.", handleViewSelectors)}
              </ReportCategory>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AuditReportView;
