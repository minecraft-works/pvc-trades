Feature: Price change filter
  As a buyer watching the market
  I want to list the trades whose price dropped (or rose) over a period I choose
  So that I can catch a price that is falling right now, or this week

  # The history Worker's /trends sends the changes over the last hour, 24 hours and 7 days (ADR-029, ADR-023)

  Background:
    Given the app is loaded with price history enabled
    And the price trends report that the diamond sword fell 6 % in 24 hours and the emerald rose 30 % in 7 days

  @price-change
  Scenario: Picking "Price dropped · Last 24 hours" lists only the trades whose price dropped over a day
    When I pick "Last 24 hours" under "Price dropped" in the Buying menu
    Then only diamond sword trades are listed
    And the "Cheapest ▼ 24 h" pill is shown
    And the diamond sword row shows "▼6%" falling 6 % in the last 24 hours
    And the address has the price change "drop-24h"

  @price-change
  Scenario: Backspace in the empty Buying field removes the price change pill
    When I pick "Last 24 hours" under "Price dropped" in the Buying menu
    And I press Backspace in the empty Buying field
    Then no pill is shown
    And every trade is listed again

  @price-change
  Scenario: The price change filter comes back from the address
    When I open the app with "?change=rise-7d"
    Then the "Cheapest ▲ 7 d" pill is shown
    And only emerald trades are listed
    And the emerald row shows "▲30%" rising 30 % in the last 7 days

  @price-change
  Scenario: Without trends for the period the empty results say so
    When I pick "Last hour" under "Price rose" in the Buying menu
    Then no trades are found, with the hint "No price changes recorded for this period yet"
    When I remove the price change filter from the hint
    Then no pill is shown
    And every trade is listed again

  @price-change
  Scenario: A shared link waits for the trends instead of saying there are none
    Given the price trends are slow to answer
    When I open the app with "?change=drop-24h"
    Then the results say "Loading price changes…" without offering to remove the filter
    When the price trends arrive
    Then only diamond sword trades are listed
    And the "Cheapest ▼ 24 h" pill is shown

  @price-change @error
  Scenario: When the price history fails the empty results say there are no changes
    Given the price trends are unavailable
    When I open the app with "?change=drop-24h"
    Then no trades are found, with the hint "No price changes recorded for this period yet"
    And the "Cheapest ▼ 24 h" pill is shown

  # The history Worker says when its history started, so the menu can tell which windows have data yet (ADR-023 §7)

  @price-change
  Scenario: Windows the price history is too young for are greyed out with the time they open
    Given the price history started 3 hours ago
    When I open the Price change menu of the Buying field
    Then the "Last hour" window under "Price dropped" shows a count
    And the "Last 24 hours" window under "Price dropped" is greyed out with the time it opens
    And the "Last 7 days" window under "Price dropped" is greyed out with the time it opens
    And the "Last 24 hours" window under "Price rose" is greyed out with the time it opens
    When I click "Last 24 hours" under "Price dropped" in the open menu
    Then the Price change menu is still open
    And no pill is shown

  @price-change
  Scenario: The last hour can be picked while the longer windows are not open yet
    Given the price history started 3 hours ago
    When I pick "Last hour" under "Price rose" in the Buying menu
    Then the "Cheapest ▲ 1 h" pill is shown
    And no trades are found, with the hint "No price changes in the last hour"

  @price-change
  Scenario: A shared link to a window that is not open yet says when it is
    Given the price history started 3 hours ago
    When I open the app with "?change=drop-24h"
    Then no trades are found, with the hint "24-hour price changes are available from "
    And the "Cheapest ▼ 24 h" pill is shown
    When I remove the price change filter from the hint
    Then no pill is shown
    And every trade is listed again

  @price-change
  Scenario: Nothing is greyed out while the trends load, and the open menu updates when they arrive
    Given the price history started 3 hours ago
    And the price trends are slow to answer
    When I open the app with "?change=drop-24h"
    And I open the Price change menu of the Buying field
    Then the "Last 24 hours" window under "Price dropped" shows a count
    And the results say "Loading price changes…" without offering to remove the filter
    When the price trends arrive
    Then no trades are found, with the hint "24-hour price changes are available from "
    And the "Last 24 hours" window under "Price dropped" is greyed out with the time it opens

  @price-change
  Scenario: Every window can be picked once the price history is a week old
    Given the price history started 8 days ago
    When I open the Price change menu of the Buying field
    Then the "Last hour" window under "Price dropped" shows a count
    And the "Last 24 hours" window under "Price dropped" shows a count
    And the "Last 7 days" window under "Price rose" shows a count

  @price-change @keyboard
  Scenario: A window is picked with the arrows and Enter
    When I open the Buying menu with the keyboard
    And I arrow down to "Price change" in the Buying menu
    And I press "ArrowRight"
    And I arrow down to "Last 24 hours" in the Buying menu
    And I press "Enter"
    Then the Buying menu should be closed
    And the want field should be focused
    And the "Cheapest ▼ 24 h" pill is shown
    And only diamond sword trades are listed

  @price-change @touch
  Scenario: On a touch screen a window is picked with taps, and a tap on the arrow shows the price history
    When I tap the Buying field
    And I tap "Price change" in the Buying menu
    And I tap "Last 24 hours" in the Buying menu
    Then the Buying menu should be closed
    And the "Cheapest ▼ 24 h" pill is shown
    And only diamond sword trades are listed
    When I tap the price arrow of the "Diamond Sword" trade
    Then the trade details dialog should be visible
    And the dialog title should be "Item Details" with "What you get"
