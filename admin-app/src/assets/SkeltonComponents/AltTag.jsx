import React from 'react';
import {
  Box,
  Card,
  SkeletonBodyText,
  SkeletonDisplayText,
  SkeletonThumbnail,
  Grid
} from '@shopify/polaris';

function AltTagSkeleton() {

  const SkeletonCard = ({ lines }) => (
    <Card sectioned>
      <SkeletonDisplayText size="small" />
      <Box className="mt-4"><SkeletonBodyText lines={lines} /></Box>     
    </Card>
  );

  return (
    <Box className="mb-2">

      {/* <Box className='mb-4'>
        <SkeletonCard lines={2} />
      </Box> */}

      <Grid columns={{ xs: 1, sm: 3, md: 3, lg: 3 }} columnGap="4">
        {[...Array(3)].map((_, index) => (
          <SkeletonCard key={index} lines={1} />
        ))}
      </Grid>
      
      <div className='mt-4'>
        <Card padding={100}>
          <div className="m-3"><SkeletonBodyText lines={1} /></div>
          <div className="m-3"><SkeletonBodyText lines={1} /></div>
          {/* <div className="m-3"><SkeletonBodyText lines={1} /></div> */}
          
          {/*
            Five rows. It drew 30, which is a full Shopify product list and
            came to 2160px against a real screen of 490 — four times the page.
            A media library can of course be longer than five; short is the
            safe direction, because the page then grows into the placeholder
            rather than collapsing out of it.
          */}
          {[...Array(4)].map((_, index) => (
            <div key={index} className='m-3 flex items-center my-6'>
              <SkeletonThumbnail size="small" />
              {[...Array(4)].map((_, i) => (
                <div key={i} style={{ flex: i === 0 ? 1 : 'none' }}>
                    <div className="ml-3"><SkeletonBodyText lines={1} /></div>
                    <div className="ml-3 mt-2"><SkeletonBodyText lines={1} /></div>
                </div>
              ))}
            </div>
          ))}
        </Card>
        <div className='flex justify-center mt-2'>
          <div className="m-3" style={{width: '100px'}}><SkeletonDisplayText size="small" /></div>
        </div>
        <div className='flex justify-center'>
          <div style={{width: '60px'}}><SkeletonBodyText lines={1} /></div>
        </div>
      </div>
    </Box>
  );
}

export default AltTagSkeleton;