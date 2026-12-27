// "Report a data problem" on a district's map (#134, #141): what SLAM's own reports say, and the form's words. The
// checks, the limits and the sending are the shared core's (core/report.js). The report goes to BetaNYC's data-issue
// intake on www.beta.nyc, which files it in a private list.
import { LIMITS, reportBody, sendReport } from './core/report.js';

export { LIMITS };

/**
 * The page's public address, not the one it happens to be served from: the intake takes only
 * https://slam.beta.nyc, so a preview or localhost would fail.
 * @param {string} slug
 */
export const pageUrl = (slug) => `https://slam.beta.nyc/${slug}/map/`;

/** Name and email are optional and sent only when given; `website` is the hidden field a person leaves empty.
 * credit_ok is false: the form does not ask for permission to credit anyone.
 * @param {{slug: string, description: string, name?: string, email?: string, website?: string}} f */
export const feedbackBody = ({ slug, ...f }) => reportBody({ ...f, tool: 'slam', pageUrl: pageUrl(slug), record: 'district-map', creditOk: false });

/** @param {ReturnType<typeof feedbackBody>} body @param {typeof fetch} [f] @returns {Promise<'sent' | 'busy' | 'failed'>} */
export const sendFeedback = async (body, f) => (await sendReport(body, { fetch: f })).kind;

// A busy endpoint (429) shows the same error message, which already says to try again in a minute.
// `sent` is QA's wording (2026-11-24): the endpoint answers 201 even when it quietly drops a report
// (honeypot, spam filter), so the message must not promise that staff read it.
export const FEEDBACK_COPY = {
	button: 'Report a data problem',
	title: 'Report a data problem',
	intro: 'Tell us what looks wrong or is missing.',
	description: 'What is the problem?',
	hint: 'Give the address if you can. You can also tell us what was confusing.',
	name: 'Name (optional)',
	email: 'Email (optional)',
	privacy: 'Your report goes to a private BetaNYC system that only our staff read. Name and email are optional, and we use them only if we need to follow up with you.',
	send: 'Send',
	cancel: 'Cancel',
	close: 'Close',
	sending: 'Sending…',
	sent: 'Thank you. Your report has been sent to BetaNYC.',
	failed: "Your report didn't send. Please try again in a minute, or email it to lab@beta.nyc."
};
