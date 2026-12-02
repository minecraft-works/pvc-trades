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
    And the "Price ▼ 24 h" pill is shown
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
    Then the "Price ▲ 7 d" pill is shown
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
    And the "Price ▼ 24 h" pill is shown

  @price-change
  Scenario: When the price history fails the empty results say there are no changes
    Given the price trends are unavailable
    When I open the app with "?change=drop-24h"
    Then no trades are found, with the hint "No price changes recorded for this period yet"
    And the "Price ▼ 24 h" pill is shown
