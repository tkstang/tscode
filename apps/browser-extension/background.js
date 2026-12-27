// Ardia 0.2.53 opens a panel from the toolbar only with this behavior on. Such a click grants no
// activeTab, so the panel's Page button asks for site access instead.
void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
