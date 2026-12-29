# What's changed

This page lists the changes to SLAM, the Street License and Activity Map, that a reader would notice: new pages and maps, new data, data fixes, and corrections when we published something wrong. Newest first. Routine data refreshes are not listed. SLAM began in 2018 as the SLA Mapper; entries before November 2026 are about that first SLAM, and they are one entry per release, taken from its change log, commits and issues.

- **History begins:** 2018-07-11, the first version in the first SLAM's change log. Work on SLAM started on June 29, 2018. Dates before November 2026 are the day the change log or the commit recorded the change. Corrections made before 2026 may be missing.
- **Data refresh:** nightly from NYC Open Data and data.ny.gov, since November 6, 2026

To report a bug in SLAM, or to ask for a new feature, [open an issue on GitHub](https://github.com/BetaNYC/SLAM/issues).

## 2026-12-29: A link to a map keeps the address you looked up

- **Tags:** Site
- **What changed:** When you look up an address on a district's map, the page's link has that address in it, as it does when you tap one. Copy the link from the top of your browser to share it, and it opens the same map with that address's card. Since December 27, an address you typed stayed out of the link until you pressed "Copy a link to this address"; that was a mistake. The button is still there. An address you look up on the front page now opens on the district's map too, when you press "Open this district's map". "Near me" has not changed: where you are is never in the link and never saved. The visit counter still never gets an address.
- **If you used the old numbers:** No count changed. Old links work as before.
- **More detail:** [Issue 182](https://github.com/BetaNYC/SLAM/issues/182)

## 2026-12-29: Pick 311 dates by year, then month

- **Tags:** Site
- **What changed:** On a district's map, the dates of 311 complaints are four menus now: start year, start month, end year and end month, as on BoardStat. Before, each menu had every month of every year in one long list. If you pick a start after the end, the other one moves with it and the map says so. Map options on the front page now says why it has no dates: licenses, outdoor dining and street events are lists of what is on file now. It also says why Manhattan is first in the lists of districts: the City numbers the boroughs that way. The map still opens on the whole city.
- **If you used the old numbers:** No count changed. Old links with dates work as before.
- **More detail:** [Issue 180](https://github.com/BetaNYC/SLAM/issues/180)

## 2026-12-27: The street map is the one BoardStat uses

- **Tags:** Site
- **What changed:** The streets under every SLAM map now come from OpenStreetMap, drawn in grays by Protomaps, as on BoardStat. Before, they came from the City's street map. Dots for schools and houses of worship, and the circles for 311 complaints, have a dark edge now, so they stand out on the gray. Names of small streets show a little later as you zoom in.
- **If you used the old numbers:** No count changed. Links and downloads work as before.
- **More detail:** [Issue 178](https://github.com/BetaNYC/SLAM/issues/178)

## 2026-12-27: About is easier to read, and SLAM has its own fonts

- **Tags:** Site
- **What changed:** The About page says once, at the top, when the data was updated and which days the 311 complaints cover. It says each thing in one place, its list of datasets fits a phone, and every section has a link back to the list of sections, which stays beside the text on a wide screen. Each dataset now names the agency that publishes it; the date it last changed is on the dataset's own page. About and this page no longer have the address search on top. Every page now loads BetaNYC's two fonts, Poppins and Roboto, from SLAM itself. Before, most people saw their computer's own font.
- **More detail:** [Issue 170](https://github.com/BetaNYC/SLAM/issues/170)

## 2026-12-27: Maps and lists open faster, most of all on a phone

- **Tags:** Site
- **What changed:** SLAM was rebuilt inside so that it loads less. On a slow phone, a busy district's map is ready in about 6 seconds, down from about 10, and its totals show in under 3 seconds, down from about 6. Each tab of a district's list now loads by itself. If something does not load, the page says so and has a "Try again" button. An address you type on a map now stays out of the page's link. To share it, press "Copy a link to this address" on its card. In 3D, the map now opens with every column squeezed until the tallest one fits; "See big disks" makes the disks bigger, and tall columns then go on past the screen.
- **If you used the old numbers:** No count changed. Old links and downloads work as before, and a 3D link opens with the disks it was shared with. A list's CSV button waits until all of its rows are here.
- **More detail:** [Issue 170](https://github.com/BetaNYC/SLAM/issues/170)

## 2026-12-25: Full-screen district maps, and one look for every page

- **Tags:** Site
- **What changed:** Every district's map now fills the screen, like the front page. It opens with liquor and 311 complaints on; Map options has everything else, and each kind of 311 complaint and each kind of place has its own switch. You can pick the months for 311 complaints, by menu or by dragging across the bars. In 3D, each spot's complaints stand up in a column, one disk for each complaint, with no limit; before, a stack stopped at 12. "See whole tower" makes the tallest one fit. Tap a license to see its type, status and dates, or a school or house of worship to see only its own rings. A link keeps your dates and the open card too. "Report a data problem" goes to BetaNYC. Every page now has the same bar on top, and SLAM is no longer called a prototype.
- **If you used the old numbers:** No count changed. Old map links open the new map at the same place with the same layers, and the test map for Brooklyn 9 opens the new one. On a flat map, 311 complaints are now a circle for each spot, not a stack of chips.
- **More detail:** [Issue 141](https://github.com/BetaNYC/SLAM/issues/141)

## 2026-12-25: The data comes through data.beta.nyc

- **Tags:** Data
- **What changed:** SLAM now reads its City and State data through [data.beta.nyc](https://data.beta.nyc/group/slam), BetaNYC's data server, which copies each dataset every night. The datasets and how SLAM counts are the same. About still names each dataset, its publisher, and when it was last updated there. If data.beta.nyc has a problem, SLAM goes back to the City or the State for that night.
- **If you used the old numbers:** No count changed because of this.
- **More detail:** [Issue 160](https://github.com/BetaNYC/SLAM/issues/160)

## 2026-12-25: A shorter menu

- **Tags:** Site
- **What changed:** The menu on the front page now has four things: Map, List, About and Glossary. This page, What's changed, is linked from About. The Rules page is now a section of the Glossary, with the same text: what the liquor and cannabis laws say, and how SLAM measures. Old links to the Rules page open that section. The Glossary also starts with a list of its sections, and each section has a link back to the top.
- **More detail:** [Issue 158](https://github.com/BetaNYC/SLAM/issues/158)

## 2026-12-25: Near me: what is around you

- **Tags:** Site
- **What changed:** The front page and every district map have a "Near me" button. On the front page it shows the community district you are in. On a district map it counts what is within 1,000 feet of you in that district: liquor licenses and applications, cannabis, outdoor dining and 311 complaints, with the closest of each. SLAM asks for your location only when you press the button, once each time. It never saves your location, sends it, or puts it in the link. If you say no, you can still type an address.
- **More detail:** [Issue 156](https://github.com/BetaNYC/SLAM/issues/156)

## 2026-12-25: The front page is a map of the whole city

- **Tags:** Site
- **What changed:** SLAM now opens on a map of New York City in place of a page of boxes. Each community district shows its number, and darker means more. A menu picks what to count: pending liquor applications, active liquor licenses, cannabis, outdoor dining or street events. Tap a district, pick it from a list, or find an address or neighborhood, and SLAM shows its counts with links to its own map and list. The List tab has the same numbers as a table you can sort. Parks and airports are gray. Neighborhood names come from the Department of City Planning.
- **If you used the old numbers:** No count changed. An address near a district line is in both districts, so do not add districts together to get a borough or city total. Links to a district or an address work as before.
- **More detail:** [Issue 152](https://github.com/BetaNYC/SLAM/issues/152)

## 2026-12-24: SLAM covers the whole city

- **Tags:** Data, Site, Correction
- **What changed:** SLAM now has all 59 community districts, and the 12 parks and airports that are in none of them, such as Prospect Park and JFK. Around an address by the city line, it also counts active liquor licenses in Nassau and Westchester. While checking the new boroughs we fixed mistakes in where things are. The State's map puts some licenses far from their real address: across the city, 98 addresses would have been in the wrong district, and three licenses at Tavern on the Green would have been in Brooklyn. SLAM goes by the City's address file for those. Licenses at JFK and LaGuardia that have no map spot are now listed under the airport. Licenses the State files with no county, or under a county outside the city, used to be left out, and so were 182 complaints 311 has a map spot but no community board for; now they are in. Cannabis shops are now where their license says they are. The State's list of registered dealers sometimes has the owner's address instead, and 22 shops were in the wrong spot. SLAM also misread some street numbers written in two parts, such as "81 01 7th Avenue" for 8101. The Health Department gives no community board for 799 restaurants, and SLAM left those out too. Now 362 of them are in a district by their address, 92 of those in Manhattan 10 (Central Harlem); the other 437 have no address SLAM can place.
- **If you used the old numbers:** Manhattan 10 went from 200 restaurants to 292. Other counts can be a little higher in districts that were already here, because of those added rows and because each address on a line with a new neighbor now brings all its 311 complaints and outdoor dining with it. Most records at an address on a line are counted in both districts, so do not add districts together to get a borough or city total.
- **More detail:** [Issue 92](https://github.com/BetaNYC/SLAM/issues/92)

## 2026-12-24: All of Manhattan is in SLAM

- **Tags:** Data, Site, Correction
- **What changed:** SLAM now covers all 12 Manhattan community districts and Central Park. Before, it had only Manhattan 1 and 6. Brooklyn 1, 4 and 9 and Bronx 2 are still here, and the rest of the city comes next, one borough at a time. The home page now lists districts by borough. Parks and airports that are in no community district go by City Planning's own names, such as Central Park. We also fixed mistakes we found while checking Manhattan. The State's map puts some licenses far from their real address, so 15 addresses would have been in the wrong district and three licenses in none. SLAM now goes by the City's address file for those. Five cannabis shops that SLAM could not place are now listed, and about a dozen more are matched to their building. And a license the State lists twice is shown once.
- **If you used the old numbers:** Two Midtown addresses, 7 West 51st Street and 127 West 28th Street, are no longer listed in Manhattan 1. Addresses on a district line now bring all their 311 complaints and outdoor dining with them, so counts went up where a neighboring district was added: 311 complaints since 2022 went from 5,732 to 5,908 in Manhattan 1 and from 4,875 to 5,418 in Manhattan 6. Most records at an address on a line are counted in both districts (restaurant grades are counted in one), so do not add districts together to get a borough total.
- **More detail:** [Issue 92](https://github.com/BetaNYC/SLAM/issues/92)

## 2026-12-24: Address pages are grouped by place

- **Tags:** Site, Correction
- **What changed:** Address pages now open with quick answers, then what is at the address, then what is around it. Old licenses, past health grades and older certificates are one tap away, and the long notes are together at the bottom. Every distance is in feet. "Nearby" is now 500 feet for everything; it was 150 meters, about 492 feet. We also fixed two mistakes. The nearby list left out liquor and cannabis licenses across the line of a district SLAM does not cover yet, such as 75 Varick Street near 200 Hudson Street; now it lists them. Outdoor dining and 311 complaints there are still left out, and the page says so. Five pages were also missing licenses at the same building that the State's map puts somewhere else.
- **If you used the old numbers:** Counts of nearby 311 complaints can be a little higher, because 500 feet is a little farther. At 32 White Street, Manhattan, the count of other addresses with an on-premises liquor license within about 500 feet went from 18 to 17, because one of them is the same building.
- **More detail:** [Issue 148](https://github.com/BetaNYC/SLAM/issues/148)

## 2026-12-23: Which liquor licenses the 200-foot rule is about

- **Tags:** Site, Correction
- **What changed:** The Glossary said the State's 200-foot school and worship rule is about on-premises licenses, like bars and restaurants. It is also about liquor and wine stores. The Glossary, the rules page and the map's ring labels now say so. Address pages now sort each active or pending liquor license there: the rule is about this kind, it is not (such as a grocery store that sells beer), or SLAM can't tell. The map link on an address page no longer turns on the liquor rings when none of the licenses there are the kind the rule is about.
- **If you used the old numbers:** No count or distance changed.
- **More detail:** [Issue 92](https://github.com/BetaNYC/SLAM/issues/92)

## 2026-12-23: Liquor licenses with no map spot are listed

- **Tags:** Data, Site
- **What changed:** The State's data gives some liquor licenses no map spot, or one outside the city. SLAM used to leave those out without saying so. Now it looks each address up in the City's address file. If that puts it in a district, the license is listed there, with a note saying SLAM placed it. If not, the license is on a new page, "Liquor licenses with no location." Each district's liquor list says how many there are in its borough.
- **More detail:** [Issue 92](https://github.com/BetaNYC/SLAM/issues/92)

## 2026-12-04: SLAM counts visits, without cookies and without addresses

- **Tags:** Site
- **What changed:** SLAM now counts visits with GoatCounter, an open-source counter that sets no cookies, so BetaNYC can see which pages and districts people use. For each page it sends the page address without anything after a ? or #, the page title, the site you came from and your screen width. Every address page counts as the same page, with the title "Address", so no address you look up is sent. GoatCounter works out the country from your IP address and does not store it. The About page explains it under "What we measure about visits".

## 2026-11-24: The second map opens on a gray street map, with a choice of three

- **Tags:** Site
- **What changed:** The test map of Brooklyn Community District 9 (slam.beta.nyc/bk-cd9/map2/) now opens on the gray street map BoardStat uses, built from OpenStreetMap data by Protomaps, so the dots stand out. Buttons on the left switch to the City's own map (NYC OTI) or to OpenStreetMap. The district map is unchanged.
- **More detail:** [The change](https://github.com/BetaNYC/SLAM/pull/136) · [Issue 134](https://github.com/BetaNYC/SLAM/issues/134)

## 2026-11-24: A second map layout for Brooklyn Community District 9, to try out

- **Tags:** Site
- **What changed:** A test map of Brooklyn Community District 9 at slam.beta.nyc/bk-cd9/map2/, for Board 9 to try. It has the same data as the district map, laid out like BetaNYC's map of Manhattan's privately owned public spaces: a layer panel on the right, where each layer has its own on/off button, and a bar of totals and a 311 chart by year along the bottom. Both can be hidden for a full-screen map. A "Send feedback" button sends comments to BetaNYC. The district map is unchanged.
- **More detail:** [Issue 134](https://github.com/BetaNYC/SLAM/issues/134)

## 2026-11-20: Map: 311 complaints stand up in 3D when you tilt the map

- **Tags:** Site
- **What changed:** Tilt the district map (drag with the right mouse button or with Ctrl held, or with two fingers on a phone) and the stacked 311 chips stand up as 3D discs, one per complaint, so a busy address becomes a column that turns with the map. Looking straight down, the chips are flat, as before. The compass button lays the map flat again, and a link to a tilted map opens tilted.
- **More detail:** [The change](https://github.com/BetaNYC/SLAM/pull/133) · [Issue 132](https://github.com/BetaNYC/SLAM/issues/132)

## 2026-11-08: Three more community districts: Brooklyn 1, Manhattan 6 and Bronx 2

- **Tags:** Data
- **What changed:** SLAM now covers six community districts: Manhattan 1 and 6, Bronx 2, and Brooklyn 1, 4 and 9. Boards are added one at a time when they ask, while SLAM is a prototype.
- **More detail:** [Brooklyn 1, Manhattan 6 and Bronx 2](https://github.com/BetaNYC/SLAM/pull/127) · [Brooklyn 9](https://github.com/BetaNYC/SLAM/pull/125)

## 2026-11-08: Addresses on a district line are listed in both districts

- **Tags:** Data
- **What changed:** An address within 100 feet of the line between two districts is now listed in both, and its page says so, for example "On the line between Brooklyn CD 3 and CD 4". SLAM also knows the 12 Joint Interest Areas, the large parks and airports outside every community district, so each can be listed as its own district later.
- **More detail:** [The change](https://github.com/BetaNYC/SLAM/pull/121)

## 2026-11-08: Every date and ID the State publishes for a liquor license

- **Tags:** Data, Site
- **What changed:** Each liquor license on an address page now shows every date and ID the State publishes for it, including when it was first issued and last issued. The State does not publish hours or method of operation, and the page says so.
- **More detail:** [The change](https://github.com/BetaNYC/SLAM/pull/120) · [Issue 63](https://github.com/BetaNYC/SLAM/issues/63)

## 2026-11-08: Easier to use with a keyboard and on a phone

- **Tags:** Site
- **What changed:** Wide tables can be scrolled with the keyboard, and on a phone they scroll sideways instead of squeezing their rows. On a phone the map opens with its Layers box closed, so the map is on the first screen. Every change to the site is now checked for accessibility before it goes live.
- **More detail:** [The change](https://github.com/BetaNYC/SLAM/pull/122) · [Issue 53](https://github.com/BetaNYC/SLAM/issues/53)

## 2026-11-07: Map: distance rings, a Reset button and clearer 311 dots

- **Tags:** Site
- **What changed:** The map can draw approximate distance rings around schools and houses of worship, grouped by license type: 200 feet for liquor licenses, and 500 or 200 feet for cannabis licenses. A "Reset to default" button puts the layers back the way the map opens. The dots for single 311 complaints are now solid with a dark edge, so they are easier to see. An address page has a "See on map" link that opens the map with the right rings on.
- **More detail:** [Distance rings](https://github.com/BetaNYC/SLAM/pull/113) · [Reset button](https://github.com/BetaNYC/SLAM/pull/115) · [311 dots](https://github.com/BetaNYC/SLAM/pull/117) · [See on map](https://github.com/BetaNYC/SLAM/pull/119)

## 2026-11-07: Cannabis applications are labeled as not yet issued

- **Tags:** Data, Site
- **What changed:** Rows the State marks "In-Process" in its cannabis license data are applicants with proximity protection, not issued licenses. They are now labeled "In process (not yet issued)" and listed first, and the Glossary explains the term. Before, they showed the State's raw status with a note at the bottom of the tab.
- **More detail:** [Issue 110](https://github.com/BetaNYC/SLAM/issues/110) · [The change](https://github.com/BetaNYC/SLAM/pull/112)

## 2026-11-07: SLAM is now the Street License and Activity Map

- **Tags:** Site
- **What changed:** SLAM keeps its name and its address, slam.beta.nyc. The letters now stand for Street License and Activity Map instead of SLA Mapper, because SLAM shows much more than liquor licenses.
- **More detail:** [The change](https://github.com/BetaNYC/SLAM/pull/109)

## 2026-11-05: 311 complaints run through the newest data, and the site rebuilds every night

- **Tags:** Data
- **What changed:** Each build now takes 311 complaints from January 1, 2022 through the newest the City has published, and the whole site is rebuilt from open data every morning.
- **More detail:** [Through the newest data](https://github.com/BetaNYC/SLAM/pull/103) · [Nightly updates](https://github.com/BetaNYC/SLAM/issues/90)

## 2026-11-05: 500-foot counts on 499 address pages were off, mostly by 1 to 3

- **Tags:** Data, Correction
- **What changed:** From November 4, 2026, when SLAM 2.0 went live, the count of other licensed places within about 500 feet of an address measured from two different kinds of points: the State's point for each license and the City's point for the building. From November 5, both ends of each distance use the City's point for the building, and 499 address pages show a different 500-foot count, mostly by 1 to 3. Boards use this count for the State's 500-foot rule.
- **If you used the old numbers:** If you used a count from November 4 or 5, 2026, re-check the address page.
- **Who it affects:** Anyone who used the 500-foot count on an address page in Manhattan Community District 1 or Brooklyn Community District 4 on those two days.
- **More detail:** [The fix](https://github.com/BetaNYC/SLAM/pull/98) · [Issue 96](https://github.com/BetaNYC/SLAM/issues/96)

## 2026-11-05: One page per address, with a link to each license in LAMP

- **Tags:** Data, Site
- **What changed:** Each license now opens on its own record in the State Liquor Authority's LAMP map. Map dots and LAMP links use the City's point for the building. Address pages now load as one page, and old address links still work.
- **More detail:** [City points](https://github.com/BetaNYC/SLAM/pull/98) · [LAMP links](https://github.com/BetaNYC/SLAM/pull/102) · [One address page](https://github.com/BetaNYC/SLAM/pull/99)

## 2026-11-05: Addresses are matched with the City's own address file

- **Tags:** Data
- **What changed:** Every address is matched to a building with the City's own address file before any other service is asked. In a citywide test, this matched 97.2% of active liquor licenses.
- **More detail:** [The change](https://github.com/BetaNYC/SLAM/pull/94)

## 2026-11-05: 311 complaints back to 2022, and an About page and Glossary

- **Tags:** Data, Site
- **What changed:** 311 complaints now start on January 1, 2022, and include the outdoor dining complaints the first SLAM showed. A new About page lists every source, and a Glossary explains every term. The map keeps its place when you go back, opens details in a side panel, and links each address to BetaNYC's Boundaries Map.
- **More detail:** [311 from 2022](https://github.com/BetaNYC/SLAM/pull/81) · [About and Glossary](https://github.com/BetaNYC/SLAM/pull/74) · [Map side panel](https://github.com/BetaNYC/SLAM/pull/76) · [Layers and Boundaries Map](https://github.com/BetaNYC/SLAM/pull/78)

## 2026-11-04: SLAM 2.0 replaces the first SLAM

- **Tags:** Site, Data
- **What changed:** By November 3, 2026, the first SLAM showed no data, because the map service it ran on was no longer available. SLAM 2.0 went live at slam.beta.nyc in its place, built from NYC and New York State open data with no hosted database. It started with two districts, Manhattan 1 and Brooklyn 4, and brought back address search, health grades, certificates of occupancy, schools and houses of worship nearby, and the license details boards used in the first SLAM.
- **Who it affects:** Anyone who used the first SLAM. Its code is kept on the main branch of the repository.
- **More detail:** [About SLAM](https://slam.beta.nyc/about/) · [The plan](https://github.com/BetaNYC/SLAM/issues/56) · [Going live](https://github.com/BetaNYC/SLAM/pull/68) · [Build notes](PROTOTYPE.md)

## 2023-01-07: Address search moves to the new GeoSearch

- **Tags:** Site
- **What changed:** The first SLAM moved to a newer build system and to version 2 of NYC Planning Labs' GeoSearch, the service behind its address search.
- **More detail:** [Commits from January 2023](https://github.com/BetaNYC/SLAM/commits/main/?since=2023-01-06&until=2023-01-08)

## 2022-09-21: A note about the State's license lookup

- **Tags:** Site
- **What changed:** The State took its public license lookup offline, and each license in SLAM linked to it. SLAM added a note beside that link, pointing to a records request to the State Liquor Authority and to BetaNYC's RADAR.
- **More detail:** [The commit](https://github.com/BetaNYC/SLAM/commit/0b0c4540)

## 2022-01-20: Fixed after State and City data changes

- **Tags:** Data
- **What changed:** SLAM was fixed after the State Liquor Authority changed its dataset's columns and the City changed its Geoclient service.
- **More detail:** [The commit](https://github.com/BetaNYC/SLAM/commit/bb6b8a31) · [Issue 41](https://github.com/BetaNYC/SLAM/issues/41)

## 2021-10-26: Links to the State's LAMP map

- **Tags:** Data, Site
- **What changed:** Each liquor license linked to the State Liquor Authority's LAMP map, and the license window showed its original, effective and expiration dates.
- **More detail:** [The commit](https://github.com/BetaNYC/SLAM/commit/5efdc56a)

## 2020-08-10: Liquor licenses were in the wrong place for about 12 minutes

- **Tags:** Data, Correction
- **What changed:** An update to the liquor license data swapped its two map coordinates, so licenses were drawn in the wrong place from about 4:12 to 4:24 pm New York time on August 10, 2020. In the same update the license dates were missing until about 4:44 pm. Both were fixed that afternoon.
- **If you used the old numbers:** Only a license location or date you looked up between about 4:12 and 4:44 pm that day could have been wrong.
- **More detail:** [The coordinate fix](https://github.com/BetaNYC/SLAM/commit/c58f76bf) · [The date fix](https://github.com/BetaNYC/SLAM/commit/d0974e4d)

## 2020-07-14: Open Restaurants and its 311 complaints (version 0.11e)

- **Tags:** Data, Site
- **What changed:** SLAM added the City's Open Restaurants applications and a layer of 311 complaints about open restaurants: NYPD social distancing and face covering complaints, sidewalk cafe complaints and DOT outdoor dining complaints. It could also find your own location when you first opened it.
- **More detail:** [The change log](https://github.com/BetaNYC/SLAM/blob/main/README.md#slam-v011e)

## 2020-02-13: SLAM is rebuilt, with district lines (version 0.10e)

- **Tags:** Site, Data
- **What changed:** Zhi Keng He rebuilt SLAM in Svelte. It added community district and City Council district lines, a new address search, and days, hours and method of operation in the license window, and kept its keys out of the public code.
- **More detail:** [The pull request](https://github.com/BetaNYC/SLAM/pull/32) · [The change log](https://github.com/BetaNYC/SLAM/blob/main/README.md#slam-v010e)

## 2019-08-09: Licenses show again, and searched addresses get a point (version 0.9e)

- **Tags:** Data, Site
- **What changed:** By July 18, 2019, SLAM showed no licenses, complaints or health grades, because the State had renamed its dataset's columns. It was fixed on August 8, 2019. A searched address also got a point on the map.
- **More detail:** [Issue 24](https://github.com/BetaNYC/SLAM/issues/24) · [The fix](https://github.com/BetaNYC/SLAM/pull/27) · [Issue 28](https://github.com/BetaNYC/SLAM/issues/28)

## 2018-11-14: Schools and churches on the map (version 0.8e)

- **Tags:** Data
- **What changed:** The shapes of schools and churches were added to the map.
- **More detail:** [Issue 22](https://github.com/BetaNYC/SLAM/issues/22) · [The change log](https://github.com/BetaNYC/SLAM/blob/main/README.md#slam-v08e)

## 2018-08-13: BetaNYC logo and a line chart of complaints (version 0.7e)

- **Tags:** Site
- **What changed:** SLAM added a BetaNYC logo and header, showed complaints by year as a line chart instead of a bar chart, and made the information boxes scroll on their own.
- **More detail:** [The change log](https://github.com/BetaNYC/SLAM/blob/main/README.md#slam-v07e)

## 2018-08-06: SLAM at slam.beta.nyc, with certificates of occupancy (version 0.6e)

- **Tags:** Site, Data
- **What changed:** SLAM moved to slam.beta.nyc. Each liquor license linked to the building's certificate of occupancy, the main box got instructions, and the layout was adjusted for phones.
- **More detail:** [Issue 8](https://github.com/BetaNYC/SLAM/issues/8) · [Issue 10](https://github.com/BetaNYC/SLAM/issues/10) · [The change log](https://github.com/BetaNYC/SLAM/blob/main/README.md#slam-v06e)

## 2018-07-11: The first SLAM, the SLA Mapper (version 0.5e)

- **Tags:** Site, Data
- **What changed:** Lindsay Poirier of BetaNYC built SLAM with and for community boards, to bring together the data a board gathers for a liquor license application: licenses, 311 complaints, health inspections and sidewalk cafes. This first recorded version added a location search bar, a color-coded legend, and the license classes boards review.
- **More detail:** [The change log](https://github.com/BetaNYC/SLAM/blob/main/README.md#slam-v05e) · [Issue 6](https://github.com/BetaNYC/SLAM/issues/6)
