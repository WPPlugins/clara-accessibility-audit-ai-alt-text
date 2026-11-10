/**
 * Page wrapper.
 *
 * The Shopify app's Layout renders a header and banners around every screen.
 * None of them applies here: WordPress's own admin menu is the navigation.
 *
 * The wrapper itself stays, because every ported page renders `<Layout>` and
 * keeping that contract is what lets those pages remain ports.
 */

import PropTypes from 'prop-types';

const Layout = ({ children }) => <>{children}</>;

Layout.propTypes = {
  children: PropTypes.node,
};

export default Layout;
