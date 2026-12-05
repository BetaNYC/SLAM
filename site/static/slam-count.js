// SLAM's settings for the BetaNYC visit counter (betanyc-count.js, GoatCounter, no cookies).
// README, "Visit counting"; About, "What we measure about visits". Tested in
// site/tests/visitCount.test.js and site/e2e/visit-count.spec.js.
//
// Loaded from src/app.html with `defer`, BEFORE betanyc-count.js, so that:
// - window.betanycCountManual is set before the counter loads (SvelteKit changes pages without a
//   full load, so pages are counted by hand);
// - the first page is counted once at DOMContentLoaded (deferred scripts all run before it fires,
//   so betanyc-count.js is ready by then). This also counts the What's changed page, which ships
//   with no SvelteKit client;
// - every later page is counted from afterNavigate in src/routes/+layout.svelte, which calls
//   window.slamCount().
//
// What SLAM changes from the counter's defaults:
// - Address pages count as /address/ with a fixed title. Their <title> is the street, and an old
//   /address/<id>/ link carries an id that maps to a street through the public data files.
// - Everything else is the counter's default: host + path, never the ?query (the address page's
//   ?id= and search note, the map's ?lon=&lat=) or the #hash (the map's view and selected
//   address). Other titles carry only a district or a fixed page name.
(function (root) {
	'use strict';

	var ADDRESS_TITLE = 'Address — SLAM v2 prototype';

	/** Is this path an address page? Any path with an `address` segment, at any base path. */
	function isAddressPath(pathname) {
		return /(^|\/)address(\/|$)/.test(pathname || '');
	}

	/** The path and title to count for a page: { path: host + path, title }. */
	function countFields(href, title) {
		var u;
		try { u = new URL(href); } catch (e) { return { path: '', title: '' }; }
		if (isAddressPath(u.pathname)) {
			var path = u.pathname.replace(/(^|\/)address(\/.*)?$/, '$1address/');
			return { path: u.hostname + path, title: ADDRESS_TITLE };
		}
		return { path: u.hostname + u.pathname, title: String(title || '') };
	}

	var api = { ADDRESS_TITLE: ADDRESS_TITLE, isAddressPath: isAddressPath, countFields: countFields };
	if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; } // Node tests

	root.betanycCountManual = true;

	/** Count the current page once. Does nothing until betanyc-count.js has loaded. */
	root.slamCount = function () {
		if (typeof root.betanycCount !== 'function') return null;
		return root.betanycCount(countFields(root.location.href, root.document.title));
	};

	// With `defer`, this runs while readyState is 'interactive' and before DOMContentLoaded.
	if (root.document.readyState === 'complete') root.slamCount();
	else root.document.addEventListener('DOMContentLoaded', function () { root.slamCount(); });
})(typeof window !== 'undefined' ? window : this);
