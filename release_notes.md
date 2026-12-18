# Release Notes - my-account
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## IN PROGRESS

## [2.6.5] - 2026-12-18
### Added
- Display links to articles delivered in the available requests tab. (DACCESS-30)
- Default table sort indicators for each view

### Changed
- When an item is renewed, uncheck the item checkbox in the list; also, show the failed/succeeded message
in color to distinguish it from the other text.
- Improved table sorting for numeric values
- Improved handling of button and checkbox state
- Improved error handling and fallbacks for problems with data sources
- Replaced CoffeeScript files with native JavaScript (DACCESS-996)
- Convert scss to css and use bootstrap classes where possible (DACCESS-1093)

### Security
- NetID is taken from session for backend AJAX calls
- Protect against cross-site scripting vulnerabilities
- Update preferred Ruby, Rails, and gem versions

### Fixed
- Precompile `my_account/account.js`, `tablesort.js`, `privacy.js`, and `application.css` by their output names
so they're compiled under Sprockets 4 (previously listed as `.js.coffee` source files, which Sprockets 4 copies uncompiled). (DACCESS-1020)

### Removed
- Unused engine `app/assets/javascripts/application.js`, the invalid `/engines/my_account/...` asset path, and the
`my_account/application.js` precompile entry, which didn't match any file. (DACCESS-1020)
- The gem sassc (DACCESS-1093)

## [2.6.4] - 2026-10-20
### Fixed
- Really, truly, properly handle filtering out of articles from pending/available requests (DACCESS-1001)

## [2.6.3] - 2026-09-02
### Fixed
- Restored the fix, removed in 2.6.2, that addressed DACCESS-970.

## [2.6.2] - 2026-09-01
### Fixed
- Replaced old progress spinners with Boostrap 5 spinners (DACCESS-963)
- ~~Properly handle filtering out of articles from pending/available requests (DACCESS-1001)~~ (this didn't actually get merged in 2.6.2, as it turns out)

## [2.6.1] - NOOP
- Due to the vagaries of GitHub's tagging and release system, this version doesn't exist.
- That's a shame, because it was the best version ever. Its triumphs will never be matched again.

## [2.6] - 2026-08-28
### Added
- Added table sorting to Pending Requests and Fines tab, now all tables behave the same

### Changed
- Support Blacklight 8 in addition to Blacklight 7 (DACCESS-944)
- Support for Bootstrap 5 (DACCESS-961)
- Adjusted the position of the Privacy option for developers

### Fixed
- Code properly handles eager loading of libraries (DACCESS-953)
- Fix login redirect bug due to Blacklight 8 flash messages requiring blacklight_config (DACCESS-970)

## [2.5] - 2026-05-08
### Changed
- Update Rails dependency to v8.x (DACCESS-740)
- Allow versions of `cul-folio-edge` higher than 3.x
- Better handling of ReShare shipped status codes (DACCESS-15)

## [2.4.2] - 2026-01-16
### Changed
- Remove reference to obsolete env value in documentation 

### Fixed
- Add a hack to the available requests display logic to prevent it from showing 'Staff Use Only' (DACCESS-564)

## [2.4.1] 2026-01-08
### Changed
- Require v3.3 of cul-folio-edge to handle update to FOLIO Sunflower

## [2.4] 2025-12-12
### Changed
- Update Rails dependency to v7.0 (DACCESS-639)

## [2.3.9] 2025-10-21
### Added
- (DACCESS-97) Add RSpec tests for most of the Ruby code

## [2.3.8] 2025-10-17
### Fixed
- (DACCESS-96) Select all checkbox was incorrectly selecting checkboxes on the inactive tabs and was not working until page finished processing
- (DACCESS-586) Pending Requests tab not loading when location is null

### Changed
- (DACCESS-566) implement sticky buttons, table sorting, and now include the stylesheet
- (DACCESS-698) add new privacy toggle option for dev environments

## [2.3.7] - 2025-08-22
### Fixed
- Accounts with very large sets of checked-out items would crash My Account on initial load (DACCESS-641)

## [2.3.6] - 2025-06-26
### Fixed
- Prevent ILLiad items of type "article" from showing under My Account (DACCESS-596)

## [2.3.5] - 2025-05-02

### Fixed
- Fix bug causing duplicate request entries for ILL items already checked in to FOLIO (DACCESS-543)
- Don't show "renewal succeeded" flash message if individual renewals fail (DACCESS-538)

## [2.3.4] - 2025-01-17
### Changed
- Remove dependency on external CGI script for ILLiad lookups by adding new ILL module using ILL API (DACCESS-257)

### Fixed
- Fix punctuation on login page (DACCESS-381)
- Specify old authentication method to fix broken ReShare account lookup (DACCESS-459)
- Fix bug preventing ILLiad requests from appearing (DACCESS-460)

## [2.3.3] - 2024-09-17
- Update links to fine information

## [2.3.2] - 2024-08-26

### Fixed
- New FOLIO token auth scheme causing problems because of token caching; caching disabled for now

## [2.3.1] - 2024-08-20

### Fixed
- Bad gemspec requirement for `cul-folio-edge` causing bundler to fail

## [2.3] - 2024-08-12

### Changed
- Require v3.1 of `cul-folio-edge` to use new authentication tokens (DACCESS-261)
- Update catalog links to remove obsolete `newcatalog` qualifier

### Removed
- Obsolete dependency on `borrow_direct`

## v2.2.5
- Change spelling of "Borrow Direct" to "BorrowDirect"

## v2.2.4
- Remove link to Borrow Direct resolver script (DISCOVERYACCESS-8043)
- Guard against empty(ish) ReShare records (DISCOVERYACCESS-8164)

## v2.2.3
- Strip out YAML alert code (use the code in the main Blacklight template instead).
- Fix bug in shipped date calculation that prevented requests from loading (DISCOVERYACCESS-7999).

## v2.2.2
### Improvements
- Show date shipped for ReShare items in pending requests.
- Show author for ReShare items in requests.
- Remove nonfunctional checkbox selection from available requests.

### Bug fixes
- Don't show catalog links for ReShare items.
- Don't show ReShare items with status REQ_CHECKED_IN (let FOLIO handle them) (avoid duplicates).
- Restore source badges for ILL items in checkout list.

## v2.2.1
- Filter out ReShare items that don't match user's NetID.
- Skip ILL requests with status 'Request Sent to BD' (avoid duplicates).
- Skip BD/ReShare requests that are also listed in FOLIO (avoid duplicates).

## v2.2.0
- Replace Borrow Direct with ReShare
- Eliminate reference to ilsapi.cgi script
- Update login page text (DISCOVERYACCESS-7838)

## v2.1.6
- Specify Rails 6.1.

## v2.1.5
- Specify Rails 6 for Blacklight compatibility.

## v2.1.4
- Update wording for read-only, ILLiad and Borrow Direct notes

## v2.1.3
- Fix bug preventing display of service point name for requests
- Add repost gem dependency & use it to update auth calls for new Omniauth requirements

## v2.1.2
- Don't add links to checkout titles from Borrow Direct, but indicate BD titles with badges (DISCOVERYACCESS-7360)
- Cache FOLIO auth token to reduce number of API calls (DISCOVERYACCESS-7318)
- Require v1.2.1 or higher of cul-folio-edge (for new cancel function signature)

## v2.1.1
- Guard against null results from ILLiad lookup

## v2.1
- Add the ability to show alert messages at the top of the page from an alerts.yaml file

## v2.0.8
- Fix bug causing pending requests to show as available

## v2.0.7
- Fix bug causing renewals to sometimes fail (or appear to fail) (DISCOVERYACCESS-7201 again)
- Display pickup location names for available requests

## v2.0.6
- Properly display Borrow Direct requests

## v2.0.5

### Improvements
- Better appearance of alert banners
- Checkouts now sorted by both due date (primary) and title (secondary)

### Bug fixes
- Multiple cancel/renew attempts no longer generated for a single button click
- Resolved invalid date error with pending requests (DISCOVERYACCES-7218)
- Result of renewal attempts now reported correctly (DISCOVERYACCESS-7201)
- Due dates are displayed correctly for local time zone

## v2.0.4
- Remove temporary service interruptions alert. (DISCOVERYACCESS-7182)

## v2.0.3
- Remove guest ID login button. (DISCOVERYACCESS-7175)

## v2.0.2
- Update text of temporary service interruptions alert. (DISCOVERYACCESS-7181)

## v2.0.1
- Use promises to renew and cancel
- Add progress spinners to request buttons
- Add flash messages

## v2.0
- Rewrote code to use FOLIO as a data source instead of Voyager (DISCOVERYACCESS-6993)
- Rewrote code to load sections of the user record via AJAX
- Implemented read-only mode using MY_ACCOUNT_READONLY ENV flag (DISCOVERYACCESS-7019)
- Removed the RIS citation export buttons

## v1.2.3
- Modify the text of temporary service interruptions alert. (DISCOVERYACCESS-7094)

## v1.2.2
- Add read-only mode using MY_ACCOUNT_READONLY ENV flag (DISCOVERYACCESS-7019)

## v1.2.1
- Add temporary service interruptions alert. (DISCOVERYACCESS-7094)

## v1.2.0
- Apply mt-4 class to the first h2 heading.

## v1.1.9
- Fix the Borrow Direct cancel link and move it to the template.

## v1.1.8
- Don't display checkbox for BD and ILL on pending tab. (DISCOVERYACCESS-6692)
- Callslip cancellations require their own url. (DISCOVERYACCESS-6692)

## v1.1.7
- Rescue any RestClient errors in the account controller. (DISCOVERYACCESS-6181)

## v1.1.6
- Remove the renewals alert text from the index template.

## v1.1.5
- Don't display the withdrawn status. (DISCOVERYACCESS-6433)

## v1.1.4
- Display alert text regarding renewals issue.

## v1.1.3
- Prevent 'undefined method strftime for nil:NilClass' exceptions. (DISCOVERYACCESS-5822)

## v1.1.2
- Call slip items should display on the pending requests tab. (DISCOVERYACCESS-5762)

## v1.1.1
- Call slip items should not be included in the @checkouts array. (DISCOVERYACCESS-5567)

## v1.1.0
- Add a master disable feature based on an env key: DISABLE_MY_ACCOUNT=1

## v1.0.6
- Changed 'Charged' status to be 'Checked Out' and added comma here: 'Recall Request, Checked Out'

## v1.0.5
- Reworked the redirect that occurs when no patron account is found

## v1.0.4
- Added nil check for @bd_requests in the index method
- If the netid isn't found, redirect to root and display flash message
- For Rails 5, protect_from_forgery must be explicitly prepended to the before_action chain
- Added Type column to the checkout out items tab

## v1.0.3
- Fixed a bug preventing renewals through ILLiad

## v1.0.2
### Bug fixes
- Improved renewal status and error messages
- Removed 'cannot be renewed' badges for items in large collections of charged material (fixes a timeout error)

## v1.0.1
### Bug fixes
- Guard against charged items with no due date
- Guard against empty renewable lookup hash
- Increase timeout of Voyager API call
- Rescue error in patron info lookup
- Additional nil checks

## v1.0

- Added new login page
- Added an easier way to switch users for debugging
- Various bug fixes

## v1.0 beta 3
- Removed catalog links for items that don't have a catalog record (#4)
- Add UI indication for items that can't be renewed (#3)
- Don't try to renew items that can't be renewed (#3)
- implemented 'renew all' (#5)

## v1.0 beta 2
- Added more debugging code
- Fixed a bug where charged ILL items appeared in the 'pending items' tab
- Sorted list of charged items by due date
- Fixed a bug in handling of voyager db id
- Sped up page reload by storing BD items in session
- Fix accessibility issue for checkboxes (DISCOVERYACCESS-4967)
- Enable/disable action buttons according to checkbox state

## v1.0 beta 1
- Initial beta release
