// Every switch on the district map: its key, its words in Map options and its words in the strip's key.
/** The records, by law. @type {{h: string, rows: string[][]}[]} */
export const RECORDS = [
	{ h: 'Liquor', rows: [['liquor_active', 'Active licenses', 'Liquor'], ['liquor_pending', 'Pending applications', 'Liquor, pending'], ['liquor_inactive', 'Past licenses', 'Liquor, past']] },
	{ h: 'Cannabis', rows: [['cannabis_retail', 'Registered retail dealers', 'Cannabis shop'], ['cannabis_license', 'Licenses, issued or in process', 'Cannabis license']] },
	{ h: 'Outdoor dining', rows: [['dining_out', 'Outdoor dining permits', 'Outdoor dining']] }
];
export const RECORD_ROWS = RECORDS.flatMap((g) => g.rows);
/** The last word is where the district's counts have it. */
export const PLACES = [['school', 'Schools (K-12)', 'School', 'schools'], ['worship', 'Houses of worship', 'House of worship', 'worship'], ['religious', 'Other religious property', 'Other religious', 'religious']];
