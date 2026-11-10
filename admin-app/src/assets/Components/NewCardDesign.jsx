import React from 'react';
import PropTypes from 'prop-types';
import { Badge, Box, Card, Text, InlineStack, SkeletonDisplayText } from '@shopify/polaris';

/**
 * Stat card for the dashboard. Plain Polaris Card surface; the only accent is
 * the Polaris info badge in the corner.
 */
const NewCardDesign = ({ icon, title, value, banner_label, loading = false }) => {
    return (
        <Card padding="400" borderRadius="300" elevation="1">
            <Box position="relative">
                {banner_label && (
                    <Box className="absolute -top-1 -right-1 z-10">
                        <Badge tone="info">{banner_label}</Badge>
                    </Box>
                )}
                <InlineStack align="space-start" blockAlign="center" gap="400">
                    <div
                        style={{
                            width: '44px',
                            height: '44px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#303030',
                            border: '1px solid #303030',
                        }}
                        className="shrink-0 bg-white rounded-xl shadow-sm"
                    >
                        <Box width="24px" height="24px">
                            <svg className="w-full h-full">
                                <use xlinkHref={`#${icon}`}></use>
                            </svg>
                        </Box>
                    </div>

                    <Box>
                        <InlineStack align="space-between" blockAlign="center" gap="400">
                            <Text variant="headingMd" as="h6">
                                {title}
                            </Text>
                        </InlineStack>

                        <Box style={{ minHeight: '44px' }}>
                            {loading ? (
                                <Box className="pt-2"><SkeletonDisplayText size="large" /></Box>
                            ) : (
                                <Text variant="headingXl" as="h3" fontWeight="bold">
                                    {typeof value === 'number' ? value.toLocaleString() : value}
                                </Text>
                            )}
                        </Box>
                    </Box>
                </InlineStack>
            </Box>
        </Card>
    );
}

NewCardDesign.propTypes = {
    icon: PropTypes.string,
    title: PropTypes.string,
    value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    banner_label: PropTypes.string,
    loading: PropTypes.bool,
};

export default React.memo(NewCardDesign);
