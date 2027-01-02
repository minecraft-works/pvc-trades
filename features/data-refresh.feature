Feature: Data Refresh and New Items
  As a player monitoring the market
  I want the shop data to refresh automatically
  So that I can see new trades as they become available

  Background:
    Given the app is loaded with dynamic mock data

  @refresh @new-items
  Scenario: New trades appear after data refresh
    Given there are 5 trades initially
    When the shop data refreshes with 2 new trade(s)
    Then I should see 7 total trades
    And the new trades should be highlighted

  @refresh @new-items
  Scenario: New item highlight is visible
    Given there are 5 trades initially
    When the shop data refreshes with 1 new trade(s) for "Netherite Ingot"
    Then the "Netherite Ingot" trade should have a "new" indicator

  @refresh @new-items
  Scenario: Highlights persist until page refresh
    Given there are 5 trades initially
    When the shop data refreshes with 1 new trade(s)
    And I scroll to view the new trade
    And 5 seconds pass
    Then the new trades should still be highlighted

  @refresh @filter
  Scenario: New trades respect current search filter
    Given there are 5 trades initially
    And I search for "blaze" in the want field
    When the shop data refreshes with a new "Coal Block" trade
    Then I should not see the new "Coal Block" trade
    But clearing the search should show the new "Coal Block" trade

  @refresh @cart
  Scenario: Cart is preserved across data refresh
    Given I add a trade to the cart
    When the shop data refreshes
    Then my cart should still contain the trade
    And the cart badge should still show "1"

  @refresh @error
  Scenario: Failed refresh does not disrupt the UI
    When the data refresh fails with a network error
    Then the data freshness note should say the refresh failed
    And the existing trades should still be visible
    And no error message should be shown to the user

  # A refresh draws the list again: the row under the keyboard's focus is found again by its trade, not by its place
  @refresh @keyboard
  Scenario: The trade row focused with the keyboard keeps the focus when new trades arrive above it
    Given there are 5 trades initially
    When I move down to trade row 3 with the keyboard
    And the shop data refreshes with 2 new trade(s)
    Then I should see 7 total trades
    And that trade row should still have the focus, now as row 5
    When I press "ArrowDown"
    Then trade row 6 should have the focus

  # On a phone the soft keyboard stays up only while the field keeps the focus: a refresh must not take it, nor the text or the menu
  @refresh @touch
  Scenario: On a phone, a refresh while I type in the Buying field keeps the field, its text and its menu
    Given there are 5 trades initially
    When I tap the Buying field
    And I type "gold" with the keyboard
    Then the want field's suggestions should be open
    When the shop data refreshes with 2 new trade(s)
    Then I should see 2 total trades
    And the want field should be focused
    And the want field should contain "gold"
    And the want field's suggestions should be open

  # Not built yet: the list keeps its scroll position (scrollY), not the trades in view, so trades listed above
  # the one in the middle (new ones, at the refresh every minute) move it up out of the middle. Browsers anchor
  # the scroll for content added above, but the virtual list's padding stands in for the rows and defeats it.
  # Keeping the trade in view needs the refresh told apart from a new search, which should start at the top.
  @refresh @touch @wip
  Scenario: On a phone, new trades arriving above leave the trade my finger scrolled to in the middle of the window
    Given the shop data refreshes with 30 new trade(s)
    When I swipe the trades halfway down on a phone on its side
    And I note the trade row in the middle of the window
    And the shop data refreshes with 2 new trades listed first
    Then the same trade row should be in the middle of the window, 2 rows further down the list

  @refresh @interval
  Scenario: Data refreshes at configured interval
    Given the refresh interval is set to 2 seconds
    When 2 seconds pass
    Then the data should have been fetched again

  @refresh @hidden-tab
  Scenario: A hidden tab does not refresh the shop data
    When the tab is hidden
    And 10 minutes pass
    Then the shop data should have been requested 0 times since the tab was hidden

  @refresh @hidden-tab
  Scenario: A tab shown again refreshes the shop data at once
    When the tab is hidden
    And 3 minutes pass
    And the tab is shown again
    Then the shop data should have been requested 1 time since the tab was shown
    When 60 seconds pass
    Then the shop data should have been requested 2 times since the tab was shown

  @refresh @hidden-tab @alerts @notifications
  Scenario: With price alert notifications on, a hidden tab refreshes every 5 minutes and notifies
    Given the browser can show notifications
    And notifications for price alerts are on
    And my watchlist has "elytra"
    And a shop sells "Elytra" for 13 "Diamond"
    And I open the trade viewer
    When the tab is hidden
    And the shop data now lists "Elytra" for 11 "Diamond"
    And 4 minutes pass
    Then the shop data should have been requested 0 times since the tab was hidden
    When 1 minute passes
    Then the shop data should have been requested 1 time since the tab was hidden
    And a system notification "Elytra dropped 15%" opens the "elytra" search
    When 5 minutes pass
    Then the shop data should have been requested 2 times since the tab was hidden

  @refresh @error
  Scenario: A refresh still waiting for the server is never started again
    Given the refresh interval is set to 2 seconds
    And the shop data server stops answering
    And the clock is paused
    When 10 seconds pass
    Then 1 shop data request should be waiting for an answer
    When the shop data server answers again
    And 2 seconds pass
    Then the shop data should have been requested 2 times since the server stopped answering

  @refresh @filter @new-items
  Scenario: Filter to show only new items
    Given there are 5 trades initially
    When the shop data refreshes with 2 new trade(s)
    And I turn on the "New in the last 24 hours" filter in the Buying menu
    Then I should see only 2 trades
    When I remove the "New (24 h)" pill
    Then I should see only 7 trades
