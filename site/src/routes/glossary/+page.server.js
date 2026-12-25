import { readData } from '#lib/server/data.js';

/** Ring radii for the "Distance rings" entry (#111): the manifest's own, as on the map page. The rest
 * is the Rules section: the law's text and how SLAM measures (#60). */
export function load() {
	const { rules, cannabis_rules, cannabis_school_ft, cannabis_worship_ft, list_ft, liquor_count_ft, license_counties, worship_classes, religious_classes, class_labels } =
		readData('manifest.json').schools_worship;
	return {
		ring_ft: { list_ft, cannabis_school_ft, cannabis_worship_ft },
		rules, cannabis_rules, cannabis_school_ft, cannabis_worship_ft, list_ft, liquor_count_ft, license_counties, worship_classes, religious_classes, class_labels
	};
}
