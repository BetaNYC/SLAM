import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';

/** The rules are a section of the Glossary now. Saved links to this page still work. */
export function load() {
	redirect(308, resolve('/glossary', {}) + '/#rules-h');
}
