# Graph Report - Portal TL  (2026-12-02)

## Corpus Check
- 453 files · ~300,644 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 78 file(s) not represented in the graph (top: .css 54, (none) 14, .example 4)

## Summary
- 211 nodes · 394 edges · 35 communities (6 shown, 29 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 19 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `3d12aa4c`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- AccountSecurity
- officeMaintenanceController.js
- App.jsx
- SidebarNav.jsx
- ComposeMessagePage
- officeMaintenanceRoutes.js
- AccountProfile
- EmployeeExportPage
- ForgotPassword
- AttendanceAdminRedirect
- AttendanceExportPage
- AttendancePage
- LeaveRequestsPage
- DeactivatedEmployeesPage
- EmployeesPage
- NotificationSettingsPage
- PettyCashOverviewPage
- ForgotUsername
- HardwareVendorPage
- LockedAccountsPage
- TeamsPage
- LoginLogs
- MessagesInbox
- PettyCashPage
- ResetPassword
- SalesAgentDashboard
- SalesDailyTargetsPage
- SettingsPage
- OfficeMaintenancePage.jsx
- ShiftsPage
- App
- AttendanceAdminPage
- TeamLeaderDashboard
- HardwareLedgerPage
- package.json

## God Nodes (most connected - your core abstractions)
1. `App()` - 37 edges
2. `normalizeRole()` - 15 edges
3. `getAssigneeDashboard()` - 13 edges
4. `getPlaceDashboard()` - 12 edges
5. `canManageEnrollment()` - 11 edges
6. `listAssignees()` - 11 edges
7. `listPlaces()` - 11 edges
8. `parseUserId()` - 11 edges
9. `userCanAccessFeature()` - 11 edges
10. `OfficeMaintenancePlace()` - 10 edges

## Surprising Connections (you probably didn't know these)
- `OfficeMaintenancePage()` --calls--> `OfficeMaintenancePlace()`  [EXTRACTED]
  client/src/pages/office-maintenance/OfficeMaintenancePage.jsx → client/src/pages/office-maintenance/OfficeMaintenancePlace.jsx
- `OfficeMaintenancePage()` --calls--> `OfficeMaintenanceOverview()`  [EXTRACTED]
  client/src/pages/office-maintenance/OfficeMaintenancePage.jsx → client/src/pages/office-maintenance/OfficeMaintenanceOverview.jsx
- `OfficeMaintenancePage()` --calls--> `OfficeMaintenancePerson()`  [EXTRACTED]
  client/src/pages/office-maintenance/OfficeMaintenancePage.jsx → client/src/pages/office-maintenance/OfficeMaintenancePerson.jsx

## Import Cycles
- None detected.

## Communities (35 total, 29 thin omitted)

### Community 1 - "officeMaintenanceController.js"
Cohesion: 0.14
Nodes (37): assertCanViewOwnerPlaces(), canManageEnrollment(), computePeriodStatus(), createCheck(), createPlace(), createPlaceCheck(), ensureAssigneeSettings(), FREQUENCIES (+29 more)

### Community 3 - "SidebarNav.jsx"
Cohesion: 0.11
Nodes (6): buildSidebarGroups(), Chevron(), groupHasActive(), groupUnreadBadge(), isItemActive(), SidebarNav()

### Community 5 - "officeMaintenanceRoutes.js"
Cohesion: 0.18
Nodes (4): express, normalizeRole(), requireOfficeMaintenance(), router

### Community 28 - "OfficeMaintenancePage.jsx"
Cohesion: 0.11
Nodes (13): OfficeMaintenancePage, formatWhen(), OfficeMaintenanceOverview(), statusClass(), OfficeMaintenancePage(), formatWhen(), OfficeMaintenancePerson(), statusClass() (+5 more)

### Community 30 - "App"
Cohesion: 0.15
Nodes (7): App(), BranchesPage, DesignationsPage, EmployeeExportLogsPage, RolesPage, SalesTargetsDashboard, SignUp

### Community 114 - "package.json"
Cohesion: 0.13
Nodes (15): dependencies, cors@^2.8.6, description, engines, node, cors, name, private (+7 more)

## Knowledge Gaps
- **29 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `App()` connect `App` to `AccountSecurity`, `App.jsx`, `ComposeMessagePage`, `AccountProfile`, `EmployeeExportPage`, `ForgotPassword`, `AttendanceAdminRedirect`, `AttendanceExportPage`, `AttendancePage`, `LeaveRequestsPage`, `DeactivatedEmployeesPage`, `EmployeesPage`, `NotificationSettingsPage`, `PettyCashOverviewPage`, `ForgotUsername`, `HardwareVendorPage`, `LockedAccountsPage`, `TeamsPage`, `LoginLogs`, `MessagesInbox`, `PettyCashPage`, `ResetPassword`, `SalesAgentDashboard`, `SalesDailyTargetsPage`, `SettingsPage`, `OfficeMaintenancePage.jsx`, `ShiftsPage`, `AttendanceAdminPage`, `TeamLeaderDashboard`, `HardwareLedgerPage`?**
  _High betweenness centrality (0.056) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `getAssigneeDashboard()` (e.g. with `officeMaintenanceController.js` and `mapCheckRow()`) actually correct?**
  _`getAssigneeDashboard()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Should `officeMaintenanceController.js` be split into smaller, more focused modules?**
  _Cohesion score 0.1396854764107308 - nodes in this community are weakly interconnected._
- **Are the 2 inferred relationships involving `getPlaceDashboard()` (e.g. with `officeMaintenanceController.js` and `mapPlaceCheckRow()`) actually correct?**
  _`getPlaceDashboard()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Should `SidebarNav.jsx` be split into smaller, more focused modules?**
  _Cohesion score 0.11067193675889328 - nodes in this community are weakly interconnected._
- **Should `OfficeMaintenancePage.jsx` be split into smaller, more focused modules?**
  _Cohesion score 0.11290322580645161 - nodes in this community are weakly interconnected._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.13333333333333333 - nodes in this community are weakly interconnected._