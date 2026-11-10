import React from 'react';
import {
    Box,
    SkeletonBodyText,
    SkeletonDisplayText,
    Card,
    Grid,
} from '@shopify/polaris';

const SkeletonCard = ({ size, lines }) => (
    <Card sectioned>
        <SkeletonDisplayText size={size} />
        <br />
        <SkeletonBodyText lines={lines} />
    </Card>
);

const SkeletonGrid = ({ columns, count, size, lines }) => (
    <Grid columns={columns}>
        {[...Array(count)].map((_, index) => (
            <SkeletonCard key={index} size={size} lines={lines} />
        ))}
    </Grid>
);

function AuditSkeleton() {

    return (
        <>
          {/* Card wrapping header visuals and form section to mirror body */}
          <div className="relative">
            <Card>
              {/* Header section */}
              <div className="flex flex-col items-center text-center bg-white pt-6">
                <div className="relative mb-6">
                  {/* Circle visual placeholder */}
                  <div className="w-24 h-24 mx-auto rounded-full" style={{ backgroundColor: '#f6f6f7', border: '1px solid #e1e3e5' }}></div>
                </div>

                {/* Divider line placeholder */}
                <Box className="mt-8 w-full max-w-md mx-auto">
                  <SkeletonBodyText lines={1} />
                </Box>
              </div>

              {/* Form section */}
              <div className="max-w-2xl mx-auto px-4 py-8">
                <div className="bg-white rounded-xl p-6 border border-gray-200">
                  <div className="flex items-start mb-6">
                    <Box className="mr-4 mt-0.5"><SkeletonBodyText lines={1} /></Box>
                    <div>
                      <SkeletonDisplayText size="medium" />
                      <div className="mt-2"><SkeletonBodyText lines={1} /></div>
                    </div>
                  </div>

                  {/* URL field and CTA button placeholders */}
                  <div className="space-y-5">
                    <div>
                      <SkeletonBodyText lines={1} />
                      <div className="mt-2"><SkeletonBodyText lines={1} /></div>
                    </div>
                    <div className="flex justify-end">
                      <Box style={{ width: '160px' }}>
                        <SkeletonBodyText lines={1} />
                      </Box>
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </>
    );
}

export default AuditSkeleton;
