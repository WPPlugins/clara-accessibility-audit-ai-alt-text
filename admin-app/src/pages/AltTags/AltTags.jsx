/**
 * AI image alt text.
 *
 * The one screen in this plugin that is an adaptation rather than a port, and
 * the reason is the data underneath it.
 *
 * The Shopify app keeps its own copy of every product image, synced in by a
 * background job, and writes generated alt text back to Shopify over GraphQL.
 * Its table is therefore a list of *products*, each with images hanging off it,
 * and it needs a "Resync Images" button because the copy goes stale.
 *
 * WordPress has no products and nothing to sync. The Media Library is the list,
 * and `_wp_attachment_image_alt` is the alt text — writing the meta *is* the
 * update. So the table lists images, the product column became the image's own
 * title and where it is used, and Resync is gone because there is nothing that
 * could be out of date.
 *
 * The other difference is invisible but more important. Shopify enqueues
 * Laravel jobs and real queue workers do the work, so its page can poll a
 * read-only endpoint and watch rows change. WordPress has WP-Cron, which only
 * fires when somebody visits and which plenty of hosts switch off, so this page
 * polls an endpoint that *does* the work — a few images per call. The cron
 * event is only the backstop for a merchant who closes the tab.
 *
 * Kept from the original: the tab set, the status vocabulary, the summary
 * cards, the select-all-across-pages behaviour, and the rule that matters most —
 * pressing Generate on work already in flight costs nothing.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
    Icon,
    IndexFilters,
    IndexTable,
    InlineGrid,
    InlineStack,
    Link,
    SkeletonBodyText,
    Text,
    TextField,
    Thumbnail,
    Tooltip,
    useBreakpoints,
    useIndexResourceState,
    useSetIndexFiltersMode,
} from '@shopify/polaris';
import { EditIcon, MagicIcon, RefreshIcon, ViewIcon, LockIcon } from '@shopify/polaris-icons';
import { Modal, TitleBar } from '@shopify/app-bridge-react';
import { useTranslation } from 'react-i18next';
import { router } from '@inertiajs/react';
import axios from 'axios';

import Layout from '../../Layouts/Layout.jsx';
import NewCardDesign from '../../assets/Components/NewCardDesign.jsx';

const ITEMS_PER_PAGE = 25;

/* The Shopify app's status strings, unchanged — the badges, tabs and the
   server's own filter all speak this vocabulary. */
const STATUS_QUEUED = 'queued';
const STATUS_PROCESSING = 'processing';
const STATUS_PROCESSED = 'processed';
const STATUS_FAILED = 'failed';
const STATUS_EMPTY_ALT_TEXT = 'no_alt_text';

/**
 * How often to ask the server to do some more work while any is outstanding.
 *
 * Each call generates a few images, so this is the pace of the whole queue, not
 * just of the display. Eight seconds matches the Shopify page's refresh and
 * leaves room for a slow model call to finish before the next request lands.
 */
const POLL_MS = 8000;

/**
 * Fruitless polls to allow before giving up.
 *
 * Three, so a slow model call that spans one tick does not look like a stall.
 */
const IDLE_TICKS_BEFORE_STOP = 3;

const EMPTY_USAGE = {
    current_plan: 'Free',
    available_credits: 0,
    daily_quota: 0,
    daily_quota_remaining: 0,
    monthly_quota: 0,
    monthly_quota_remaining: 0,
    total_images: 0,
    missing_alt_tags: 0,
    queued_images: 0,
    processing_images: 0,
    processed_images: 0,
    failed_images: 0,
    not_queued_images: 0,
};

/** Badge colour and progress for one status. */
const badgeProps = (status) => {
    if (status === STATUS_PROCESSING) return { tone: 'info', progress: 'partiallyComplete' };
    if (status === STATUS_QUEUED) return { tone: 'attention', progress: 'partiallyComplete' };
    if (status === STATUS_PROCESSED) return { tone: 'success', progress: 'complete' };
    if (status === STATUS_FAILED) return { tone: 'critical', progress: 'complete' };

    return { tone: 'warning', progress: 'complete' };
};

const statusLabel = (status) =>
    String(status || '')
        .split('_')
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');

/**
 * An image's name, linking to where a merchant can edit it.
 *
 * Replaces the Shopify app's `ProductListRow`, which built a storefront admin
 * URL out of a product gid. The equivalents here are the attachment's own edit
 * screen and, when WordPress knows it, the post the image was uploaded to.
 */
const ImageName = ({ title, editUrl, parentUrl, compact = false }) => (
    <div className={compact ? 'ml-1 pb-2' : 'px-4 py-2'}>
        <BlockStack gap="050">
            {editUrl ? (
                <Link url={editUrl} external monochrome>
                    <span style={{ fontWeight: 'bold', whiteSpace: 'normal' }}>{title || 'Untitled image'}</span>
                </Link>
            ) : (
                <span style={{ fontWeight: 'bold', whiteSpace: 'normal' }}>{title || 'Untitled image'}</span>
            )}

            {parentUrl && (
                <Link url={parentUrl} external>
                    <InlineStack gap="050" blockAlign="center">
                        <Icon source={ViewIcon} tone="subdued" />
                        <Text variant="bodySm" tone="subdued" as="span">Used on a page</Text>
                    </InlineStack>
                </Link>
            )}
        </BlockStack>
    </div>
);

const TableRow = ({ item, index, selected, onSelectionChange }) => {
    const { smDown } = useBreakpoints();
    const badge = badgeProps(item.status);

    if (smDown) {
        return (
            <IndexTable.Row id={item.id} key={item.id} position={index + 1} selected={selected}>
                <IndexTable.Cell>
                    <div className="flex flex-col space-y-3 p-3">
                        <div className="flex items-start space-x-3">
                            <Checkbox
                                label="Select"
                                labelHidden
                                checked={selected}
                                onChange={(checked) => onSelectionChange('single', checked, item.id, index + 1)}
                            />
                            <Thumbnail source={item.imageUrl} alt={item.altText} size="medium" />
                            <div className="flex-1 min-w-0">
                                <ImageName
                                    title={item.title}
                                    editUrl={item.editUrl}
                                    parentUrl={item.parentUrl}
                                    compact
                                />
                                <div className="ml-1">
                                    <div className="truncate text-sm max-w-56" style={{ width: 'fit-content' }}>
                                        <span style={{ whiteSpace: 'normal', display: 'block', textAlign: 'justify' }}>
                                            {item.altText || 'No alt text yet'}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center justify-between border-t pt-2">
                            <Badge tone={badge.tone} progress={badge.progress} size="small">
                                {statusLabel(item.status)}
                            </Badge>
                            <div className="flex-1 ml-2" onClick={(e) => e.stopPropagation()}>
                                {item.action}
                            </div>
                        </div>
                    </div>
                </IndexTable.Cell>
            </IndexTable.Row>
        );
    }

    return (
        <IndexTable.Row id={item.id} key={item.id} position={index + 1} selected={selected}>
            <IndexTable.Cell>
                <Thumbnail source={item.imageUrl} alt={item.altText} />
            </IndexTable.Cell>

            <IndexTable.Cell>
                <ImageName title={item.title} editUrl={item.editUrl} parentUrl={item.parentUrl} />
            </IndexTable.Cell>

            <IndexTable.Cell>
                <Tooltip content={item.altText || item.message || 'No alt text yet'} preferredPosition="mostSpace">
                    <div className="truncate max-w-xs" style={{ width: 'fit-content' }}>
                        <Text variant="bodyMd" as="span" tone={item.altText ? undefined : 'subdued'}>
                            {item.altText || '—'}
                        </Text>
                    </div>
                </Tooltip>
            </IndexTable.Cell>

            <IndexTable.Cell alignment="start">
                <Tooltip content={item.message} active={item.message ? undefined : false}>
                    <Badge tone={badge.tone} progress={badge.progress}>
                        {statusLabel(item.status)}
                    </Badge>
                </Tooltip>
            </IndexTable.Cell>

            <IndexTable.Cell>
                {/*
                  * A click anywhere in an IndexTable row toggles that row's
                  * checkbox — including a click on a button inside it. So
                  * pressing Generate also ticked the row, which reads as the
                  * button having selected something rather than having done
                  * anything. It does the same to a keyboard user pressing
                  * Enter on the button, which is worse.
                  */}
                <div className="float-end" onClick={(e) => e.stopPropagation()}>
                    {item.action}
                </div>
            </IndexTable.Cell>
        </IndexTable.Row>
    );
};

const AltTag = ({ planDetail, freeCredits = 0, usage: initialUsage }) => {
    const { t } = useTranslation();
    const { smDown } = useBreakpoints();
    const { mode, setMode } = useSetIndexFiltersMode();

    const [images, setImages] = useState([]);
    const [usage, setUsage] = useState({ ...EMPTY_USAGE, ...(initialUsage || {}) });
    const [tableLoading, setTableLoading] = useState(true);
    const [summaryLoading, setSummaryLoading] = useState(!initialUsage);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState(null);

    const [currentPage, setCurrentPage] = useState(1);
    const [lastPage, setLastPage] = useState(1);
    const [queryValue, setQueryValue] = useState('');
    const [selectedTab, setSelectedTab] = useState(0);

    const [currentImage, setCurrentImage] = useState(null);
    const [editedAltText, setEditedAltText] = useState('');
    /*
     * What the Generate modal is about to act on.
     *
     * `null` means the bulk action — whatever is ticked, or every image on
     * every page. An object means one row, and carries whether that row
     * already has alt text, because replacing a description and writing a
     * first one are different requests and read differently to the merchant.
     */
    const [pendingGenerate, setPendingGenerate] = useState(null);
    const [selectAllAcrossPages, setSelectAllAcrossPages] = useState(false);

    const [idleTicks, setIdleTicks] = useState(0);

    const pollTimer = useRef(null);

    const tabs = useMemo(
        () => [
            { content: 'All', id: 'all', isLocked: true },
            { content: 'Missing Alt Text', id: 'missing', isLocked: false },
            { content: 'Processing', id: 'processing', isLocked: false },
            { content: 'Queued', id: 'queued', isLocked: false },
            { content: 'Failed', id: 'failed', isLocked: false },
        ],
        []
    );

    const statusForTab = useCallback((tab) => {
        if (tab === 1) return STATUS_EMPTY_ALT_TEXT;
        if (tab === 2) return STATUS_PROCESSING;
        if (tab === 3) return STATUS_QUEUED;
        if (tab === 4) return STATUS_FAILED;

        return '';
    }, []);

    /* ---------------------------------------------------------------- *
     * Reads
     * ---------------------------------------------------------------- */

    const loadImages = useCallback(async (page = 1, tab = 0, query = '') => {
        setTableLoading(true);
        setError(null);

        try {
            const { data } = await axios.get('/alt-tags/images', {
                params: {
                    page,
                    per_page: ITEMS_PER_PAGE,
                    status: statusForTab(tab),
                    query: query || '',
                },
            });

            const payload = data?.data || {};

            setImages(Array.isArray(payload.data) ? payload.data : []);
            setCurrentPage(payload.current_page || 1);
            setLastPage(payload.last_page || 1);
        } catch (err) {
            setError(err?.message || 'Could not load your images.');
            setImages([]);
        } finally {
            setTableLoading(false);
        }
    }, [statusForTab]);

    const loadUsage = useCallback(async () => {
        setSummaryLoading(true);

        try {
            const { data } = await axios.get('/alt-tags/usage');

            if (data?.data) {
                setUsage((previous) => ({ ...previous, ...data.data }));
            }
        } catch {
            // The cards keep their previous figures. A failed count is not
            // worth an error banner over the table it sits above.
        } finally {
            setSummaryLoading(false);
        }
    }, []);

    useEffect(() => {
        loadImages(1, 0, '');
        loadUsage();
        // Mount only: later loads are driven by the tab, search and pager.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    /* ---------------------------------------------------------------- *
     * The queue
     * ---------------------------------------------------------------- */

    const outstanding = (usage.queued_images || 0) + (usage.processing_images || 0);

    /**
     * Ask the server to generate the next few, then refresh.
     *
     * This is the adaptation that matters: on Shopify the equivalent poll only
     * *watches*, because queue workers are doing the work. Here the poll is
     * what does it.
     */
    const pump = useCallback(async () => {
        try {
            const { data } = await axios.post('/alt-tags/process', {});

            if (data?.data?.usage) {
                setUsage((previous) => ({ ...previous, ...data.data.usage }));
            }

            const moved = (data?.data?.processed || 0) + (data?.data?.failed || 0);

            setIdleTicks((previous) => (moved > 0 ? 0 : previous + 1));
        } catch {
            // Leave the count alone: a single failed slice should not stop a
            // batch, and the next tick tries again.
        }

        await loadImages(currentPage, selectedTab, queryValue);
    }, [currentPage, selectedTab, queryValue, loadImages]);

    const pumpRef = useRef(pump);
    pumpRef.current = pump;

    /*
     * Stop polling once the queue stops moving.
     *
     * A row can be left in `processing` — the request that was working on it
     * died, or the site was deployed mid-batch — and nothing will free it until
     * the stuck sweep reaches it half an hour later. Polling on "is anything
     * outstanding" alone would then fire every eight seconds for that whole
     * half hour, doing nothing, on a page the merchant has left open.
     */
    const stalled = idleTicks >= IDLE_TICKS_BEFORE_STOP;

    useEffect(() => {
        const stop = () => {
            if (pollTimer.current) {
                window.clearInterval(pollTimer.current);
                pollTimer.current = null;
            }
        };

        if (outstanding <= 0 || stalled) {
            stop();

            return undefined;
        }

        if (pollTimer.current) {
            return undefined;
        }

        pollTimer.current = window.setInterval(() => pumpRef.current(), POLL_MS);

        return undefined;
    }, [outstanding, stalled]);

    // Belt and braces: a page unmounting with the interval live would keep
    // generating in the background with nothing to show for it.
    useEffect(
        () => () => {
            if (pollTimer.current) {
                window.clearInterval(pollTimer.current);
                pollTimer.current = null;
            }
        },
        []
    );

    /* ---------------------------------------------------------------- *
     * Selection
     * ---------------------------------------------------------------- */

    const rowIds = useMemo(() => images.map((image) => ({ id: String(image.id) })), [images]);
    const { selectedResources, allResourcesSelected, handleSelectionChange } = useIndexResourceState(rowIds);

    const onSelectionChange = useCallback(
        (selectionType, isSelecting, selection, position) => {
            if (selectAllAcrossPages && !isSelecting) {
                setSelectAllAcrossPages(false);
            }

            handleSelectionChange(selectionType, isSelecting, selection, position);
        },
        [handleSelectionChange, selectAllAcrossPages]
    );

    const totalSelectableCount = useMemo(() => {
        if (selectedTab === 1) return usage.missing_alt_tags || 0;
        if (selectedTab === 2) return usage.processing_images || 0;
        if (selectedTab === 3) return usage.queued_images || 0;
        if (selectedTab === 4) return usage.failed_images || 0;

        return usage.total_images || 0;
    }, [selectedTab, usage]);

    const clearSelection = useCallback(() => {
        setSelectAllAcrossPages(false);
        handleSelectionChange('all', false);
    }, [handleSelectionChange]);

    useEffect(() => {
        if (selectAllAcrossPages && images.length > 0) {
            handleSelectionChange('all', true);
        }
    }, [images, selectAllAcrossPages, handleSelectionChange]);

    /* ---------------------------------------------------------------- *
     * Writes
     * ---------------------------------------------------------------- */

    const openGenerateModal = useCallback((image = null) => {
        setPendingGenerate(
            image
                ? {
                      id: Number(image.id),
                      replacing: '' !== String(image.alt_text || '').trim(),
                  }
                : null
        );
        shopify.modal.show('create-alt-text-modal');
    }, []);

    const handleGenerate = useCallback(async () => {
        const ids = pendingGenerate
            ? [pendingGenerate.id]
            : selectedResources.map((id) => Number(id));

        const acrossPages = selectAllAcrossPages && !pendingGenerate;

        if (!acrossPages && ids.length === 0) {
            shopify.toast.show('Select at least one image.', { isError: true });

            return;
        }

        setWorking(true);

        try {
            /*
             * A row action means "do this one", whatever state it is already
             * in — which is what `force` says to the server. Without it the
             * server skips an image that already has alt text and answers "use
             * Regenerate on the row", pointing at the button just pressed.
             *
             * Deliberately absent from the bulk payload. The server refuses
             * `force` alongside `select_all` in any case, because one press
             * must never rewrite descriptions across a whole Media Library.
             */
            const payload = acrossPages
                ? { select_all: true, status: statusForTab(selectedTab), query: queryValue }
                : { ids, force: Boolean(pendingGenerate) };

            const { data } = await axios.post('/alt-tags/generate', payload);

            shopify.modal.hide('create-alt-text-modal');
            shopify.toast.show(data?.message || 'Queued.');

            if (data?.data?.usage) {
                setUsage((previous) => ({ ...previous, ...data.data.usage }));
            }

            clearSelection();
            setIdleTicks(0);

            /*
             * Start immediately rather than waiting out the first interval:
             * with a handful of images the whole batch is often done before the
             * merchant would otherwise see anything happen at all.
             */
            await pump();
        } catch (err) {
            shopify.toast.show(err?.message || 'Could not queue those images.', { isError: true });
        } finally {
            setWorking(false);
            setPendingGenerate(null);
        }
    }, [
        pendingGenerate,
        selectedResources,
        selectAllAcrossPages,
        selectedTab,
        queryValue,
        statusForTab,
        clearSelection,
        pump,
    ]);

    const handleEditClick = useCallback((image) => {
        setCurrentImage(image);
        setEditedAltText(image.alt_text || '');
        shopify.modal.show('edit-alt-text-modal');
    }, []);

    const handleSaveAltText = useCallback(async () => {
        if (!currentImage) return;

        setWorking(true);

        try {
            const { data } = await axios.post('/alt-tags/update', {
                id: currentImage.id,
                alt_text: editedAltText,
            });

            shopify.modal.hide('edit-alt-text-modal');
            shopify.toast.show(data?.message || 'Saved.');

            setImages((previous) =>
                previous.map((image) =>
                    image.id === currentImage.id
                        ? { ...image, alt_text: editedAltText, status: STATUS_PROCESSED, message: '' }
                        : image
                )
            );

            setCurrentImage(null);
            setEditedAltText('');
            loadUsage();
        } catch (err) {
            shopify.toast.show(err?.message || 'Could not save that alt text.', { isError: true });
        } finally {
            setWorking(false);
        }
    }, [currentImage, editedAltText, loadUsage]);

    /* ---------------------------------------------------------------- *
     * Table plumbing
     * ---------------------------------------------------------------- */

    const handleTabChange = useCallback(
        (tab) => {
            clearSelection();
            setSelectedTab(tab);
            loadImages(1, tab, queryValue);
            loadUsage();
        },
        [clearSelection, loadImages, loadUsage, queryValue]
    );

    const handleSearchChange = useCallback(
        (value) => {
            clearSelection();
            setQueryValue(value);
            loadImages(1, selectedTab, value);
        },
        [clearSelection, loadImages, selectedTab]
    );

    const handleRefresh = useCallback(() => {
        clearSelection();
        loadImages(currentPage, selectedTab, queryValue);
        loadUsage();
    }, [clearSelection, loadImages, loadUsage, currentPage, selectedTab, queryValue]);

    const goToPage = useCallback(
        (page) => {
            clearSelection();
            loadImages(page, selectedTab, queryValue);
        },
        [clearSelection, loadImages, selectedTab, queryValue]
    );

    const tableItems = useMemo(
        () =>
            images.map((image) => ({
                id: String(image.id),
                imageUrl: image.url,
                altText: image.alt_text || '',
                title: image.product?.title || '',
                editUrl: image.edit_url,
                parentUrl: image.product?.parent_url,
                status: image.status,
                message: image.message || '',
                /*
                 * The label follows the row rather than staying "Generate with
                 * AI" for ever. A described image is being *re*described, and
                 * the server's own refusal message tells the merchant to "use
                 * Regenerate on the row" — so a row that only ever offered
                 * "Generate with AI" sent them looking for a button that did
                 * not exist.
                 */
                action: (
                    <ButtonGroup>
                        <Button
                            icon={image.alt_text ? RefreshIcon : MagicIcon}
                            tone="magic"
                            onClick={() => openGenerateModal(image)}
                            disabled={[STATUS_QUEUED, STATUS_PROCESSING].includes(image.status)}
                        >
                            {image.alt_text ? 'Regenerate' : 'Generate with AI'}
                        </Button>
                        <Button icon={EditIcon} onClick={() => handleEditClick(image)}>Edit</Button>
                    </ButtonGroup>
                ),
            })),
        [images, openGenerateModal, handleEditClick]
    );

    const headings = [
        { title: 'Image', alignment: 'start' },
        { title: 'Name', alignment: 'start' },
        { title: 'Alt Text', alignment: 'start' },
        { title: 'Status', alignment: 'start' },
        { title: 'Action', alignment: 'center' },
    ];

    const rowMarkup = tableLoading
        ? Array.from({ length: 5 }, (_, index) => (
            <IndexTable.Row id={`skeleton-${index}`} key={`skeleton-${index}`} position={index + 1}>
                {(smDown ? [0] : headings).map((_unused, column) => (
                    <IndexTable.Cell key={column}>
                        <SkeletonBodyText lines={1} />
                    </IndexTable.Cell>
                ))}
            </IndexTable.Row>
        ))
        : tableItems.map((item, index) => (
            <TableRow
                key={item.id}
                item={item}
                index={index}
                selected={selectedResources.includes(item.id)}
                onSelectionChange={onSelectionChange}
            />
        ));

    const isUnlimitedPlan = planDetail?.data?.current_plan === 'Unlimited';

    /*
     * An unlimited plan can never be out of credits. The ledger still holds a
     * figure behind the scenes — Unlimited is 300,000 a month, not an absent
     * number — but it is not the merchant's concern, and it must not be able to
     * raise the warning banner or grey out the button.
     */
    const outOfCredits = !isUnlimitedPlan && (usage.available_credits || 0) < 1;

    /*
     * What the modal says it is about to do.
     *
     * Three different jobs share this one modal — replace a description, write
     * a first one, or work through a selection — and all three were announced
     * as "Generate alt text for the selected images?", including when nothing
     * was selected at all and a single row's button had been pressed.
     */
    const generatePrompt = useMemo(() => {
        let what;

        if (pendingGenerate?.replacing) {
            what = 'Replace the alt text on this image? The description it has now will be overwritten.';
        } else if (pendingGenerate) {
            what = 'Generate alt text for this image?';
        } else {
            what = 'Generate alt text for the selected images?';
        }

        if (isUnlimitedPlan) {
            return what;
        }

        return `${what} ${
            pendingGenerate
                ? 'It costs one AI credit, refunded if it fails.'
                : 'Each image costs one AI credit, and anything that fails is refunded.'
        }`;
    }, [pendingGenerate, isUnlimitedPlan]);

    return (
        <Box padding={{ xs: '100', sm: '100', md: '0', lg: '0' }}>
            {outOfCredits && (
                <Box paddingBlockEnd="400">
                    <Banner icon={LockIcon} tone="warning" title="No AI credits left this month">
                        <p>
                            Generating alt text costs one credit per image. You can still write
                            alt text by hand, which is always free.{' '}
                            <Button variant="plain" size="slim" onClick={() => router.visit('/Pricing')}>
                                See plans
                            </Button>
                        </p>
                    </Banner>
                </Box>
            )}

            {error && (
                <Box paddingBlockEnd="400">
                    <Banner tone="critical"><p>{error}</p></Banner>
                </Box>
            )}

            <Box className="mb-4">
                <Grid columns={{ xs: 1, sm: 3, md: 3, lg: 3 }} gap="4">
                    {Array.from({ length: 3 }).map((_unused, i) => (
                        <NewCardDesign
                            key={i}
                            index={i}
                            icon={t(`AltTag.AltTagCards.${i}.icon`)}
                            title={t(`AltTag.AltTagCards.${i}.title`)}
                            value={
                                i === 0 && isUnlimitedPlan
                                    ? 'Unlimited'
                                    : usage[t(`AltTag.AltTagCards.${i}.col_name`)]
                            }
                            banner_label={t(`AltTag.AltTagCards.${i}.bannerLabel`)}
                            loading={summaryLoading}
                        />
                    ))}
                </Grid>
            </Box>

            <Box paddingBlockEnd="400">
                <Card padding="0">
                    <IndexFilters
                        queryValue={queryValue}
                        queryPlaceholder="Search image names or alt text"
                        onQueryChange={handleSearchChange}
                        onQueryClear={() => handleSearchChange('')}
                        cancelAction={{ onAction: () => handleSearchChange(''), disabled: false, loading: false }}
                        tabs={tabs}
                        selected={selectedTab}
                        onSelect={handleTabChange}
                        canCreateNewView={false}
                        filters={[]}
                        appliedFilters={[]}
                        onClearAll={() => {}}
                        mode={mode}
                        setMode={setMode}
                        loading={tableLoading}
                    />

                    <div
                        style={{
                            padding: '8px 16px',
                            display: 'flex',
                            flexDirection: smDown ? 'column' : 'row',
                            justifyContent: 'space-between',
                            alignItems: smDown ? 'stretch' : 'center',
                            gap: smDown ? 8 : 12,
                        }}
                    >
                        <Checkbox
                            label={`Select all images across pages (${totalSelectableCount})`}
                            checked={selectAllAcrossPages}
                            disabled={tableLoading || totalSelectableCount === 0}
                            onChange={(checked) => {
                                setSelectAllAcrossPages(checked);
                                handleSelectionChange('all', checked);
                            }}
                        />

                        <InlineStack gap="200" blockAlign="center">
                            {outstanding > 0 && !stalled && (
                                <Text variant="bodySm" tone="subdued" as="span">
                                    {`${outstanding} image${outstanding === 1 ? '' : 's'} still to do…`}
                                </Text>
                            )}

                            {outstanding > 0 && stalled && (
                                <Text variant="bodySm" tone="caution" as="span">
                                    {`${outstanding} image${outstanding === 1 ? '' : 's'} stuck — press Refresh to try again.`}
                                </Text>
                            )}
                            <Button onClick={handleRefresh} variant="secondary">Refresh</Button>
                        </InlineStack>
                    </div>

                    <IndexTable
                        resourceName={{ singular: 'image', plural: 'images' }}
                        promotedBulkActions={[
                            {
                                icon: MagicIcon,
                                content: 'Generate Alt Text with AI',
                                onAction: () => openGenerateModal(null),
                            },
                        ]}
                        itemCount={tableLoading ? 5 : tableItems.length}
                        selectedItemsCount={allResourcesSelected ? 'All' : selectedResources.length}
                        onSelectionChange={onSelectionChange}
                        headings={smDown ? [{ title: 'Image details' }] : headings}
                        condensed={smDown}
                        selectable
                        loading={tableLoading}
                        lastColumnSticky
                        hasZebraStriping={smDown}
                        emptyState={
                            <Box padding="800">
                                <BlockStack gap="200" inlineAlign="center">
                                    <Text variant="headingMd" as="h3" alignment="center">
                                        No images here
                                    </Text>
                                    <Text tone="subdued" as="p" alignment="center">
                                        {queryValue || selectedTab !== 0
                                            ? 'Try another tab, or clear the search.'
                                            : 'Upload an image to your Media Library and it will appear here.'}
                                    </Text>
                                </BlockStack>
                            </Box>
                        }
                    >
                        {rowMarkup}
                    </IndexTable>
                </Card>

                <div style={{ display: 'flex', justifyContent: 'center', margin: '20px' }}>
                    <ButtonGroup variant="segmented">
                        <Button
                            onClick={() => goToPage(currentPage - 1)}
                            disabled={currentPage <= 1 || tableLoading}
                            accessibilityLabel="Previous page"
                        >
                            Previous
                        </Button>
                        <Button
                            onClick={() => goToPage(currentPage + 1)}
                            disabled={currentPage >= lastPage || tableLoading}
                            accessibilityLabel="Next page"
                        >
                            Next
                        </Button>
                    </ButtonGroup>
                </div>

                <div style={{ textAlign: 'center', marginTop: '10px' }}>
                    <Text variant="bodySm">{`Page ${currentPage} of ${lastPage}`}</Text>
                </div>

                <Modal id="edit-alt-text-modal">
                    <TitleBar title="Edit image alt text">
                        <button variant="primary" onClick={handleSaveAltText} loading={working}>
                            Save
                        </button>
                        <button onClick={() => shopify.modal.hide('edit-alt-text-modal')}>
                            Cancel
                        </button>
                    </TitleBar>
                    <div style={{ padding: '20px' }}>
                        <InlineGrid columns={['oneThird', 'twoThirds']} gap="400" alignItems="start">
                            {currentImage && (
                                <Box>
                                    <Thumbnail
                                        source={currentImage.url || ''}
                                        alt={currentImage.alt_text || ''}
                                        size="large"
                                    />
                                </Box>
                            )}
                            <BlockStack gap="300">
                                <TextField
                                    label="Alt text"
                                    labelHidden
                                    placeholder="Describe this image for someone who cannot see it"
                                    value={editedAltText}
                                    onChange={setEditedAltText}
                                    autoComplete="off"
                                    multiline={4}
                                />
                            </BlockStack>
                        </InlineGrid>
                    </div>
                </Modal>

                <Modal id="create-alt-text-modal">
                    <TitleBar
                        title={
                            pendingGenerate?.replacing
                                ? 'Replace this image alt text'
                                : 'AI generated image alt text'
                        }
                    >
                        <button
                            variant="primary"
                            onClick={handleGenerate}
                            loading={working}
                            disabled={outOfCredits}
                        >
                            {pendingGenerate?.replacing ? 'Replace' : 'Generate with AI'}
                        </button>
                        <button
                            onClick={() => {
                                shopify.modal.hide('create-alt-text-modal');
                                setPendingGenerate(null);
                            }}
                        >
                            Cancel
                        </button>
                    </TitleBar>
                    <div style={{ padding: '20px' }}>
                        <BlockStack gap="300">
                            <Text as="p">{generatePrompt}</Text>

                            {/*
                              * Only worth saying when it is a limit. On an
                              * unlimited plan a running total is noise at best,
                              * and at worst reads as a countdown to something
                              * that is not going to happen.
                              */}
                            {!isUnlimitedPlan && (
                                <Text as="p" tone="subdued" variant="bodySm">
                                    {`${usage.available_credits || 0} credits left this month.`}
                                </Text>
                            )}
                        </BlockStack>
                    </div>
                </Modal>
            </Box>
        </Box>
    );
};

AltTag.layout = (page) => <Layout>{page}</Layout>;

export default AltTag;
