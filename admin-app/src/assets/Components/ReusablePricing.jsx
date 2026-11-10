import PropTypes from 'prop-types';
import { useState, useEffect, memo, useMemo, useCallback } from 'react';
import { Card, Text, Box, Button } from '@shopify/polaris';

const ReusablePricing = ({
    title,
    description,
    PiceingDscrptn,
    CreditsBtn,
    buttonText,
    Checked,
    Unchecked = 'AccUnCheckSolid',
    HeadBtn,
    value,
    discount,
    Month,
    planType,
    additionalText,
    isDisable,
    features,
    FreeBtn,
    InnerCardHeader,
    action
}) => {
    const [isMobile, setIsMobile] = useState(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
        return window.matchMedia('(max-width: 768px)').matches;
    });

    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;

        const mediaQueryList = window.matchMedia('(max-width: 768px)');
        const onChange = (event) => setIsMobile(event.matches);

        if (typeof mediaQueryList.addEventListener === 'function') {
            mediaQueryList.addEventListener('change', onChange);
            return () => mediaQueryList.removeEventListener('change', onChange);
        }

        mediaQueryList.addListener(onChange);
        return () => mediaQueryList.removeListener(onChange);
    }, []);

    const parseNumericFromText = useCallback((text) => {
        if (!text) return null;
        const str = String(text);
        const match = str.match(/(\d{1,3}(?:[.,]\d{3})+|\d+(?:\.\d+)?)(?:\+)?\s*(m|k)?/i);
        if (!match) return null;
        const raw = match[1].replace(/[.,]/g, '');
        let num = parseFloat(raw);
        const suffix = match[2] ? match[2].toLowerCase() : null;
        if (suffix === 'm') num *= 1_000_000;
        if (suffix === 'k') num *= 1_000;
        return isNaN(num) ? null : num;
    }, []);

    const getMultiplierLabel = useCallback((planTitle, planType, featureText) => {
        const txt = String(featureText).toLowerCase();
        if (!txt.includes('ai credits')) return null;
        if (planTitle === 'Standard') return null;
        const val = parseNumericFromText(featureText);
        if (!val) return null;
        // Credits on the Standard plan, which every other plan is compared with.
        const BASES = { monthly: 1000, yearly: 12000 };
        const base = BASES[planType || 'monthly'];
        if (!base || val <= base) return null;
        const ratio = val / base;
        // const formatted = String(Math.round(ratio));
        const formatted = ratio >= 10 ? String(Math.round(ratio)) : String(Number(ratio.toFixed(1)).toString());
        return `${formatted}x more`;
    }, [parseNumericFromText]);

    const highlightParts = useCallback((text) => {
        const str = String(text);
        const lower = str.toLowerCase();
        let regex = null;
        if (lower.includes('ai credits')) {
            regex = /(unlimited|\d{1,3}(?:[.,]\d{3})+|\d+)(?:\+)?/i;
        } else if (lower.includes('support response')) {
            regex = /(priority|faster)/i;
        }
        if (!regex) return str;
        const m = regex.exec(str);
        if (!m) return str;
        const start = m.index;
        const end = start + m[0].length;
        return (
            <>
                {str.slice(0, start)}
                <span style={{ fontWeight: 700, 'fontSize': '13.5px' }}>{str.slice(start, end)}</span>
                {str.slice(end)}
            </>
        );
    }, []);

    const featureNodes = useMemo(() => {
        if (!features) return null;
        return features.map((feature, index) => {
            const multiplier = getMultiplierLabel(title, planType, feature?.feature);
            return (
                <Box
                    key={index}
                    className={`flex items-center my-1 gap-2`}
                    style={feature.available ? { opacity: 1 } : { opacity: 0.5 }}
                >
                    <Box style={{ width: '14px', height: '14px', marginRight: '3px', marginTop: '2px' }}>
                        <svg className="w-full h-full" style={{ fill: feature.available ? '#03c003' : 'red', stroke: feature.available ? '#03c003' : '' }}>
                            <use xlinkHref={`#${feature.available ? Checked : Unchecked}`}></use>
                        </svg>
                    </Box>
                    <Text variant="bodyMd" as="p">
                        {highlightParts(feature?.feature)}
                        {multiplier && <span className="ml-3 text-[#03c003] font-semibold text-[13.5px]">{multiplier}</span>}
                    </Text>
                </Box>
            );
        });
    }, [features, title, planType, Checked, Unchecked, getMultiplierLabel, highlightParts]);

    const innerContent = (
        <Box>           
            <Box className='p-3'>
                <div className={title != "Free" ? 'flex flex-col' : 'flex items-center gap-2'}>
                    <Box className={`flex gap-2 ${PiceingDscrptn || CreditsBtn ? 'items-start' : 'items-center'} ${FreeBtn ? 'p-0' : ''}`}>
                        <Box>
                            <Box><Text variant="headingLg" as="h5">{title}</Text></Box>
                            <Box className="mt-1"><Text variant="bodyMd" as="p">{description}</Text></Box>                   
                        </Box>
                    </Box>

                    {/* show discount button */}

                    {HeadBtn && (
                        <Box className={title != "Free" ? 'mt-3 flex flex-col items-end' : 'mr-0 ml-auto'}>
                            {title != "Free" ? 
                            <>

                                {value !== undefined && (
                                    <div>
                                        <div className='flex items-center gap-2'>
                                            {discount !== "0" && <span style={{color: 'gray', textDecoration: 'line-through', textDecorationColor: 'black'}}><Text variant="headingMd" as="h6">{discount}</Text></span>}
                                            <Text variant="heading2xl" as="h3">{value}</Text>
                                            {Month}
                                        </div>
                                        <div className='text-end'>
                                            {discount === "0" ? "Billed monthly" : "Billed annually"}
                                        </div>
                                    </div>
                                )}
                            
                            </>
                            :
                            <>
                                <Button  size="large" variant={FreeBtn ? undefined : 'primary'} disabled={isDisable} onClick={action}>
                                    {buttonText}
                                </Button>
                            </>
                            }
                            
                        </Box>
                    )}

                </div>

            </Box>

            {/* {divider && <Divider borderColor='border' />} */}

            <div className='my-0'>

                {/* select plan button */}
                {(buttonText && title != "Free") && (
                    <Box className='px-2'>
                        <Button size="large" variant="primary" fullWidth disabled={isDisable} onClick={action}>
                            {buttonText}
                        </Button>
                    </Box>
                )}

                {additionalText !== undefined && (
                    <Box className="text-center mt-1">
                        <Text variant="headingSm" as="h6">
                            {additionalText}
                        </Text>
                    </Box>
                )}

            </div>

            {/* Features List */}
            <Box className={`${PiceingDscrptn || CreditsBtn ? '' : 'px-3 pt-2 pb-2'} ${FreeBtn ? 'px-3 py-0' : ''}`} style={{marginTop: title === "Free" ? '-15px' : '0px'}}>
              
                {/* <Box className="my-2">
                    <Text variant="headingMd" as="h6">Includes:</Text>
                </Box> */}
                <Box className={title === "Free" && !isMobile ? 'flex justify-between flex-wrap ' : ''}>
                    {featureNodes}
                </Box>
            </Box>

            {/* select plan button */}

            {/* {(buttonText && title != "Free") && (
                <Box className='p-2'>
                    <Button size="large" variant="primary" fullWidth disabled={isDisable} onClick={action}>
                        {buttonText}
                    </Button>
                </Box>
            )} */}
        </Box>
    );

    return (                  
        <Box style={InnerCardHeader || title === "Free" || isMobile ? {height:"fit-content"} : {height:"fit-content", "marginTop":"30px"}} className={InnerCardHeader ? 'border-[2px] border-black rounded-[0.79rem] overflow-hidden bg-[#ffffff] shadow-[inset_-0.0625rem_0rem_0.0625rem_0rem_rgba(26,26,26,0.122),inset_0.0625rem_0rem_0.0625rem_0rem_rgba(26,26,26,0.122),inset_0rem_0.125rem_0.0625rem_0rem_rgba(26,26,26,0.2)]' : ''}>
            <Box className={InnerCardHeader ? 'border-[2px] border-black bg-black text-white text-center pb-1 flex gap-2 justify-center' : ''}>
                <Text variant="headingMd" as="h6">{InnerCardHeader}</Text>
                {/* {title === 'Enterprise' && (<Badge size="small" tone='info'>100% Customized.</Badge>)}    */}
            </Box>
            {InnerCardHeader ? 
            (                    
                innerContent                    
            ) 
            : 
            (    
                    <div style={{position: 'relative'}}>
                    {(!isMobile && title === 'Unlimited') && (                       
                        <div style={{position: 'absolute', top: '-14px', right: '18px', zIndex: 1}}>
                                <div className="text-xs rounded-full px-3 py-1 bg-[#03c003] text-white font-medium">
                                    <div className="flex items-center gap-1 min-w-[60px] min-h-[16px] sm:min-w-[70px] justify-center">
                                        Recommended
                                    </div>
                                </div>                                 
                        </div>                        
                    )}                                                      
                    <Card padding={0} borderRadius="0">                         
                        {innerContent}
                    </Card>  
                </div>                       
            )}
        </Box>                         
    );
};

ReusablePricing.propTypes = {
    title: PropTypes.string,
    description: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
    PiceingDscrptn: PropTypes.string,
    CreditsBtn: PropTypes.string,
    buttonText: PropTypes.string,
    Checked: PropTypes.string,
    Unchecked: PropTypes.string,
    HeadBtn: PropTypes.string,
    value: PropTypes.oneOfType([PropTypes.string, PropTypes.number, PropTypes.node]),
    discount: PropTypes.string,
    Month: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
    planType: PropTypes.oneOfType([PropTypes.string, PropTypes.oneOf(['monthly', 'yearly'])]),
    additionalText: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
    isDisable: PropTypes.bool,
    features: PropTypes.arrayOf(
        PropTypes.shape({
            feature: PropTypes.string,
            available: PropTypes.bool,
        })
    ),
    FreeBtn: PropTypes.oneOfType([PropTypes.bool, PropTypes.string]),
    InnerCardHeader: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
    action: PropTypes.func,
};

export default memo(ReusablePricing);
